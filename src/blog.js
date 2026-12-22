// The blog: posts written, coded and published by an agent on the Spark.
//
// Trust model. The agent holds exactly one credential, BLOG_TOKEN, and the only
// thing it can do with it is put a post (structured JSON, never raw HTML) into
// DATA_DIR/blog. Everything a post says is escaped here; the only executable
// content is each post's demos, and those are served from their own URLs with a
// CSP `sandbox` header and embedded in sandboxed iframes, so they run in an
// opaque origin: no cookies, no same-origin reads of this site, no network
// except the pinned CDNs. A post can be wrong; it cannot take the site with it.

import {initFactory,factoryPage,factoryNote,factoryApi} from './factory.js';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { esc, page, SITE_ORIGIN, ldJson } from './render.js';
import { ME } from './content.js';
import { initPress, pressSection, pressApi, PRESS_CSS } from './press.js';

const LIMITS = {
  body: 3_000_000, blocks: 220, text: 6000, code: 24_000, demos: 6, demoHtml: 600_000,
  sources: 25, tags: 6, proseWords: 1400, rows: 60, cols: 10, list: 40, publishPerHour: 20,
};
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const DEMO_ID = /^[a-z0-9][a-z0-9-]{0,39}$/;
const LANG = /^[a-z0-9+#.-]{0,20}$/i;
const BLOCK_TYPES = new Set(['h2', 'h3', 'p', 'list', 'code', 'demo', 'quote', 'callout', 'table']);
// Who writes the posts. The Spark's gateway sends the blog agents' text requests to Muse Glimmer 1.5 first
// (falling back to Qwen4 when its slots are full) since it restarted with that route on 2026-12-21 22:54 PST;
// before that every request went to Qwen4. A post's byline follows when it was published, unless the publisher
// names the model itself. BLOG_DEFAULT_BY overrides the current default when the routing changes again.
const QWEN_BY = 'Qwen4-35B-A3B on a DGX Spark';
const MIXED_BY = 'Muse Glimmer 1.5 and Qwen4-35B-A3B on a DGX Spark';
const GLIMMER_FROM = '2026-12-22T06:54:42.000Z';
const CURRENT_BY = process.env.BLOG_DEFAULT_BY || MIXED_BY;
const DEFAULT_BY = CURRENT_BY;
export function defaultBy(publishedAt) {
  return publishedAt && String(publishedAt) < GLIMMER_FROM ? QWEN_BY : CURRENT_BY;
}

let dir = null;
const posts = new Map(); // slug -> post
const publishTimes = [];
// Reader signal for the flywheel: per-post view counts, no IPs or cookies kept.
const views = {}; // slug -> { total, days: { 'YYYY-MM-DD': n } }
let viewsDirty = false;
const BOT_UA = /bot|crawl|spider|slurp|preview|fetch|curl|wget|python|headless|monitor|uptime/i;

export function initBlog(dataDir) {
  if (!dataDir) return console.log('[blog] no data dir; blog is read-only and empty');
  dir = path.join(dataDir, 'blog');
  initFactory(dir);
  fs.mkdirSync(path.join(dir, 'posts'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'trash'), { recursive: true });
  for (const f of fs.readdirSync(path.join(dir, 'posts'))) {
    if (!f.endsWith('.json')) continue;
    try {
      const raw = JSON.parse(fs.readFileSync(path.join(dir, 'posts', f), 'utf8'));
      const { post } = validate(raw);
      // A stored Qwen4 byline on a post published after the Glimmer route was the old default, not a record.
      const by = post.by && !(post.by === QWEN_BY && String(raw.publishedAt) >= GLIMMER_FROM) ? post.by : defaultBy(raw.publishedAt);
      posts.set(post.slug, { ...post, by, publishedAt: raw.publishedAt, updatedAt: raw.updatedAt, rev: raw.rev || 1 });
    } catch (e) {
      console.error('[blog] skipping invalid', f, e.message);
    }
  }
  initPress(dir);
  try {
    const kf = path.join(dir, 'indexnow.key');
    if (!fs.existsSync(kf)) writeAtomic(kf, crypto.randomBytes(16).toString('hex'));
    const k = fs.readFileSync(kf, 'utf8').trim();
    indexNowKey = /^[a-f0-9]{32}$/.test(k) ? k : null;
  } catch (e) { console.error('[indexnow] key', e.message); }
  try { Object.assign(views, JSON.parse(fs.readFileSync(path.join(dir, 'views.json'), 'utf8'))); } catch { /* first boot */ }
  setInterval(() => {
    if (!viewsDirty) return;
    viewsDirty = false;
    try { writeAtomic(path.join(dir, 'views.json'), JSON.stringify(views)); } catch (e) { console.error('[blog] views save', e.message); }
  }, 60_000).unref?.();
  console.log(`[blog] ${posts.size} posts`);
}

export function countView(slug, req) {
  if (!posts.has(slug) || BOT_UA.test(req.headers['user-agent'] || '') || req.method !== 'GET') return;
  const day = new Date().toISOString().slice(0, 10);
  const v = (views[slug] ||= { total: 0, days: {} });
  v.total += 1;
  v.days[day] = (v.days[day] || 0) + 1;
  const keys = Object.keys(v.days).sort();
  while (keys.length > 90) delete v.days[keys.shift()];
  viewsDirty = true;
}

function stats() {
  const since = new Date(Date.now() - 7 * 86_400_000).toISOString().slice(0, 10);
  return sorted().map((p) => {
    const v = views[p.slug] || { total: 0, days: {} };
    const last7 = Object.entries(v.days).filter(([d]) => d >= since).reduce((a, [, n]) => a + n, 0);
    return { slug: p.slug, title: p.title, tags: p.tags, publishedAt: p.publishedAt, views: v.total, views7d: last7 };
  });
}

// ------------------------------------------------------------ validation ---

class Invalid extends Error {}
const fail = (m) => { throw new Invalid(m); };
const str = (v, name, max, { required = true, min = 0 } = {}) => {
  if (v === undefined || v === null || v === '') {
    if (required) fail(`${name} is required`);
    return '';
  }
  if (typeof v !== 'string') fail(`${name} must be a string`);
  const s = v.replace(/\r\n?/g, '\n');
  if (s.length > max) fail(`${name} is longer than ${max} chars`);
  if (s.trim().length < min) fail(`${name} is too short`);
  return s;
};
const httpUrl = (v, name) => {
  const s = str(v, name, 2000);
  let u;
  try { u = new URL(s); } catch { fail(`${name} is not a URL`); }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') fail(`${name} must be http(s)`);
  return u.href;
};

function block(b, i, demoIds) {
  const where = `blocks[${i}]`;
  if (!b || typeof b !== 'object' || !BLOCK_TYPES.has(b.type)) fail(`${where}.type must be one of ${[...BLOCK_TYPES].join(', ')}`);
  switch (b.type) {
    case 'h2': case 'h3': return { type: b.type, text: str(b.text, `${where}.text`, 200) };
    case 'p': case 'callout': return { type: b.type, text: str(b.text, `${where}.text`, LIMITS.text) };
    case 'quote': return { type: 'quote', text: str(b.text, `${where}.text`, 1500), cite: str(b.cite, `${where}.cite`, 200, { required: false }) };
    case 'list': {
      if (!Array.isArray(b.items) || !b.items.length || b.items.length > LIMITS.list) fail(`${where}.items must have 1-${LIMITS.list} entries`);
      return { type: 'list', ordered: Boolean(b.ordered), items: b.items.map((t, j) => str(t, `${where}.items[${j}]`, 1200)) };
    }
    case 'code': {
      const lang = str(b.lang, `${where}.lang`, 20, { required: false });
      if (!LANG.test(lang)) fail(`${where}.lang is not a language name`);
      return { type: 'code', lang, code: str(b.code, `${where}.code`, LIMITS.code), caption: str(b.caption, `${where}.caption`, 300, { required: false }) };
    }
    case 'demo': {
      const id = str(b.id, `${where}.id`, 40);
      if (!demoIds.has(id)) fail(`${where}.id "${id}" is not in demos`);
      return { type: 'demo', id, caption: str(b.caption, `${where}.caption`, 400, { required: false }) };
    }
    case 'table': {
      const head = Array.isArray(b.head) ? b.head : fail(`${where}.head must be an array`);
      if (!head.length || head.length > LIMITS.cols) fail(`${where}.head must have 1-${LIMITS.cols} columns`);
      if (!Array.isArray(b.rows) || !b.rows.length || b.rows.length > LIMITS.rows) fail(`${where}.rows must have 1-${LIMITS.rows} rows`);
      return {
        type: 'table', caption: str(b.caption, `${where}.caption`, 300, { required: false }),
        head: head.map((h, j) => str(String(h ?? ''), `${where}.head[${j}]`, 80, { required: false })),
        rows: b.rows.map((r, j) => {
          if (!Array.isArray(r) || r.length > LIMITS.cols) fail(`${where}.rows[${j}] must be an array of ≤${LIMITS.cols} cells`);
          return r.map((c, k) => str(String(c ?? ''), `${where}.rows[${j}][${k}]`, 300, { required: false }));
        }),
      };
    }
  }
  return fail(`${where}: unknown`);
}

export function validate(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) fail('body must be a JSON object');
  const slug = str(raw.slug, 'slug', 80);
  if (!SLUG.test(slug)) fail('slug must be lowercase words joined by single dashes');
  if (slug === 'stats' || slug === 'feed') fail('slug is reserved');
  const demos = {};
  const rawDemos = raw.demos ?? {};
  if (typeof rawDemos !== 'object' || Array.isArray(rawDemos)) fail('demos must be an object of id -> {title, html, height}');
  const ids = Object.keys(rawDemos);
  if (ids.length > LIMITS.demos) fail(`at most ${LIMITS.demos} demos`);
  for (const id of ids) {
    if (!DEMO_ID.test(id)) fail(`demo id "${id}" must be lowercase letters, digits, dashes`);
    const d = rawDemos[id] || {};
    const height = Math.round(Number(d.height ?? 520));
    if (!(height >= 200 && height <= 1400)) fail(`demos.${id}.height must be 200-1400`);
    demos[id] = { title: str(d.title, `demos.${id}.title`, 120), html: str(d.html, `demos.${id}.html`, LIMITS.demoHtml, { min: 20 }), height };
  }
  const demoIds = new Set(ids);
  if (!Array.isArray(raw.blocks) || raw.blocks.length < 3 || raw.blocks.length > LIMITS.blocks) fail(`blocks must have 3-${LIMITS.blocks} entries`);
  const blocks = raw.blocks.map((b, i) => block(b, i, demoIds));
  const used = new Set(blocks.filter((b) => b.type === 'demo').map((b) => b.id));
  for (const id of ids) if (!used.has(id)) fail(`demo "${id}" is never placed with a {type:"demo"} block`);
  const tags = raw.tags ?? [];
  if (!Array.isArray(tags) || tags.length > LIMITS.tags) fail(`tags: at most ${LIMITS.tags}`);
  if (!Array.isArray(raw.sources) || !raw.sources.length || raw.sources.length > LIMITS.sources) fail(`sources must have 1-${LIMITS.sources} entries`);
  return {
    post: {
      slug,
      title: str(raw.title, 'title', 140, { min: 8 }),
      dek: str(raw.dek, 'dek', 320, { min: 20 }),
      tags: tags.map((t, i) => {
        const s = str(t, `tags[${i}]`, 24).toLowerCase();
        if (!SLUG.test(s)) fail(`tags[${i}] must be lowercase-dashed`);
        return s;
      }),
      by: str(raw.by, 'by', 80, { required: false }) || null, // defaulted by publish date (defaultBy)
      blocks,
      demos,
      sources: raw.sources.map((s, i) => ({ title: str(s?.title, `sources[${i}].title`, 240), url: httpUrl(s?.url, `sources[${i}].url`) })),
    },
  };
}

// --------------------------------------------------------------- storage ---

function writeAtomic(file, data) {
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, data);
  fs.renameSync(tmp, file);
}

const PROSE_TYPES = new Set(['p', 'h2', 'h3', 'list', 'quote', 'callout']);
export function proseWords(post) {
  const text = post.blocks.filter((b) => PROSE_TYPES.has(b.type))
    .map((b) => [b.text || '', ...(b.items || [])].join(' ')).join(' ');
  return (text.match(/\S+/g) || []).length;
}

function upsert(raw) {
  const { post } = validate(raw);
  // Editorial limit, enforced on publish only (posts already on disk still load).
  const words = proseWords(post);
  if (words > LIMITS.proseWords) fail(`prose is ${words} words; the limit is ${LIMITS.proseWords}. Edit it down.`);
  const prev = posts.get(post.slug);
  const now = new Date().toISOString();
  const publishedAt = prev?.publishedAt || now;
  const full = { ...post, by: post.by || defaultBy(publishedAt), publishedAt, updatedAt: now, rev: (prev?.rev || 0) + 1 };
  writeAtomic(path.join(dir, 'posts', `${post.slug}.json`), JSON.stringify(full));
  posts.set(post.slug, full);
  return { full, created: !prev };
}

function unpublish(slug) {
  if (!posts.has(slug)) return false;
  const from = path.join(dir, 'posts', `${slug}.json`);
  fs.renameSync(from, path.join(dir, 'trash', `${slug}.${Date.now()}.json`));
  posts.delete(slug);
  return true;
}

const sorted = () => [...posts.values()].sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));
const summary = (p) => ({ slug: p.slug, title: p.title, dek: p.dek, tags: p.tags, publishedAt: p.publishedAt,
  updatedAt: p.updatedAt, rev: p.rev, url: `/blog/${p.slug}`, demos: Object.keys(p.demos).length, sources: p.sources.map((s) => s.url) });

// -------------------------------------------------------------- rendering ---

// Inline markup: `code`, **bold**, *italic*, [text](https://...). Escape first,
// then only ever add our own tags, so nothing in the text can become markup.
export function inline(s) {
  const codes = [];
  let out = esc(String(s).replace(/\u0000/g, '')).replace(/`([^`\n]{1,300})`/g, (_, c) => `\u0000${codes.push(c) - 1}\u0000`);
  out = out
    .replace(/\[([^\]\n]{1,200})\]\((https?:\/\/[^\s)]{1,1000})\)/g, (_, t, u) => `<a href="${u}" rel="noopener nofollow ugc">${t}</a>`)
    .replace(/\*\*([^*\n]{1,400})\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*])\*([^*\n]{1,300})\*(?!\*)/g, '$1<em>$2</em>');
  return out.replace(/\u0000(\d+)\u0000/g, (_, i) => `<code>${codes[Number(i)]}</code>`);
}

const fmtDate = (iso) => new Date(iso).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'America/Los_Angeles' });

const ROMAN = [[1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']];
const roman = (n) => ROMAN.reduce((s, [v, r]) => { while (n >= v) { s += r; n -= v; } return s; }, '');
const issueNo = (slug) => sorted().slice().reverse().findIndex((p) => p.slug === slug) + 1;

// Letterpress setting. Counters number listings, plates and tables the way a
// printed article would; the first paragraph after the masthead or a section
// break is set flush, the rest indented, with no space between.
function renderBlock(b, p, n) {
  switch (b.type) {
    case 'h2': n.flush = true; return `<h2 class="pr-h2">${inline(b.text)}</h2>`;
    case 'h3': n.flush = true; return `<h3 class="pr-h3">${inline(b.text)}</h3>`;
    case 'p': {
      const cls = n.first ? 'pr-p pr-lede' : n.flush ? 'pr-p pr-flush' : 'pr-p';
      n.first = false; n.flush = false;
      return `<p class="${cls}">${inline(b.text)}</p>`;
    }
    case 'callout': n.flush = true; return `<aside class="pr-note"><span class="pr-sc">Note.</span> ${inline(b.text)}</aside>`;
    case 'quote': n.flush = true; return `<blockquote class="pr-quote"><p>${inline(b.text)}</p>${b.cite ? `<cite>&mdash; ${inline(b.cite)}</cite>` : ''}</blockquote>`;
    case 'list': {
      n.flush = true;
      const tag = b.ordered ? 'ol' : 'ul';
      return `<${tag} class="pr-list">${b.items.map((x) => `<li>${inline(x)}</li>`).join('')}</${tag}>`;
    }
    case 'code': {
      n.flush = true; n.listing += 1;
      return `<figure class="pr-code"><figcaption class="pr-cap"><span class="pr-sc">Listing ${n.listing}</span><span class="pr-lang">${esc(b.lang || 'text')}</span><button type="button" class="pr-copy" data-copy>copy</button></figcaption><pre><code>${esc(b.code)}</code></pre>${b.caption ? `<p class="pr-under">${inline(b.caption)}</p>` : ''}</figure>`;
    }
    case 'table': {
      n.flush = true; n.table += 1;
      return `<figure class="pr-table"><figcaption class="pr-cap"><span class="pr-sc">Table ${n.table}.</span> ${b.caption ? inline(b.caption) : ''}</figcaption><div class="pr-scroll"><table><thead><tr>${b.head.map((h) => `<th>${inline(h)}</th>`).join('')}</tr></thead><tbody>${b.rows.map((r) => `<tr>${r.map((c) => `<td>${inline(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div></figure>`;
    }
    case 'demo': {
      n.flush = true; n.plate += 1;
      const d = p.demos[b.id];
      const src = `/blog/${p.slug}/demo/${b.id}?r=${p.rev}`;
      return `<figure class="pr-plate" id="demo-${esc(b.id)}"><div class="pr-platehead"><span class="pr-sc">Plate ${roman(n.plate)}</span><span class="pr-platetitle">${esc(d.title)}</span><a href="${src}" target="_blank" rel="noopener">full page &#8599;</a></div>
<div class="pr-frame"><iframe src="${src}" title="${esc(d.title)}" sandbox="allow-scripts" loading="lazy" referrerpolicy="no-referrer" style="height:${d.height}px"></iframe></div>${b.caption ? `<p class="pr-under"><span class="pr-sc">Plate ${roman(n.plate)}.</span> ${inline(b.caption)}</p>` : ''}</figure>`;
    }
  }
  return '';
}

const BLOG_CSS = `<style>
@font-face{font-family:"EB Garamond";src:url(/fonts/ebg-roman.woff2) format("woff2");font-weight:400 800;font-style:normal;font-display:swap}
@font-face{font-family:"EB Garamond";src:url(/fonts/ebg-italic.woff2) format("woff2");font-weight:400 800;font-style:italic;font-display:swap}
@font-face{font-family:"IM Fell";src:url(/fonts/fell-roman.woff2) format("woff2");font-style:normal;font-display:swap}
@font-face{font-family:"IM Fell";src:url(/fonts/fell-italic.woff2) format("woff2");font-style:italic;font-display:swap}
@font-face{font-family:"IM Fell SC";src:url(/fonts/fell-sc.woff2) format("woff2");font-display:swap}
.press{--paper:#f3ecdc; --ink:#231d16; --faded:#6b5f50; --rule:#b9ab92; --red:#8b2a1c; --press-mono:ui-monospace,"SF Mono",Menlo,Consolas,monospace;
  position:relative; max-width:820px; margin:8px auto 40px; padding:clamp(30px,6vw,78px) clamp(20px,7vw,92px) clamp(36px,6vw,70px);
  background:var(--paper); color:var(--ink); border:1px solid #d8ccb4; box-shadow:0 1px 0 #fff8 inset, 0 18px 50px -28px #0009;
  font-family:"EB Garamond",Garamond,"Iowan Old Style",Georgia,serif; font-size:clamp(18px,1.25vw,20.5px); line-height:1.58;
  font-feature-settings:"kern","liga","onum","calt"; text-rendering:optimizeLegibility; -webkit-font-smoothing:antialiased;
  background-image:url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='160' height='160'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='.9' numOctaves='2'/><feColorMatrix values='0 0 0 0 .35 0 0 0 0 .28 0 0 0 0 .18 0 0 0 .06 0'/></filter><rect width='160' height='160' filter='url(%23n)'/></svg>")}
.press *{box-sizing:border-box}
.press a{color:var(--ink); text-decoration:underline; text-decoration-color:var(--rule); text-underline-offset:3px; text-decoration-thickness:1px}
.press a:hover{color:var(--red); text-decoration-color:var(--red)}
.press .pr-sc,.press .pr-kicker,.press .pr-by,.press h2.pr-h2{font-family:"IM Fell SC","EB Garamond",serif; letter-spacing:.09em; font-variant-caps:normal}
.press h1,.press h2,.press h3{color:var(--ink); text-transform:none; letter-spacing:normal; font-weight:400}
.pr-mast{text-align:center; margin-bottom:34px}
.pr-kicker{display:block; font-size:.82em; color:var(--faded); letter-spacing:.2em}
.pr-mast h1{font-family:"IM Fell","EB Garamond",serif; font-size:clamp(34px,5.4vw,56px); line-height:1.06; margin:.45em auto .35em; max-width:16em; text-wrap:balance}
.pr-dek{font-style:italic; font-size:1.13em; color:#3a3127; max-width:30em; margin:0 auto; text-wrap:balance}
.pr-by{display:block; margin-top:1.1em; font-size:.86em; color:var(--faded)}
.pr-rule{border:0; border-top:3px double var(--rule); margin:26px auto; width:100%}
.pr-orn{display:block; text-align:center; color:var(--red); font-size:1.35em; line-height:1; margin:26px 0; user-select:none}
.pr-p{margin:0; text-align:justify; hyphens:auto; -webkit-hyphens:auto; text-indent:1.4em; max-width:none}
.pr-flush{text-indent:0}
.pr-lede{text-indent:0}
.pr-lede::first-letter{font-family:"IM Fell",serif; float:left; font-size:4.3em; line-height:.78; padding:.07em .08em 0 0; color:var(--red)}
.pr-lede::first-line{font-variant-caps:small-caps; letter-spacing:.03em}
.press h2.pr-h2{text-align:center; font-size:1.02em; letter-spacing:.16em; margin:2.1em 0 1em; color:var(--ink)}
.press h2.pr-h2::before{content:"\\2766"; display:block; color:var(--red); font-family:"EB Garamond",serif; font-size:1.3em; letter-spacing:0; margin-bottom:.45em}
.press h3.pr-h3{font-family:"EB Garamond",serif; font-style:italic; font-size:1.1em; margin:1.5em 0 .5em}
.pr-list{margin:.7em 0 .9em; padding-left:1.6em}
.pr-list li{margin:.18em 0; padding-left:.2em}
.pr-list li::marker{color:var(--red)}
.pr-quote{margin:1.4em 1.5em; text-align:center; font-style:italic; font-size:1.12em; line-height:1.45}
.pr-quote p{margin:0}
.pr-quote cite{display:block; font-style:normal; font-size:.8em; margin-top:.5em; color:var(--faded); font-family:"IM Fell SC",serif; letter-spacing:.08em}
.pr-note{margin:1.3em 0; padding:.8em 0; border-top:1px solid var(--rule); border-bottom:1px solid var(--rule); font-size:.95em}
.pr-cap{display:flex; align-items:baseline; gap:.8em; font-size:.84em; color:var(--faded); margin-bottom:.45em}
.pr-cap .pr-sc{color:var(--ink); white-space:nowrap; flex-shrink:0}
.pr-lang{font-style:italic}
.pr-copy{margin-left:auto; font:inherit; font-size:.9em; background:none; border:0; border-bottom:1px solid var(--rule); color:var(--faded); cursor:pointer; padding:0}
.pr-code,.pr-table,.pr-plate{margin:1.7em 0}
.pr-code pre{margin:0; padding:1em 1.1em; background:#ebe2cf; border-top:1px solid var(--ink); border-bottom:1px solid var(--ink); overflow:auto; max-height:560px;
  font-family:var(--press-mono); font-size:.72em; line-height:1.6; color:#1d1813; font-feature-settings:normal}
.pr-code pre code{background:none; padding:0; font-size:inherit}
.press code{font-family:var(--press-mono); font-size:.8em; background:#e9dfca; padding:.05em .3em; border-radius:2px}
.pr-under{margin:.55em 0 0; font-size:.86em; line-height:1.45; color:#3a3127; text-align:left; text-indent:0; font-style:italic}
.pr-under .pr-sc{font-style:normal}
.pr-platehead{display:flex; align-items:baseline; gap:.8em; font-size:.86em; margin-bottom:.5em}
.pr-platetitle{font-style:italic}
.pr-platehead a{margin-left:auto; font-size:.9em; color:var(--faded)}
.pr-frame{border:1px solid var(--ink); outline:1px solid var(--ink); outline-offset:3px; margin:6px 4px 4px; background:var(--paper)}
.pr-frame iframe{display:block; width:100%; border:0}
.pr-scroll{overflow:auto}
.pr-table table{border-collapse:collapse; width:100%; font-size:.86em; font-feature-settings:"onum","tnum","kern"; border-top:2px solid var(--ink); border-bottom:2px solid var(--ink)}
.pr-table th{font-family:"IM Fell SC",serif; font-weight:400; letter-spacing:.06em; text-align:left; border-bottom:1px solid var(--ink); padding:.5em .7em}
.pr-table td{padding:.38em .7em; vertical-align:top; border:0}
.pr-table tbody tr:nth-child(odd) td{background:#ede5d3}
.pr-ai{text-align:center; font-style:italic; font-size:.82em; color:var(--faded); max-width:34em; margin:.9em auto 0; line-height:1.45}
.pr-end{color:var(--red); margin-left:.3em}
.pr-sources h2{margin-top:0}
.pr-sources ol{font-size:.86em; line-height:1.45; padding-left:1.8em; margin:0}
.pr-sources li{margin:.3em 0}
.pr-sources li::marker{font-family:"IM Fell",serif; color:var(--faded)}
.pr-back{display:block; text-align:center; margin-top:34px; font-family:"IM Fell SC",serif; letter-spacing:.14em; font-size:.85em}
/* contents page */
.pr-name{font-family:"IM Fell",serif; font-size:clamp(46px,9vw,96px); line-height:.95; text-align:center; margin:.08em 0 .05em; letter-spacing:-.005em}
.pr-name em{display:block; font-size:.38em; font-style:italic; margin-top:.22em}
.pr-folio{display:flex; justify-content:space-between; gap:1em; border-top:3px double var(--ink); border-bottom:1px solid var(--ink); padding:.35em .2em; margin:18px 0 8px;
  font-family:"IM Fell SC",serif; letter-spacing:.12em; font-size:.8em}
.pr-blurb{text-align:center; font-style:italic; max-width:31em; margin:18px auto 6px; color:#3a3127}
.pr-search{display:flex;flex-wrap:wrap;align-items:center;gap:.6em;margin:1em 0}
.pr-search input,.pr-search button{font:inherit;border:1px solid var(--red);padding:.45em .75em}
.pr-search input{flex:1 1 14em;min-width:0;color:var(--ink);background:transparent}
.pr-search button{background:var(--red);color:var(--paper);cursor:pointer}
.pr-toc{list-style:none; margin:0; padding:0}
.pr-toc li{padding:.95em 0; border-bottom:1px solid #d6cab2}
.pr-toc li:last-child{border-bottom:0}
.pr-toc a{text-decoration:none; color:var(--ink); display:block}
.pr-toc .pr-line{display:flex; align-items:baseline; gap:.5em}
.pr-toc .pr-num{font-family:"IM Fell SC",serif; color:var(--red); min-width:2.6em; letter-spacing:.05em}
.pr-toc .pr-title{font-family:"IM Fell",serif; font-size:1.32em; line-height:1.15}
.pr-toc .pr-dots{flex:1; border-bottom:1px dotted var(--faded); transform:translateY(-.3em); min-width:1.5em}
.pr-toc .pr-date{font-size:.88em; color:var(--faded); white-space:nowrap}
.pr-toc .pr-tdek{display:block; font-style:italic; font-size:.92em; color:#4a4034; margin:.25em 0 0 3.1em; line-height:1.4}
.pr-toc a:hover .pr-title{color:var(--red)}
@media (max-width:560px){
  .press{margin:0 0 28px; padding:30px 18px 34px; border-left:0; border-right:0}
  .pr-p{text-align:left}
  .pr-toc .pr-dots,.pr-toc .pr-date{display:none}
  .pr-toc .pr-tdek{margin-left:0}
  .pr-folio span:nth-child(2){display:none}
}
</style>
<script>addEventListener('click',(e)=>{const b=e.target.closest('[data-copy]');if(!b)return;const c=b.closest('figure').querySelector('pre');navigator.clipboard?.writeText(c.innerText).then(()=>{b.textContent='copied';setTimeout(()=>b.textContent='copy',1200)})});</script>`;

const PUBLICATION = 'Dispatches from the Spark';

export const appsPage = (state, slug) => factoryPage(state, slug, posts);

export function blogIndex(state, query) {
  const g = state.genome;
  const list = sorted();
  const total = list.length;
  const q = (query || '').trim().slice(0, 100);
  const terms = q.toLowerCase().split(/\s+/);
  const entries = list.map((post, i) => ({ post, number: total - i })).filter(({ post }) => {
    const text = [post.title, post.dek, ...post.tags].join(' ').toLowerCase();
    return terms.every(term => text.includes(term));
  });
  const body = `${BLOG_CSS}${PRESS_CSS}
<div class="press">
  <div class="pr-mast" style="margin-bottom:10px">
    <span class="pr-kicker">The lab notebook of ${esc(ME.name)}</span>
    <h1 class="pr-name">Dispatches<em>from the Spark</em></h1>
  </div>
  <div class="pr-folio"><span>Vol. I</span><span>Composed by machine &middot; Los Angeles</span><span>No. ${roman(Math.max(total, 1))}</span></div>
  <p class="pr-blurb">Whenever the Spark has nothing else to do, an agent on it researches the week&rsquo;s technology news in depth, explains it plainly, and rebuilds the idea in working code you can play with.</p>
  <form class="pr-search" role="search" action="/blog#contents">
    <input type="search" name="q" maxlength="100" aria-label="Search dispatches" placeholder="Search titles, summaries or tags" value="${esc(q)}">
    <button>Search</button>
    ${q ? '<a href="/blog#contents">Clear</a>' : '<a href="#contents">Browse all</a>'}
  </form>
  ${q ? '' : factoryNote() + pressSection()}
  <h2 class="pr-h2" id="contents" style="margin-top:28px">Contents · ${entries.length}</h2>
  ${q && !entries.length ? '<p>No matches. Try a shorter phrase or clear the search.</p>' : ''}
  ${total ? `<ol class="pr-toc">${entries.map(({ post: p, number }) => `<li><a href="/blog/${esc(p.slug)}">
    <span class="pr-line"><span class="pr-num">${roman(number)}.</span><span class="pr-title">${esc(p.title)}</span><span class="pr-dots"></span><span class="pr-date">${esc(fmtDate(p.publishedAt))}</span></span>
    <span class="pr-tdek">${esc(p.dek)}</span></a></li>`).join('\n    ')}</ol>` : '<p class="pr-blurb">The first dispatch is being set in type.</p>'}
  <span class="pr-orn">&#8258;</span>
  <p class="pr-ai" style="margin-top:0"><a href="/blog/feed.xml">Subscribe by RSS</a> &middot; Set in EB Garamond &amp; IM Fell</p>
</div>`;
  const head = `<link rel="alternate" type="application/rss+xml" title="${esc(PUBLICATION)}" href="/blog/feed.xml">
${ldJson({ '@context': 'https://schema.org', '@type': 'Blog', name: PUBLICATION, url: `${SITE_ORIGIN}/blog`, description: BLOG_DESC,
    author: { '@type': 'Person', name: ME.name, url: SITE_ORIGIN }, inLanguage: 'en',
    blogPost: list.slice(0, 30).map((p) => ({ '@type': 'BlogPosting', headline: p.title, url: `${SITE_ORIGIN}/blog/${p.slug}`, datePublished: p.publishedAt })) })}`;
  return page({ g, state, path: '/blog', title: `${PUBLICATION} — ${ME.name}`, body, meta: {
    description: BLOG_DESC, canonical: '/blog', image: '/og/blog.png', imageAlt: PUBLICATION, head } });
}

export function blogPost(state, slug) {
  const p = posts.get(slug);
  if (!p) return null;
  const g = state.genome;
  const n = { first: true, flush: false, listing: 0, plate: 0, table: 0 };
  const blocks = p.blocks.map((b) => renderBlock(b, p, n));
  // Tail-piece on the last paragraph of the article proper.
  const lastP = blocks.map((h, i) => [h, i]).filter(([h]) => h.startsWith('<p class="pr-p')).pop();
  if (lastP) blocks[lastP[1]] = lastP[0].replace(/<\/p>$/, '<span class="pr-end" aria-hidden="true">&#10086;</span></p>');
  const body = `${BLOG_CSS}
<article class="press">
  <header class="pr-mast">
    <span class="pr-kicker"><a href="/blog" style="text-decoration:none">${PUBLICATION}</a> &middot; No. ${roman(issueNo(p.slug))}</span>
    <h1>${esc(p.title)}</h1>
    <p class="pr-dek">${inline(p.dek)}</p>
    <span class="pr-by"><time datetime="${esc(p.publishedAt)}">${esc(fmtDate(p.publishedAt))}</time>${p.rev > 1 ? ` &middot; revised <time datetime="${esc(p.updatedAt)}">${esc(fmtDate(p.updatedAt))}</time>` : ''}${p.tags.length ? ` &middot; ${p.tags.map(tag => `<a href="/blog?q=${encodeURIComponent(tag)}#contents">${esc(tag)}</a>`).join(', ')}` : ''}</span>
    <p class="pr-ai">Researched, written and set by an AI agent (${esc(p.by)}) from the sources listed at the end. It can be wrong; the plates are its own recreations, not the original systems.</p>
  </header>
  <hr class="pr-rule">
  ${factoryNote(p.slug)}
  ${blocks.join('\n  ')}
  <hr class="pr-rule">
  <section class="pr-sources">
    <h2 class="pr-h2">Sources</h2>
    <ol>${p.sources.map((s) => `<li><a href="${esc(s.url)}" rel="noopener nofollow">${esc(s.title)}</a></li>`).join('')}</ol>
  </section>
  <a class="pr-back" href="/blog">&#8592; All dispatches</a>
</article>`;
  const url = `${SITE_ORIGIN}/blog/${p.slug}`;
  const head = `<link rel="alternate" type="application/rss+xml" title="${esc(PUBLICATION)}" href="/blog/feed.xml">
<link rel="alternate" type="text/markdown" title="Markdown" href="/blog/${esc(p.slug)}.md">
${ldJson({
    '@context': 'https://schema.org', '@type': 'BlogPosting', headline: p.title, description: p.dek,
    url, mainEntityOfPage: url, datePublished: p.publishedAt, dateModified: p.updatedAt || p.publishedAt,
    image: `${SITE_ORIGIN}/og/blog.png`, keywords: p.tags.join(', '), inLanguage: 'en',
    author: { '@type': 'Person', name: ME.name, url: SITE_ORIGIN },
    publisher: { '@type': 'Person', name: ME.name, url: SITE_ORIGIN },
    isPartOf: { '@type': 'Blog', name: PUBLICATION, url: `${SITE_ORIGIN}/blog` },
    citation: p.sources.map((src) => ({ '@type': 'CreativeWork', name: src.title, url: src.url })),
    wordCount: proseWords(p), isAccessibleForFree: true,
    creditText: `Researched, written and coded by an AI agent (${p.by || DEFAULT_BY}); published by ${ME.name}.`,
  })}`;
  return page({ g, state, path: '/blog', title: `${p.title} — ${PUBLICATION}`, body, meta: {
    description: p.dek, canonical: `/blog/${p.slug}`, type: 'article', ogTitle: p.title,
    image: '/og/blog.png', imageAlt: `${PUBLICATION}: ${p.title}`,
    published: p.publishedAt, modified: p.updatedAt || p.publishedAt, head } });
}

// A demo is a whole HTML document the agent wrote. It is served with a CSP
// sandbox (opaque origin even when opened directly), no network beyond the
// pinned CDNs, and no way to frame it anywhere but here.
const DEMO_CSP = [
  'sandbox allow-scripts allow-pointer-lock',
  "default-src 'none'",
  "script-src 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval' https://cdn.jsdelivr.net https://unpkg.com https://esm.sh",
  "style-src 'unsafe-inline' https://cdn.jsdelivr.net https://unpkg.com https://fonts.googleapis.com",
  'font-src https://fonts.gstatic.com https://cdn.jsdelivr.net data:',
  'img-src data: blob:',
  'media-src data: blob:',
  'connect-src https://cdn.jsdelivr.net https://unpkg.com https://esm.sh',
  'worker-src blob:',
  "frame-ancestors 'self'",
  "form-action 'none'",
  "base-uri 'none'",
].join('; ');

// The plate kit. Every demo is served with this injected ahead of its own
// code, so a plate matches the printed page no matter what the agent wrote:
// paper, ink, the blog's own type, quiet controls, and theme defaults for the
// chart libraries it is likely to use. `window.PLATE` carries the palette for
// anything drawn by hand on a canvas.
export const PLATE = {
  paper: '#f3ecdc', paper2: '#ebe2cf', ink: '#231d16', faded: '#6b5f50', rule: '#b9ab92',
  red: '#8b2a1c', blue: '#2f5d73', ochre: '#a8741a', green: '#4f6b3a', plum: '#6a3d5c',
  serif: '"EB Garamond", "Iowan Old Style", Palatino, Georgia, serif',
  display: '"IM Fell", "EB Garamond", Georgia, serif',
  mono: 'ui-monospace, "SF Mono", Menlo, Consolas, monospace',
};
PLATE.series = [PLATE.red, PLATE.blue, PLATE.ochre, PLATE.green, PLATE.plum, PLATE.faded];

// Was the demo designed for a dark screen? Judged from the colours it paints
// its surfaces with: CSS backgrounds and full-canvas fills.
export function designedDark(html) {
  const cols = [...html.matchAll(/background(?:-color)?\s*:\s*(#[0-9a-f]{3,8}|rgba?\([^)]*\))/gi)].map((m) => m[1])
    .concat([...html.matchAll(/(?:--(?:bg|background|surface|panel)[\w-]*)\s*:\s*(#[0-9a-f]{3,8})/gi)].map((m) => m[1]));
  const lum = (c) => {
    let r, g, b;
    if (c[0] === '#') {
      const h = c.length <= 5 ? c.slice(1, 4).split('').map((x) => x + x).join('') : c.slice(1, 7);
      [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
    } else [r, g, b] = (c.match(/[\d.]+/g) || [255, 255, 255]).map(Number);
    return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  };
  if (/color-scheme\s*:\s*dark/i.test(html)) return true;
  const page = html.match(/(?:^|[\s,}>;])(?:html|body|:root)\s*\{[^}]*?background(?:-color)?\s*:\s*(#[0-9a-f]{3,8}|rgba?\([^)]*\))/i);
  if (page) return lum(page[1]) < 0.35;
  const ls = cols.map(lum).filter((x) => Number.isFinite(x));
  if (!ls.length) return false;
  return ls.filter((x) => x < 0.35).length > ls.length / 2;
}

function plateKit(origin, dark) {
  const f = (file) => `url(${origin}/fonts/${file}) format("woff2")`;
  return `<style id="plate-kit">
@font-face{font-family:"EB Garamond";src:${f('ebg-roman.woff2')};font-weight:400 800;font-display:swap}
@font-face{font-family:"EB Garamond";src:${f('ebg-italic.woff2')};font-weight:400 800;font-style:italic;font-display:swap}
@font-face{font-family:"IM Fell";src:${f('fell-roman.woff2')};font-display:swap}
@font-face{font-family:"IM Fell";src:${f('fell-italic.woff2')};font-style:italic;font-display:swap}
@font-face{font-family:"IM Fell SC";src:${f('fell-sc.woff2')};font-display:swap}
:root{color-scheme:light;--paper:${PLATE.paper};--paper2:${PLATE.paper2};--ink:${PLATE.ink};--faded:${PLATE.faded};--rule:${PLATE.rule};--red:${PLATE.red};--blue:${PLATE.blue};--ochre:${PLATE.ochre}}
html,body{background:var(--paper)!important;color:var(--ink)!important}
body{font-family:${PLATE.serif}!important;font-size:16px;line-height:1.45;font-feature-settings:"kern","liga","onum";margin:0;padding:14px 16px}
h1,h2,h3,h4{font-family:${PLATE.display}!important;font-weight:400!important;color:var(--ink)!important;letter-spacing:normal!important;text-transform:none!important}
h1{font-size:1.45em!important}h2{font-size:1.25em!important}h3,h4{font-size:1.08em!important}
label,legend,th,.label,.legend,dt{font-variant-caps:all-small-caps;letter-spacing:.05em}
div,section,aside,header,footer,main,article,nav,fieldset,figure,figcaption,ul,ol,table,tr,td,th,details,summary,.card,.panel{border-color:var(--rule)!important}
*{box-shadow:none!important;text-shadow:none!important;border-radius:2px}
*::before,*::after{box-shadow:none!important}
button,input,select,textarea{font-family:inherit!important;font-size:.95em!important;color:var(--ink)!important;background:#f9f4ea!important;border:1px solid var(--rule)!important;border-radius:2px!important;padding:3px 8px}
button{cursor:pointer;font-variant-caps:all-small-caps;letter-spacing:.06em}
button:hover,button.active,button[aria-pressed=true]{border-color:var(--red)!important;color:var(--red)!important}
input[type=range]{-webkit-appearance:none!important;appearance:none!important;height:18px!important;background:transparent!important;border:0!important;padding:0!important;accent-color:var(--red)}
input[type=range]::-webkit-slider-runnable-track{height:1px!important;background:var(--ink)!important;border:0!important;box-shadow:none!important}
input[type=range]::-webkit-slider-thumb{-webkit-appearance:none!important;width:11px!important;height:11px!important;margin-top:-5px!important;border-radius:50%!important;background:var(--red)!important;border:1px solid var(--ink)!important;box-shadow:none!important}
input[type=range]::-moz-range-track{height:1px!important;background:var(--ink)!important;border:0!important}
input[type=range]::-moz-range-progress{background:var(--ink)!important}
input[type=range]::-moz-range-thumb{width:11px!important;height:11px!important;border-radius:50%!important;background:var(--red)!important;border:1px solid var(--ink)!important}
input[type=checkbox],input[type=radio]{accent-color:var(--red)}
code,pre,kbd,samp,output,.num,.value,.readout{font-family:${PLATE.mono}!important;font-size:.9em}
a{color:var(--red)}
hr{border:0;border-top:1px solid var(--rule)}
svg text{fill:var(--ink);font-family:${PLATE.serif}}
svg .domain,svg .tick line{stroke:var(--faded)}
svg .grid line,svg .gridline{stroke:var(--rule);stroke-opacity:.6}
::selection{background:#e4d3b0}
</style>
<script id="plate-kit-js">(function(){
var P=window.PLATE=${JSON.stringify(PLATE)};window.PLATE_DARK=${dark ? 'true' : 'false'};
function hook(name,apply){var v;try{Object.defineProperty(window,name,{configurable:true,get:function(){return v},set:function(x){v=x;try{apply(x)}catch(e){}}})}catch(e){}}
hook('Chart',function(C){if(!C||!C.defaults)return;var d=C.defaults;d.color=P.ink;d.borderColor=P.rule;d.font=Object.assign(d.font||{},{family:P.serif,size:13});
 if(d.scale&&d.scale.grid)d.scale.grid.color='rgba(185,171,146,.45)';
 if(d.plugins&&d.plugins.tooltip)Object.assign(d.plugins.tooltip,{backgroundColor:P.paper,titleColor:P.ink,bodyColor:P.ink,borderColor:P.rule,borderWidth:1,cornerRadius:2});
 if(d.elements&&d.elements.line)Object.assign(d.elements.line,{borderWidth:1.6});
 if(d.elements&&d.elements.point)Object.assign(d.elements.point,{radius:2});
 if(C.register)C.register({id:'plateColors',beforeUpdate:function(ch){(ch.data.datasets||[]).forEach(function(s,i){var c=P.series[i%P.series.length];if(!s.borderColor)s.borderColor=c;if(!s.backgroundColor)s.backgroundColor=c+'33';})}});});
var PL={paper_bgcolor:P.paper,plot_bgcolor:P.paper,colorway:P.series,font:{family:P.serif,color:P.ink,size:13},xaxis:{gridcolor:'rgba(185,171,146,.5)',linecolor:P.faded,zerolinecolor:P.rule},yaxis:{gridcolor:'rgba(185,171,146,.5)',linecolor:P.faded,zerolinecolor:P.rule}};
function merge(a,b){var o=Object.assign({},a);for(var k in b){o[k]=(b[k]&&typeof b[k]==='object'&&!Array.isArray(b[k])&&a[k]&&typeof a[k]==='object')?merge(a[k],b[k]):b[k]}return o}

/* Palette remap: re-ink any demo for paper. The server tells us whether the
   demo was designed dark (DARK) or light; colours already in the palette pass
   through; others map by role (bg, fill, line, text), lightness and hue. */
var DARK=window.PLATE_DARK===true;
var PAL={};[P.paper,P.paper2,P.ink,P.faded,P.rule].concat(P.series).forEach(function(c){PAL[c.toLowerCase()]=1});
var RFS=Object.getOwnPropertyDescriptor(CanvasRenderingContext2D.prototype,'fillStyle'),sc=document.createElement('canvas').getContext('2d');
function rgba(s){RFS.set.call(sc,'#010203');RFS.set.call(sc,s);var v=RFS.get.call(sc);if(v==='#010203'&&!/^#010203$/i.test(s))return null;if(v[0]==='#')return[parseInt(v.slice(1,3),16),parseInt(v.slice(3,5),16),parseInt(v.slice(5,7),16),1,v];var m=v.match(/[\\d.]+/g);return m?[+m[0],+m[1],+m[2],m[3]===undefined?1:+m[3],v]:null}
function hsl(r,g,b){r/=255;g/=255;b/=255;var mx=Math.max(r,g,b),mn=Math.min(r,g,b),l=(mx+mn)/2,s=0,h=0,d=mx-mn;if(d){s=l>.5?d/(2-mx-mn):d/(mx+mn);h=mx===r?((g-b)/d+(g<b?6:0)):mx===g?(b-r)/d+2:(r-g)/d+4;h*=60}return[h,s,l]}
function out(hex,a){if(a>=1)return hex;return'rgba('+parseInt(hex.slice(1,3),16)+','+parseInt(hex.slice(3,5),16)+','+parseInt(hex.slice(5,7),16)+','+a+')'}
function neutral(role,L){
 if(DARK){
  if(role==='bg')return L<.12?P.paper:P.paper2;
  if(role==='fill')return L<.12?P.paper:L<.3?P.paper2:L<.6?P.faded:P.ink;
  if(role==='line')return L<.3?P.rule:L<.6?P.faded:P.ink;
  return L>.65?P.ink:L>.4?P.faded:P.ink;}
 if(role==='bg')return L>.8?P.paper:P.paper2;
 if(role==='text')return L<.6?P.ink:P.faded;
 return L<.35?P.ink:L<.7?P.faded:L<.88?P.rule:P.paper;}
var HUES=[[P.red,8],[P.ochre,38],[P.green,95],[P.blue,200],[P.plum,318]],taken={},used=[];
function hd(a,b){var d=Math.abs(a-b)%360;return d>180?360-d:d}
function hueOf(h){var key=Math.round(h/20)%18;if(taken[key])return taken[key];
 var best=null,bd=1e9;HUES.forEach(function(x){if(used.indexOf(x[0])>=0)return;var d=hd(h,x[1]);if(d<bd){bd=d;best=x[0]}});
 if(!best){HUES.forEach(function(x){var d=hd(h,x[1]);if(d<bd){bd=d;best=x[0]}})}else used.push(best);
 return taken[key]=best}
var cache={};
function remap(s,role){if(typeof s!=='string')return s;var k=role+'|'+s;if(k in cache)return cache[k];var c=rgba(s),r=s;
 if(c){var hex=c[4][0]==='#'?c[4].toLowerCase():null;if(!(hex&&PAL[hex])){var x=hsl(c[0],c[1],c[2]),S=x[1],L=x[2],a=c[3];
  if(S<.22||L<.1||L>.93)r=out(neutral(role,L),a);
  else if(role==='bg')r=(DARK&&L<.3)?out(P.paper2,a):out(hueOf(x[0]),Math.min(a,.22));
  else r=out(hueOf(x[0]),a);}}
 return cache[k]=r}
var C2=CanvasRenderingContext2D.prototype,FS=Object.getOwnPropertyDescriptor(C2,'fillStyle'),SS=Object.getOwnPropertyDescriptor(C2,'strokeStyle');
Object.defineProperty(C2,'fillStyle',{configurable:true,get:FS.get,set:function(v){this.__raw=v;FS.set.call(this,typeof v==='string'?remap(v,'fill'):v)}});
Object.defineProperty(C2,'strokeStyle',{configurable:true,get:SS.get,set:function(v){SS.set.call(this,typeof v==='string'?remap(v,'line'):v)}});
function withRole(ctx,role,fn){var raw=ctx.__raw;if(typeof raw!=='string')return fn();var cur=FS.get.call(ctx);FS.set.call(ctx,remap(raw,role));try{return fn()}finally{FS.set.call(ctx,cur)}}
var fR=C2.fillRect,fT=C2.fillText;
C2.fillRect=function(x,y,w,h){var ctx=this,a=arguments;if(w>=this.canvas.width*.9&&h>=this.canvas.height*.9)return withRole(ctx,'bg',function(){return fR.apply(ctx,a)});return fR.apply(ctx,a)};
C2.fillText=function(){var ctx=this,a=arguments;return withRole(ctx,'text',function(){return fT.apply(ctx,a)})};
var stops=CanvasGradient.prototype.addColorStop;CanvasGradient.prototype.addColorStop=function(o,c){return stops.call(this,o,remap(c,'fill'))};
Object.defineProperty(C2,'shadowBlur',{configurable:true,get:function(){return 0},set:function(){}});
function restyle(root){var els=(root||document).querySelectorAll('body *:not(script):not(style):not(iframe)');
 for(var i=0;i<els.length;i++){var e=els[i];if(e.getAttribute('data-plated'))continue;var cs=getComputedStyle(e);
  var col=remap(cs.color,'text');if(col!==cs.color)e.style.setProperty('color',col,'important');
  if(cs.backgroundColor&&cs.backgroundColor!=='rgba(0, 0, 0, 0)'){var R=e.getBoundingClientRect(),small=R.width*R.height<2600;var b=remap(cs.backgroundColor,small?'fill':'bg');if(b!==cs.backgroundColor)e.style.setProperty('background-color',b,'important')}
  if(/gradient/.test(cs.backgroundImage||''))e.style.setProperty('background-image','none','important');
  if(e instanceof SVGElement&&e.tagName!=='svg'){[['fill',e.tagName==='text'?'text':'fill'],['stroke','line']].forEach(function(q){var v=cs[q[0]];if(v&&v!=='none'&&!/url\\(/.test(v)){var m=remap(v,q[1]);if(m!==v)e.style.setProperty(q[0],m,'important')}})}
  e.setAttribute('data-plated','1')}}
function pass(){try{restyle()}catch(e){}}
document.addEventListener('DOMContentLoaded',pass);addEventListener('load',pass);
var n=0,iv=setInterval(function(){pass();if(++n>8)clearInterval(iv)},600);
try{new MutationObserver(function(ms){var go=false;ms.forEach(function(m){if(m.addedNodes&&m.addedNodes.length)go=true});if(go)pass()}).observe(document.documentElement,{childList:true,subtree:true})}catch(e){}
hook('Plotly',function(Pl){['newPlot','react','plot'].forEach(function(fn){var f=Pl[fn];if(typeof f!=='function')return;Pl[fn]=function(el,data,layout,cfg){return f.call(Pl,el,data,merge(PL,layout||{}),Object.assign({displaylogo:false},cfg||{}))}})});
})();</script>`;
}

export function blogDemo(slug, id, origin) {
  const p = posts.get(slug);
  const d = p?.demos[id];
  if (!d) return null;
  const kit = plateKit(origin, designedDark(d.html));
  // Kit first, so the demo's own styles and scripts can still refine it, but
  // after <head> opens when there is one (and before any doctype-less body).
  const html = /<head[^>]*>/i.test(d.html)
    ? d.html.replace(/<head[^>]*>/i, (m) => `${m}\n${kit}`)
    : /<html[^>]*>/i.test(d.html) ? d.html.replace(/<html[^>]*>/i, (m) => `${m}<head>${kit}</head>`) : `${kit}\n${d.html}`;
  const csp = DEMO_CSP.replace("font-src ", `font-src ${origin} `);
  return {
    body: html,
    headers: { 'Content-Security-Policy': csp, 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Robots-Tag': 'noindex',
      'Cache-Control': 'public, max-age=300' },
  };
}

const BLOG_DESC = 'Technology news explained in plain words and rebuilt in working code and interactive demos, researched and written by an AI agent on a DGX Spark.';

export function blogFeed(origin) {
  const list = sorted().slice(0, 30);
  const items = list.map((p) => `<item><title>${esc(p.title)}</title><link>${origin}/blog/${p.slug}</link><guid isPermaLink="true">${origin}/blog/${p.slug}</guid><pubDate>${new Date(p.publishedAt).toUTCString()}</pubDate>${p.tags.map((t) => `<category>${esc(t)}</category>`).join('')}<description>${esc(p.dek)}</description><content:encoded>${esc(toMarkdownHtml(p))}</content:encoded></item>`).join('');
  const built = list.length ? new Date(list[0].updatedAt || list[0].publishedAt).toUTCString() : new Date(0).toUTCString();
  return `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:content="http://purl.org/rss/1.0/modules/content/"><channel><title>${esc(PUBLICATION)}</title><link>${origin}/blog</link><atom:link href="${origin}/blog/feed.xml" rel="self" type="application/rss+xml"/><description>${esc(BLOG_DESC)}</description><language>en</language><lastBuildDate>${built}</lastBuildDate>${items}</channel></rss>`;
}

// ------------------------------------------------------- agents & search ---
// Plain-text views for crawlers and AI agents. Post text is already a small markdown subset
// (**bold**, *italic*, `code`, [link](url)), so it passes through; everything else is rebuilt.

const mdCell = (t) => String(t).replace(/\|/g, '\\|').replace(/\n/g, ' ');
export function postMarkdown(p, origin = SITE_ORIGIN) {
  const url = `${origin}/blog/${p.slug}`;
  const out = [`# ${p.title}`, '', `> ${p.dek}`, '',
    `Published ${p.publishedAt.slice(0, 10)}${p.rev > 1 ? `, revised ${String(p.updatedAt).slice(0, 10)}` : ''} · ${PUBLICATION} · ${url}`,
    `Tags: ${p.tags.join(', ')}`,
    `Researched, written and coded by an AI agent (${p.by || DEFAULT_BY}) and published without human review by ${ME.name}.`, ''];
  for (const b of p.blocks) {
    if (b.type === 'h2') out.push(`## ${b.text}`, '');
    else if (b.type === 'h3') out.push(`### ${b.text}`, '');
    else if (b.type === 'p') out.push(b.text, '');
    else if (b.type === 'list') out.push(...b.items.map((t, i) => `${b.ordered ? `${i + 1}.` : '-'} ${t}`), '');
    else if (b.type === 'quote') out.push(`> ${b.text}${b.cite ? ` — ${b.cite}` : ''}`, '');
    else if (b.type === 'callout') out.push(`> **Note:** ${b.text}`, '');
    else if (b.type === 'code') out.push('```' + (b.lang || ''), b.code, '```', ...(b.caption ? [`*${b.caption}*`] : []), '');
    else if (b.type === 'demo') out.push(`[Interactive demo: ${p.demos[b.id]?.title || b.id}](${url}#demo-${b.id})${b.caption ? ` — ${b.caption}` : ''}`, '');
    else if (b.type === 'table') {
      out.push(`| ${b.head.map(mdCell).join(' | ')} |`, `| ${b.head.map(() => '---').join(' | ')} |`, ...b.rows.map((r) => `| ${r.map(mdCell).join(' | ')} |`));
      if (b.caption) out.push('', `*${b.caption}*`);
      out.push('');
    }
  }
  out.push('## Sources', '', ...p.sources.map((src, i) => `${i + 1}. [${src.title}](${src.url})`), '');
  return out.join('\n');
}
function toMarkdownHtml(p) { return `<pre>${esc(postMarkdown(p))}</pre>`; }

export function blogMarkdown(slug, origin) {
  const p = posts.get(slug);
  return p ? postMarkdown(p, origin) : null;
}

export function llmsTxt(origin, full = false) {
  const list = sorted();
  const head = [`# ${ME.name}`, '', `> ${ME.role}. Personal site and the blog "${PUBLICATION}": ${BLOG_DESC}`, '',
    'Every blog post is available as clean Markdown at the URL ending in `.md`. Posts cite their sources; numbers come from those sources.', ''];
  if (full) return [...head, ...list.map((p) => postMarkdown(p, origin) + '\n---\n')].join('\n');
  return [...head, '## Blog posts', '', ...list.map((p) => `- [${p.title}](${origin}/blog/${p.slug}.md): ${p.dek}`), '',
    '## Site', '', `- [Blog index](${origin}/blog)`, `- [RSS feed](${origin}/blog/feed.xml)`, `- [All posts in one file](${origin}/llms-full.txt)`,
    `- [Projects](${origin}/works)`, `- [About ${ME.name}](${origin}/dossier)`, ''].join('\n');
}

export function sitemapXml(origin, staticPaths) {
  const list = sorted();
  const last = list.length ? (list[0].updatedAt || list[0].publishedAt) : null;
  const urls = [...staticPaths.map((p) => [p, p === '/blog' ? last : null]),
    ...list.map((p) => [`/blog/${p.slug}`, p.updatedAt || p.publishedAt])];
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map(([u, d]) =>
    `<url><loc>${esc(origin + u)}</loc>${d ? `<lastmod>${esc(String(d).slice(0, 10))}</lastmod>` : ''}</url>`).join('\n')}\n</urlset>\n`;
}

// IndexNow: tell Bing (and Yandex, Seznam, Naver) the moment a post changes. Key lives in DATA_DIR.
let indexNowKey = null;
export const getIndexNowKey = () => indexNowKey;
function pingIndexNow(paths) {
  if (!indexNowKey || !/^https:\/\//.test(SITE_ORIGIN)) return;
  const host = new URL(SITE_ORIGIN).host;
  fetch('https://api.indexnow.org/indexnow', {
    method: 'POST', headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify({ host, key: indexNowKey, keyLocation: `${SITE_ORIGIN}/${indexNowKey}.txt`, urlList: paths.map((p) => SITE_ORIGIN + p) }),
    signal: AbortSignal.timeout(10_000),
  }).then((r) => console.log(`[indexnow] ${r.status} ${paths.join(' ')}`)).catch((e) => console.error('[indexnow]', e.message));
}

// ------------------------------------------------------------------- API ---

function authorized(req) {
  const token = process.env.BLOG_TOKEN;
  const got = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  if (!token || token.length < 32 || !got) return false;
  const a = Buffer.from(token), b = Buffer.from(got);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function readBody(req, max) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > max) { reject(new Invalid(`body larger than ${max} bytes`)); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

// Returns [status, object] or null when the route is not ours.
export async function blogApi(req, route) {
  if (route === '/api/blog/apps') return factoryApi(req,{authorized,readBody,posts});
  const pr = await pressApi(req, route, { authorized, readBody });
  if (pr) return pr;
  if (route === '/api/blog/posts' && req.method === 'GET') return [200, { posts: sorted().map(summary) }];
  const m = route.match(/^\/api\/blog\/posts(?:\/([a-z0-9-]{1,80}))?$/);
  if (!m) return null;
  if (!dir) return [503, { error: 'blog storage unavailable' }];
  if (!authorized(req)) return [403, { error: 'forbidden' }];
  if (req.method === 'GET' && m[1] === 'stats') return [200, { posts: stats() }];
  if (req.method === 'GET' && m[1]) {
    const p = posts.get(m[1]);
    return p ? [200, p] : [404, { error: 'no such post' }];
  }
  if (req.method === 'DELETE' && m[1]) {
    if (!unpublish(m[1])) return [404, { error: 'no such post' }];
    pingIndexNow([`/blog/${m[1]}`, '/blog']);
    return [200, { ok: true, unpublished: m[1] }];
  }
  if (req.method === 'POST' && !m[1]) {
    const now = Date.now();
    while (publishTimes.length && publishTimes[0] < now - 3_600_000) publishTimes.shift();
    if (publishTimes.length >= LIMITS.publishPerHour) return [429, { error: 'publish rate limit' }];
    let raw;
    try {
      raw = JSON.parse(await readBody(req, LIMITS.body));
    } catch (e) {
      return [400, { error: e instanceof Invalid ? e.message : 'body is not valid JSON' }];
    }
    try {
      const { full, created } = upsert(raw);
      publishTimes.push(now);
      pingIndexNow([`/blog/${full.slug}`, '/blog']);
      return [created ? 201 : 200, { ok: true, url: `/blog/${full.slug}`, rev: full.rev, created }];
    } catch (e) {
      if (e instanceof Invalid) return [422, { error: e.message }];
      throw e;
    }
  }
  return [405, { error: 'method not allowed' }];
}
