import {sparkPage,sparkPanel} from './spark.js';
import {catalog} from './factory.js';
import {appsPage} from './blog.js';
import http from 'node:http';
import zlib from 'node:zlib';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SRC_DIR = path.dirname(fileURLToPath(import.meta.url));

import { readPlate } from './engrave.js';
import { PLATE_NAMES, parsePlate, drawPlate } from './carving.js';
import { DEFAULT_GENOME, applyProposal, reflexProposal, auditProposal } from './genome.js';
import { emptyMind, restoreMind, parseDecision, decide, arcProgress } from './mind.js';
import * as monster from './monster.js';
import { home, works, dossier, lab, project, notFound } from './pages.js';
import { PROJECTS } from './content.js';
import { initBlog, blogIndex, blogPost, blogDemo, blogFeed, blogApi, countView, blogMarkdown, llmsTxt, sitemapXml, getIndexNowKey } from './blog.js';
import { SITE_ORIGIN } from './render.js';

const PORT = Number(process.env.PORT || 3000);
const PERIOD_MS = Number(process.env.MUTATE_INTERVAL_MS || 3_600_000); // one hour
const HISTORY_MAX = 40;

// Railway volumes mount at /data. Without one the site still works -- it just
// forgets its scars on redeploy, which is a worse story but not a broken site.
//
// Existence is not the test: plenty of machines have a /data nobody may write
// to, and discovering that at the end of the first operation loses the result.
// Probe for real, once, at boot.
function pickDataDir() {
  const candidates = [process.env.DATA_DIR, '/data', path.join(process.cwd(), '.data')].filter(Boolean);
  for (const dir of candidates) {
    try {
      fs.mkdirSync(dir, { recursive: true });
      fs.accessSync(dir, fs.constants.W_OK);
      return dir;
    } catch { /* try the next one */ }
  }
  return null; // memory only; save() becomes a no-op
}

const DATA_DIR = pickDataDir();
const STATE_FILE = DATA_DIR ? path.join(DATA_DIR, 'genome.json') : null;

const state = {
  genome: { ...DEFAULT_GENOME },
  history: [],
  mind: emptyMind(),
  alive: false,
  nextAt: Date.now() + PERIOD_MS,
};

function load() {
  if (!STATE_FILE) return console.log('[state] no writable directory; running from memory');
  try {
    const raw = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
    // Re-validate on load: a genome written by an older schema must not be
    // trusted just because it is on disk.
    const { genome } = applyProposal(DEFAULT_GENOME, raw.genome);
    state.genome = { ...genome, rev: raw.genome?.rev ?? 0, by: raw.genome?.by ?? 'genesis', at: raw.genome?.at ?? null };
    state.history = Array.isArray(raw.history) ? raw.history.slice(0, HISTORY_MAX) : [];
    state.mind = restoreMind(raw.mind);
    console.log(`[state] restored rev ${state.genome.rev} with ${state.history.length} operations`);
  } catch {
    console.log('[state] no prior state; starting from the original cast');
  }
}

function save() {
  if (!STATE_FILE) return;
  try {
    // Write-then-rename: a container killed mid-write must not leave behind a
    // truncated genome that fails to parse on the next boot.
    const tmp = `${STATE_FILE}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ genome: state.genome, history: state.history, mind: state.mind }, null, 2));
    fs.renameSync(tmp, STATE_FILE);
  } catch (e) {
    console.error('[state] could not persist:', e.message);
  }
}

// ---------------------------------------------------------------- bus ----

// Every open page holds one of these. Broadcasts are best-effort: a dead socket
// is dropped rather than retried, because the next reload resyncs from the
// server-rendered HTML anyway.
const clients = new Set();

function broadcast(event, data) {
  const frame = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const res of clients) {
    try { res.write(frame); } catch { clients.delete(res); }
  }
}

const publicState = () => ({
  genome: state.genome,
  history: state.history.slice(0, 12),
  mind: publicMind(),
  alive: state.alive,
  nextAt: state.nextAt,
  operating,
});

// What visitors may see of the mind: all of it, minus the guard audit, with
// the arc's progress measured against the live body.
const publicMind = () => {
  const m = state.mind;
  const p = m.arc ? arcProgress(state.genome, m.arc) : null;
  return {
    convictions: m.convictions,
    arc: m.arc ? { ...m.arc, progress: p } : null,
    chronicle: m.chronicle.slice(0, 12),
    journal: m.journal.slice(0, 12),
  };
};

// ------------------------------------------------------------ the hour ----

let operating = false;

async function operate(trigger = 'schedule') {
  if (operating) return { skipped: 'already operating' };
  operating = true;
  try {
    return await runOperation(trigger);
  } finally {
    // Must be released on every path. Without this the first operation is also
    // the last one: the guard stays raised and every later hour is skipped.
    operating = false;
  }
}

async function runOperation(trigger) {
  const t0 = Date.now();
  let by = 'reflex';
  let proposal = null;
  let meta = null;
  let reason = null;
  let decision = null;

  broadcast('operation:start', { trigger, at: new Date().toISOString() });

  try {
    // A visitor-triggered operation is streamed so the page can show the model
    // deliberating; the hourly one has nobody waiting on it, so it does not
    // need the extra machinery.
    const r = trigger === 'summon'
      ? await monster.proposeStream(state.genome, state.history, state.mind,
          (d) => broadcast('operation:delta', d))
      : await monster.propose(state.genome, state.history, state.mind);
    decision = parseDecision(r.proposal);
    proposal = decision.patch;
    meta = r.meta;
    by = meta.model;
    state.alive = true;
  } catch (e) {
    reason = e.message;
    state.alive = false;
    console.warn(`[operate] monster unavailable (${reason}); falling back to reflex`);
    // Reflexes are not thought, but they remember where they were going.
    proposal = reflexProposal(state.genome, Math.floor(Date.now() / PERIOD_MS), state.mind.arc);
  }
  const audit = decision ? auditProposal(proposal) : [];

  let { genome, changed } = applyProposal(state.genome, proposal);

  // A no-op operation is worse than a reflex: the site is supposed to be
  // visibly different every hour. If the model proposed nothing usable, twitch.
  if (changed.length === 0) {
    console.warn('[operate] proposal changed nothing; twitching instead');
    const twitch = applyProposal(state.genome, reflexProposal(state.genome, Date.now(), state.mind.arc));
    genome = twitch.genome;
    changed = twitch.changed;
    by = by === 'reflex' ? 'reflex' : `${by} (empty → reflex)`;
  }

  genome.rev = state.genome.rev + 1;
  genome.by = by;
  genome.at = new Date().toISOString();

  // Fold the operation into the mind. Arcs are measured against the body as
  // it now is, not as the model described it.
  let events = [];
  try {
    const out = decide(state.mind, {
      decision, genome, rev: genome.rev, at: genome.at, by, audit, reflex: !decision,
    });
    out.mind.journal[0].note = genome.note || '';
    state.mind = out.mind;
    events = out.events;
  } catch (e) {
    console.error('[mind] could not fold operation:', e.message);
  }

  state.genome = genome;
  state.history.unshift({
    rev: genome.rev,
    at: genome.at,
    by,
    changed,
    note: genome.note,
    ms: meta?.ms ?? Date.now() - t0,
    trigger,
    error: reason,
    arc: state.mind.arc?.title || null,
    events,
  });
  state.history = state.history.slice(0, HISTORY_MAX);
  state.nextAt = Date.now() + PERIOD_MS;
  save();

  broadcast('genome', publicState());
  console.log(`[operate] rev ${genome.rev} by ${by}: ${changed.join(', ')} (${Date.now() - t0} ms)${events.length ? ` | ${events.join('; ')}` : ''}`);
  return { rev: genome.rev, by, changed };
}

// ------------------------------------------------------------- summon ----

// The summon button points a public control at a GPU in somebody's flat, so it
// is throttled on three axes: one visitor may not spam it, the machine gets a
// floor between jobs however many visitors arrive, and there is a hard ceiling
// per hour. Anything rejected here is a normal, explainable state in the UI
// rather than an error.
const SUMMON = {
  perIpMs: Number(process.env.SUMMON_PER_IP_MS || 8 * 60_000),
  globalMs: Number(process.env.SUMMON_GLOBAL_MS || 90_000),
  hourlyMax: Number(process.env.SUMMON_HOURLY_MAX || 10),
};
const seenIps = new Map();       // ip -> last summon ms
let lastSummon = 0;
let summonTimes = [];            // rolling hour of accepted summons

function summonVerdict(ip) {
  if (!monster.configured()) return { ok: false, why: 'No model is configured.' };
  if (operating) return { ok: false, why: 'An operation is already under way.', busy: true };

  const now = Date.now();
  summonTimes = summonTimes.filter((t) => now - t < 3_600_000);
  if (summonTimes.length >= SUMMON.hourlyMax) {
    return { ok: false, why: 'The Spark has done enough this hour. Try later.' };
  }
  const sinceGlobal = now - lastSummon;
  if (sinceGlobal < SUMMON.globalMs) {
    return { ok: false, why: 'Still recovering from the last operation.',
             retryInSec: Math.ceil((SUMMON.globalMs - sinceGlobal) / 1000) };
  }
  const sinceIp = now - (seenIps.get(ip) ?? -Infinity);
  if (sinceIp < SUMMON.perIpMs) {
    return { ok: false, why: 'You have already summoned it recently.',
             retryInSec: Math.ceil((SUMMON.perIpMs - sinceIp) / 1000) };
  }
  return { ok: true };
}

// Trust the proxy header only for the leftmost hop; Railway sits behind one.
const clientIp = (req) =>
  (req.headers['x-forwarded-for'] || '').split(',')[0].trim() ||
  req.socket.remoteAddress || 'unknown';

// Periodically forget idle visitors so the map cannot grow without bound.
setInterval(() => {
  const cutoff = Date.now() - SUMMON.perIpMs * 4;
  for (const [ip, t] of seenIps) if (t < cutoff) seenIps.delete(ip);
}, 10 * 60_000).unref?.();

// ------------------------------------------------------------- routing ----

const send = (res, code, type, body, extra = {}) => {
  res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store', ...extra });
  res.end(body);
};

// The browser recomputes the stylesheet with the very same modules the server
// uses, so the clamps and the contrast floor have exactly one implementation.
// Only these files are reachable -- it is an allowlist, not a directory server.
const CLIENT_MODULES = new Set(['genome.js', 'engrave.js', 'carving.js', 'content.js', 'render.js',
  'studies.js', 'studio.js', 'studio-ui.js', 'tool-engine.js', 'client.js', 'ascii-gen.js', 'sim-hpc.js', 'moe-model.js', 'viz-common.js', 'viz-hpc-sim.js', 'viz-immortal-daemon.js',
  'viz-modernbert.js', 'viz-populace.js', 'viz-ai-labyrinth.js', 'viz-app-factory.js', 'viz-slack-hermes.js']);

// Self-hosted OFL fonts for the blog's letterpress setting (licences alongside).
// Fixed, never taken from the Host header (it is reflected into CSP and cached responses).
const FONTS = new Set(['ebg-roman.woff2', 'ebg-italic.woff2', 'fell-roman.woff2', 'fell-italic.woff2',
  'fell-sc.woff2', 'OFL-EBGaramond.txt', 'OFL-IMFell.txt']);

function serveModule(res, name) {
  if (!CLIENT_MODULES.has(name)) return send(res, 404, 'text/plain', 'not found');
  try {
    const body = fs.readFileSync(path.join(SRC_DIR, name), 'utf8');
    // Revalidate rather than cache outright. These modules are small, and a
    // stale one after a deploy is a client running against HTML it was not
    // written for -- a much worse trade than one conditional request.
    return send(res, 200, 'text/javascript; charset=utf-8', body,
      { 'Cache-Control': 'no-cache' });
  } catch {
    return send(res, 404, 'text/plain', 'not found');
  }
}

// Engraved plates. SVGs are drawn on demand from the prepared maps and kept, gzipped, in a small LRU; the
// request is parsed to enums and clamped integers first, so the set of possible drawings is bounded.
const plates = new Map(), drawings = new Map();
const ART_DIR = path.join(SRC_DIR, '..', 'public', 'art');
const loadPlate = (name) => {
  if (!plates.has(name)) plates.set(name, readPlate(zlib.gunzipSync(fs.readFileSync(path.join(ART_DIR, `${name}.plate`)))));
  return plates.get(name);
};
function serveArt(req, res, name, params) {
  const year = { 'Cache-Control': 'public, max-age=31536000, immutable' };
  const file = /^([a-z]+)\.plate$/.exec(name)?.[1];
  if (file && PLATE_NAMES.has(file)) {
    return send(res, 200, 'application/octet-stream', fs.readFileSync(path.join(ART_DIR, name)), year);
  }
  const q = name === 'plate.svg' ? parsePlate(params) : null;
  if (!q) return send(res, 404, 'text/plain', 'not found');
  const key = JSON.stringify(q);
  let gz = drawings.get(key);
  if (gz) drawings.delete(key);
  else gz = zlib.gzipSync(drawPlate(q, loadPlate), { level: 6 });
  drawings.set(key, gz);
  if (drawings.size > 48) drawings.delete(drawings.keys().next().value);
  const zipped = /\bgzip\b/.test(req.headers['accept-encoding'] || '');
  return send(res, 200, 'image/svg+xml; charset=utf-8', zipped ? gz : zlib.gunzipSync(gz),
    { ...year, Vary: 'Accept-Encoding', ...(zipped ? { 'Content-Encoding': 'gzip' } : {}) });
}

const server = http.createServer(async (req, res) => {
  // www.<site> -> <site>, same path. Target is built from SITE_ORIGIN, never from the request.
  if (String(req.headers.host || '').toLowerCase().split(':')[0] === `www.${new URL(SITE_ORIGIN).hostname}`) {
    res.writeHead(301, { Location: SITE_ORIGIN + (String(req.url || '/').startsWith('/') ? req.url : '/'), 'Cache-Control': 'public, max-age=86400' });
    return res.end();
  }
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const route = url.pathname.replace(/\/+$/, '') || '/';

  try {
    switch (route) {
      case '/':        return send(res, 200, 'text/html; charset=utf-8', home(state, url.searchParams.get('edition')));
      case '/spark': return send(res,200,'text/html; charset=utf-8',sparkPage(state));
      case '/api/spark': return send(res,200,'application/json',JSON.stringify({html:sparkPanel()}),{'Cache-Control':'no-store'});
      case '/works':   return send(res, 200, 'text/html; charset=utf-8', works(state));
      case '/dossier': return send(res, 200, 'text/html; charset=utf-8', dossier(state));
      case '/resume':  return send(res, 302, 'text/plain', '', { Location: '/dossier' });
      case '/lab':     return send(res, 200, 'text/html; charset=utf-8', lab(state));
      case '/blog':    return send(res, 200, 'text/html; charset=utf-8', blogIndex(state, url.searchParams.get('q')));
      case '/blog/feed.xml':
        return send(res, 200, 'application/rss+xml; charset=utf-8', blogFeed(`https://${req.headers.host || 'anotherdns.com'}`));

      case '/healthz':
        return send(res, 200, 'application/json', JSON.stringify({
          ok: true, rev: state.genome.rev, sparkReachable: state.alive,
          nextOperationInSec: Math.max(0, Math.round((state.nextAt - Date.now()) / 1000)),
        }));

      case '/api/genome':
        return send(res, 200, 'application/json', JSON.stringify({
          genome: state.genome, history: state.history, mind: publicMind(), alive: state.alive, nextAt: state.nextAt,
        }, null, 2));

      // Manual trigger, for demonstrating the thing without waiting an hour.
      // Guarded by a secret so the site cannot be spun by strangers; the Spark
      // has better uses for its GPU.
      case '/api/operate': {
        const secret = process.env.OPERATE_SECRET;
        if (!secret || url.searchParams.get('key') !== secret) {
          return send(res, 403, 'application/json', JSON.stringify({ error: 'forbidden' }));
        }
        const out = await operate('manual');
        return send(res, 200, 'application/json', JSON.stringify(out, null, 2));
      }

      // Live channel. Everything the client needs to re-render itself arrives
      // here; without it the page is simply static until the next reload.
      case '/api/stream': {
        res.writeHead(200, {
          'Content-Type': 'text/event-stream',
          'Cache-Control': 'no-cache, no-transform',
          Connection: 'keep-alive',
          'X-Accel-Buffering': 'no',
        });
        res.write(`retry: 4000\n\n`);
        res.write(`event: genome\ndata: ${JSON.stringify(publicState())}\n\n`);
        clients.add(res);
        // Proxies drop idle connections; a comment frame every 25s is cheaper
        // than letting the browser reconnect over and over.
        const beat = setInterval(() => { try { res.write(': beat\n\n'); } catch {} }, 25_000);
        req.on('close', () => { clearInterval(beat); clients.delete(res); });
        return;
      }

      case '/api/summon': {
        const ip = clientIp(req);
        const verdict = summonVerdict(ip);
        if (!verdict.ok) {
          return send(res, verdict.busy ? 409 : 429, 'application/json', JSON.stringify(verdict));
        }
        lastSummon = Date.now();
        summonTimes.push(lastSummon);
        seenIps.set(ip, lastSummon);
        // Answer immediately and let the operation play out over the stream --
        // the model takes 20-40s and no browser should hold a request open for
        // that just to learn what it already sees live.
        send(res, 202, 'application/json', JSON.stringify({ ok: true, watch: '/api/stream' }));
        operate('summon').catch((e) => console.error('[summon]', e));
        return;
      }

      case '/client.js':
        return serveModule(res, 'client.js');

      case '/robots.txt':
        return send(res, 200, 'text/plain; charset=utf-8', `User-agent: *\nAllow: /\nDisallow: /api/\n\nSitemap: ${SITE_ORIGIN}/sitemap.xml\n`,
          { 'Cache-Control': 'public, max-age=3600' });

      case '/sitemap.xml':
        return send(res, 200, 'application/xml; charset=utf-8',
          sitemapXml(SITE_ORIGIN, ['/', '/works', '/dossier', '/blog', '/spark', '/apps', ...catalog().map(t=>'/apps/'+t.slug), ...PROJECTS.map((p) => `/works/${p.id}`)]), { 'Cache-Control': 'public, max-age=900' });

      case '/llms.txt':
        return send(res, 200, 'text/markdown; charset=utf-8', llmsTxt(SITE_ORIGIN), { 'Cache-Control': 'public, max-age=900' });

      case '/llms-full.txt':
        return send(res, 200, 'text/markdown; charset=utf-8', llmsTxt(SITE_ORIGIN, true), { 'Cache-Control': 'public, max-age=900' });

      default: {
        if (route.startsWith('/js/')) return serveModule(res, route.slice(4));
        if (getIndexNowKey() && route === `/${getIndexNowKey()}.txt`) return send(res, 200, 'text/plain; charset=utf-8', getIndexNowKey());
        if (route.startsWith('/art/')) return serveArt(req, res, route.slice(5), url.searchParams);
        if (route === '/og/blog.png' || route === '/og/site.png') {
          try { return send(res, 200, 'image/png', fs.readFileSync(path.join(SRC_DIR, '..', 'public', 'og', route.slice(4))), { 'Cache-Control': 'public, max-age=86400' }); } catch { /* not built */ }
        }
        if (route.startsWith('/fonts/')) {
          const name = route.slice('/fonts/'.length);
          if (FONTS.has(name)) {
            return send(res, 200, name.endsWith('.txt') ? 'text/plain; charset=utf-8' : 'font/woff2',
              fs.readFileSync(path.join(SRC_DIR, '..', 'public', 'fonts', name)),
              // Demos run in an opaque (sandboxed) origin; fonts need CORS to load there.
              { 'Cache-Control': 'public, max-age=31536000, immutable', 'Access-Control-Allow-Origin': '*' });
          }
        }
        if (route === '/apps' || route.startsWith('/apps/')) {
          const html=appsPage(state,route.slice(6));
          if (html) return send(res,200,'text/html; charset=utf-8',html);
        }
        if (route.startsWith('/api/blog/')) {
          const out = await blogApi(req, route);
          if (out) return send(res, out[0], 'application/json', JSON.stringify(out[1]));
        }
        if (route.startsWith('/blog/')) {
          const parts = route.slice('/blog/'.length).split('/');
          if (parts.length === 1 && parts[0].endsWith('.md')) {
            const md = blogMarkdown(parts[0].slice(0, -3), SITE_ORIGIN);
            if (md) return send(res, 200, 'text/markdown; charset=utf-8', md, { 'Cache-Control': 'public, max-age=300', Link: `<${SITE_ORIGIN}/blog/${parts[0].slice(0, -3)}>; rel="canonical"` });
          } else if (parts.length === 1) {
            const html = blogPost(state, parts[0]);
            if (html) { countView(parts[0], req); return send(res, 200, 'text/html; charset=utf-8', html); }
          } else if (parts.length === 3 && parts[1] === 'demo') {
            const d = blogDemo(parts[0], parts[2], SITE_ORIGIN);
            if (d) return send(res, 200, 'text/html; charset=utf-8', d.body, d.headers);
          }
        }
        if (route.startsWith('/works/')) {
          const p = PROJECTS.find((q) => q.id === route.slice('/works/'.length));
          if (p) return send(res, 200, 'text/html; charset=utf-8', project(state, p));
        }
        return send(res, 404, 'text/html; charset=utf-8', notFound(state));
      }
    }
  } catch (e) {
    console.error('[http]', route, e);
    return send(res, 500, 'text/plain', 'The specimen is indisposed.');
  }
});

load();
initBlog(DATA_DIR);
server.listen(PORT, '0.0.0.0', () => {
  console.log(`[boot] listening on :${PORT}`);
  console.log(`[boot] gateway ${monster.configured() ? process.env.LLM_GATEWAY_URL : 'NOT configured — reflex only'}`);
  console.log(`[boot] state at ${STATE_FILE ?? "memory only"}, operating every ${Math.round(PERIOD_MS / 60000)} min`);
});

// Probe once at boot so the vitals panel is honest before the first hour is up.
monster.pulse().then(({ up, reason }) => {
  state.alive = up;
  console.log(`[boot] spark ${up ? 'reachable' : `unreachable (${reason})`}`);
});

// The hour. setInterval rather than a cron service: this is a single instance,
// and an operation that misses its slot because a container was cold is fine.
setInterval(() => { operate('schedule').catch((e) => console.error('[operate]', e)); }, PERIOD_MS);
setInterval(() => { monster.pulse().then(({ up }) => { state.alive = up; }); }, 5 * 60_000);

for (const sig of ['SIGTERM', 'SIGINT']) {
  process.on(sig, () => { save(); server.close(() => process.exit(0)); });
}
process.on('unhandledRejection', (e) => console.error('[unhandled]', e));
