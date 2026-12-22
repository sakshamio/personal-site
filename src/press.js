// The Press Room: a live view of the blog flywheel on /blog.
//
// The Spark's reporter (~/factory/blog/press.py) POSTs a small status object
// with BLOG_TOKEN every ~20 s. Everything in it is validated against a fixed
// shape and escaped on render; the client only swaps in HTML rendered here.

import fs from 'node:fs';
import path from 'node:path';
import { esc } from './render.js';

export const STAGES = [
  ['wire', 'The Wire', 'choosing the story'],
  ['research', 'Research', 'deep research, quotes verified'],
  ['plates', 'Plates', 'building the demos'],
  ['compose', 'Composing', 'drafting the prose'],
  ['edit', 'Editing', 'cutting and checking'],
  ['proof', 'Proofing', 'testing and publishing'],
  ['press', 'To Press', 'live on the site'],
];
const STAGE_IDS = STAGES.map((s) => s[0]);
const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII'];
const STAT_KEYS = ['researchers', 'sources', 'quotes', 'facts', 'words', 'plates', 'tools'];
const STAT_LABEL = { researchers: ['researcher', 'researchers'], sources: ['source', 'sources'], quotes: ['verified quote', 'verified quotes'],
  facts: ['fact', 'facts'], words: ['word', 'words'], plates: ['plate', 'plates'], tools: ['tool call', 'tool calls'] };
const STALE_MS = 3 * 60_000;
const MAX_BODY = 128_000;
const MARKS = { chosen: '&#9758;', done: '&#10003;', pending: '&#9675;', fail: '&#10007;' };

let file = null;
let press = null; // { receivedAt, gpu, idle, lines, log }
const postTimes = [];

export function initPress(blogDir) {
  if (!blogDir) return;
  file = path.join(blogDir, 'press.json');
  try {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    press = { ...validatePress(raw), receivedAt: Number(raw.receivedAt) || 0 };
  } catch { press = null; }
}

class Bad extends Error {}
const str = (v, max, name) => {
  if (v == null || v === '') return '';
  if (typeof v !== 'string') throw new Bad(`${name} must be a string`);
  // Strip control characters; keep it one line.
  return v.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, max);
};
const int = (v, max) => (Number.isFinite(v) ? Math.max(0, Math.min(max, Math.round(v))) : 0);
const time = (v) => { const t = typeof v === 'string' && v.length < 40 ? Date.parse(v) : NaN; return Number.isFinite(t) ? t : 0; };

export function validatePress(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Bad('body must be an object');
  const gpu = raw.gpu && typeof raw.gpu === 'object' ? { agents: int(raw.gpu.agents, 99), tokps: int(raw.gpu.tokps, 100_000) } : null;
  const lines = (Array.isArray(raw.lines) ? raw.lines : []).slice(0, 4).map((l, i) => {
    if (!l || typeof l !== 'object') throw new Bad(`lines[${i}] must be an object`);
    if (!STAGE_IDS.includes(l.stage)) throw new Bad(`lines[${i}].stage must be one of ${STAGE_IDS.join(', ')}`);
    const stats = {};
    for (const k of STAT_KEYS) if (l.stats && Number.isFinite(l.stats[k]) && l.stats[k] > 0) stats[k] = int(l.stats[k], 1_000_000);
    return {
      kind: l.kind === 'research' ? 'research' : 'post',
      title: str(l.title, 160, 'title'),
      stage: l.stage,
      started: time(l.started),
      since: time(l.since),
      note: str(l.note, 240, 'note'),
      stats,
      shortlist: (Array.isArray(l.shortlist) ? l.shortlist : []).slice(0, 6)
        .filter((s) => s && typeof s === 'object' && typeof s.topic === 'string')
        .map((s) => ({ topic: str(s.topic, 140, 'topic'), score: int(s.score, 25), chosen: s.chosen === true })),
      details: (Array.isArray(l.details) ? l.details : []).slice(0, 12)
        .filter((d) => d && typeof d === 'object' && STAGE_IDS.includes(d.stage))
        .map((d) => ({
          stage: d.stage, title: str(d.title, 80, 'title') || 'Details', intro: str(d.intro, 320, 'intro'),
          more: int(d.more, 100_000),
          items: (Array.isArray(d.items) ? d.items : []).slice(0, 12).filter((x) => x && typeof x === 'object' && typeof x.text === 'string')
            .map((x) => ({ text: str(x.text, 200, 'text'), meta: str(x.meta, 60, 'meta'),
              url: typeof x.url === 'string' && x.url.length <= 400 && /^https:\/\/[^\s"'<>]+$/.test(x.url) ? x.url : '',
              mark: Object.hasOwn(MARKS, x.mark) ? x.mark : '' })),
        })),
    };
  });
  const log = (Array.isArray(raw.log) ? raw.log : []).slice(0, 14)
    .filter((e) => e && typeof e === 'object' && typeof e.text === 'string')
    .map((e) => ({ at: time(e.at), text: str(e.text, 200, 'text'), stage: STAGE_IDS.includes(e.stage) ? e.stage : '' }));
  if (gpu) {
    gpu.util = Number.isFinite(raw.gpu.util) ? int(raw.gpu.util,100) : null;
    gpu.temp = Number.isFinite(raw.gpu.temp) ? int(raw.gpu.temp,150) : null;
  }
  return { gpu, idle: str(raw.idle, 200, 'idle'), lines, log };
}

function ago(t, now) {
  if (!t) return '';
  const m = Math.max(0, Math.round((now - t) / 60_000));
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.floor(m / 60);
  return `${h} h ${m % 60 ? `${m % 60} min ` : ''}ago`;
}
function span(t, now) {
  if (!t) return '';
  const m = Math.max(0, Math.round((now - t) / 60_000));
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min`;
}
const plural = (k, n) => `${n.toLocaleString('en-US')} ${STAT_LABEL[k][n === 1 ? 0 : 1]}`;

function renderLine(l, now) {
  const at = STAGE_IDS.indexOf(l.stage);
  const steps = STAGES.map(([, name, gloss], i) => {
    const cls = i < at ? 'done' : i === at ? 'now' : 'next';
    return `<li class="pp-step pp-${cls}"${i === at ? ' aria-current="step"' : ''}><span class="pp-num">${ROMAN[i]}</span><span class="pp-name">${esc(name)}</span><span class="pp-gloss">${esc(gloss)}</span></li>`;
  }).join('');
  const label = l.kind === 'research' ? 'In research' : 'On the press';
  const when = [l.started ? `begun ${esc(ago(l.started, now))}` : '', l.since ? `this stage ${esc(span(l.since, now))}` : ''].filter(Boolean).join(' &middot; ');
  const stats = Object.entries(l.stats).map(([k, n]) => `<span>${esc(plural(k, n))}</span>`).join('<span class="pp-dot">&middot;</span>');
  const secs = l.details.length ? l.details : l.shortlist.length ? [{ stage: 'wire', title: 'The candidates considered', intro: '', more: 0,
    items: l.shortlist.map((x) => ({ text: x.topic, meta: String(x.score), url: '', mark: x.chosen ? 'chosen' : '' })) }] : [];
  const short = secs.filter((d) => STAGE_IDS.indexOf(d.stage) <= at).map((d) => {
    const si = STAGE_IDS.indexOf(d.stage);
    const key = `${l.kind}-${d.stage}-${d.title}`.toLowerCase().replace(/[^a-z0-9-]+/g, '-');
    return `<details class="pp-short" data-k="${esc(key)}"${si === at ? ' open' : ''}><summary><span class="pp-sn">${ROMAN[si]}.</span> <span class="pr-sc">${esc(d.title)}</span>${d.items.length ? `<span class="pp-cnt">${d.items.length + d.more}</span>` : ''}</summary>
${d.intro ? `<p class="pp-intro">${esc(d.intro)}</p>` : ''}${d.items.length ? `<ol>${d.items.map((x) =>
      `<li class="${x.mark === 'chosen' ? 'pp-chosen' : ''}${x.mark === 'pending' ? ' pp-pend' : ''}"><span class="pp-topic">${x.mark ? `<span class="pp-hand pp-m-${x.mark}" aria-label="${x.mark}">${MARKS[x.mark]}</span> ` : ''}${x.url ? `<a href="${esc(x.url)}" rel="nofollow noopener" target="_blank">${esc(x.text)}</a>` : esc(x.text)}</span>${x.meta ? `<span class="pp-dots"></span><span class="pp-score">${esc(x.meta)}</span>` : ''}</li>`).join('')}</ol>` : ''}${d.more ? `<p class="pp-more">and ${d.more.toLocaleString('en-US')} more</p>` : ''}</details>`;
  }).join('\n  ');
  return `<article class="pp-line">
  <div class="pp-head"><span class="pr-sc pp-label">${label}</span><span class="pp-when">${when}</span></div>
  <h3 class="pp-title">${esc(l.title || 'A story not yet chosen')}</h3>
  <ol class="pp-steps">${steps}</ol>
  <p class="pp-note"><span class="pp-cur">${ROMAN[at]}. ${esc(STAGES[at][1])}</span> &mdash; ${esc(l.note || STAGES[at][2])}<span class="pp-ellip" aria-hidden="true"></span></p>
  ${stats ? `<p class="pp-stats">${stats}</p>` : ''}
  ${short}
</article>`;
}

export function pressPanel(now = Date.now()) {
  const stale = !press || now - press.receivedAt > STALE_MS;
  let body;
  if (!press) {
    body = '<p class="pp-quiet">The press room has not reported in yet.</p>';
  } else if (stale) {
    body = `<p class="pp-quiet">The press room is dark: the Spark last reported ${esc(ago(press.receivedAt, now))}. It may be busy with other work or offline.</p>`;
  } else if (!press.lines.length) {
    body = `<p class="pp-quiet">The presses are idle${press.idle ? `: ${esc(press.idle)}` : '.'}</p>`;
  } else {
    body = press.lines.map((l) => renderLine(l, now)).join('\n');
  }
  const log = press && press.log.length ? `<div class="pp-log"><h4 class="pr-sc">From the composing-room log</h4><ul>${press.log.map((e) =>
    `<li><span class="pp-t">${esc(ago(e.at, now))}</span><span class="pp-e">${e.stage ? `<span class="pp-sn">${ROMAN[STAGE_IDS.indexOf(e.stage)]}.</span> ` : ''}${esc(e.text)}</span></li>`).join('')}</ul></div>` : '';
  const gpu = press && !stale && press.gpu ? `<p class="pp-gpu">The Spark: ${press.gpu.agents} ${press.gpu.agents === 1 ? 'request' : 'requests'} in flight, ${press.gpu.tokps.toLocaleString('en-US')} tokens a second.</p>` : '';
  const live = press && !stale;
  return `<div class="pp-top"><span class="pr-sc pp-live${live ? ' on' : ''}">${live ? '<span class="pp-pip" aria-hidden="true"></span>Live' : 'Off the wire'}</span><span class="pp-upd">${press ? `updated ${esc(ago(press.receivedAt, now))}` : ''}</span></div>
${body}
${log}
${gpu}`;
}

export function pressSection() {
  return `<h2 class="pr-h2" style="margin-top:30px">The Press Room</h2>
<section class="pp" id="pressroom" aria-live="polite">${pressPanel()}</section>
<script>(function(){var el=document.getElementById('pressroom');function tick(){if(document.hidden)return;fetch('/api/blog/press',{cache:'no-store'}).then(function(r){return r.ok?r.json():null}).then(function(j){if(!j||typeof j.html!=='string')return;el.innerHTML=j.html;apply()}).catch(function(){})}var mem={};function apply(){var ds=el.querySelectorAll('details[data-k]');for(var i=0;i<ds.length;i++){var k=ds[i].getAttribute('data-k');if(k in mem)ds[i].open=mem[k]}}el.addEventListener('toggle',function(e){var d=e.target;if(d&&d.getAttribute&&d.getAttribute('data-k'))mem[d.getAttribute('data-k')]=d.open},true);setInterval(tick,15000);document.addEventListener('visibilitychange',tick)})();</script>`;
}

// Returns [status, object] or null.
export async function pressApi(req, route, { authorized, readBody }) {
  if (route !== '/api/blog/press') return null;
  if (req.method === 'GET') return [200, { html: pressPanel(), live: !!press && Date.now() - press.receivedAt <= STALE_MS }];
  if (req.method !== 'POST') return [405, { error: 'method not allowed' }];
  if (!authorized(req)) return [403, { error: 'forbidden' }];
  if (!file) return [503, { error: 'blog storage unavailable' }];
  const now = Date.now();
  while (postTimes.length && postTimes[0] < now - 3_600_000) postTimes.shift();
  if (postTimes.length >= 720) return [429, { error: 'press rate limit' }];
  let raw;
  try { raw = JSON.parse(await readBody(req, MAX_BODY)); } catch { return [400, { error: 'body is not valid JSON or too large' }]; }
  try {
    press = { ...validatePress(raw), receivedAt: now };
  } catch (e) {
    if (e instanceof Bad) return [422, { error: e.message }];
    throw e;
  }
  postTimes.push(now);
  try {
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(press));
    fs.renameSync(tmp, file);
  } catch (e) { console.error('[press] save', e.message); }
  return [200, { ok: true }];
}

export const PRESS_CSS = `<style>
.pp{border-top:1px solid var(--ink); border-bottom:1px solid var(--ink); padding:14px 0 16px; position:relative}
.pp::before,.pp::after{content:""; position:absolute; left:0; right:0; border-top:1px solid var(--rule)}
.pp::before{top:3px} .pp::after{bottom:3px}
.pp-top{display:flex; justify-content:space-between; align-items:baseline; font-size:.8em; color:var(--faded); margin:4px 0 10px}
.pp-live{letter-spacing:.14em}
.pp-live.on{color:var(--red)}
.pp-pip{display:inline-block; width:.5em; height:.5em; border-radius:50%; background:var(--red); margin-right:.45em; vertical-align:.08em; animation:pp-blink 2.4s ease-in-out infinite}
@keyframes pp-blink{0%,100%{opacity:1}50%{opacity:.25}}
.pp-line{padding:12px 0 16px}
.pp-line + .pp-line{border-top:1px dashed var(--rule)}
.pp-head{display:flex; flex-wrap:wrap; gap:4px 14px; justify-content:space-between; align-items:baseline; font-size:.82em; color:var(--faded)}
.pp-label{color:var(--ink); letter-spacing:.14em}
.pp-when{font-style:italic}
.press h3.pp-title{font-family:"IM Fell","EB Garamond",serif; font-style:italic; font-size:1.3em; line-height:1.2; margin:.25em 0 .7em; text-wrap:balance}
.pp-steps{list-style:none; margin:0 0 .8em; padding:0; display:grid; grid-template-columns:repeat(7,1fr); border-top:1px solid var(--ink); border-bottom:1px solid var(--ink)}
.pp-step{display:flex; flex-direction:column; align-items:center; text-align:center; padding:7px 3px 8px; line-height:1.15; position:relative; min-width:0}
.pp-step + .pp-step{border-left:1px solid var(--rule)}
.pp-num{font-family:"IM Fell","EB Garamond",serif; font-size:1.15em}
.pp-name{font-family:"IM Fell SC","EB Garamond",serif; font-size:.68em; letter-spacing:.08em; margin-top:2px; overflow-wrap:anywhere}
.pp-gloss{display:none}
.pp-done{color:var(--ink)}
.pp-done .pp-num::after{content:" \\2713"; font-family:"EB Garamond",serif; font-size:.7em; color:var(--faded)}
.pp-next{color:#a99a82}
.pp-now{color:var(--paper); background:var(--ink)}
.pp-now::after{content:""; position:absolute; left:10%; right:10%; bottom:3px; height:2px; background:repeating-linear-gradient(90deg,var(--paper) 0 3px,transparent 3px 7px); background-size:14px 2px; animation:pp-run 1.1s linear infinite; opacity:.75}
@keyframes pp-run{from{background-position:0 0}to{background-position:14px 0}}
.pp-note{margin:0 0 .35em; line-height:1.45}
.pp-cur{font-family:"IM Fell SC","EB Garamond",serif; letter-spacing:.06em; color:var(--red)}
.pp-ellip::after{content:""; animation:pp-dots 1.8s steps(4,end) infinite}
@keyframes pp-dots{0%{content:""}25%{content:"."}50%{content:".."}75%{content:"..."}}
.pp-stats{margin:0; font-size:.86em; color:var(--faded); font-variant-numeric:oldstyle-nums}
.pp-dot{margin:0 .5em; color:var(--rule)}
.pp-short{margin-top:.5em; font-size:.88em}
.pp-short{border-top:1px dotted var(--rule); padding:.25em 0}
.pp-short summary{cursor:pointer; font-size:.86em; color:var(--faded); letter-spacing:.06em; list-style-position:outside}
.pp-short summary .pr-sc{letter-spacing:.1em}
.pp-short[open] summary{color:var(--ink)}
.pp-cnt{float:right; font-variant-numeric:oldstyle-nums; font-style:italic; letter-spacing:0}
.pp-intro{margin:.35em 0 .3em; font-style:italic; color:var(--faded); line-height:1.4}
.pp-more{margin:.2em 0 0; font-style:italic; color:var(--faded); font-size:.92em}
.pp-short a{text-decoration-color:var(--rule)}
.pp-pend{opacity:.75}
.pp-m-done{color:var(--ink)} .pp-m-fail{color:var(--red)} .pp-m-pending{color:var(--faded)}
.pp-short ol{list-style:none; margin:.4em 0 0; padding:0}
.pp-short li{display:flex; align-items:baseline; gap:6px; color:var(--faded)}
.pp-short li.pp-chosen{color:var(--ink)}
.pp-hand{color:var(--red)}
.pp-topic{min-width:0}
.pp-short .pp-dots{flex:1; border-bottom:1px dotted var(--rule); transform:translateY(-.3em); min-width:1em}
.pp-score{font-variant-numeric:oldstyle-nums tabular-nums}
.pp-quiet{font-style:italic; color:var(--faded); text-align:center; margin:.6em 0}
.pp-log{margin-top:12px; border-top:1px solid var(--rule); padding-top:8px}
.press .pp-log h4{font-weight:400; font-size:.78em; letter-spacing:.14em; color:var(--faded); margin:0 0 .4em; text-align:center}
.pp-log ul{list-style:none; margin:0; padding:0; font-size:.84em; line-height:1.4}
.pp-log li{display:grid; grid-template-columns:6.2em 1fr; gap:10px; padding:2px 0}
.pp-log li:first-child{color:var(--ink)}
.pp-log li:not(:first-child){color:var(--faded)}
.pp-t{font-style:italic; text-align:right; white-space:nowrap}
.pp-sn{font-family:"IM Fell","EB Garamond",serif; color:var(--red)}
.pp-gpu{margin:.8em 0 0; text-align:center; font-size:.8em; font-style:italic; color:var(--faded)}
@media (min-width:700px){.pp-gloss{display:block; font-size:.62em; font-style:italic; margin-top:3px; color:inherit; opacity:.8}}
@media (max-width:560px){.pp-name{display:none}.pp-now .pp-name{display:block}.pp-step{padding:6px 1px}.pp-log li{grid-template-columns:4.8em 1fr; gap:8px}}
@media (prefers-reduced-motion:reduce){.pp-pip,.pp-now::after,.pp-ellip::after{animation:none}}
</style>`;


export function sparkStats() {
  return press && Date.now()-press.receivedAt <= STALE_MS ? press.gpu : null;
}
