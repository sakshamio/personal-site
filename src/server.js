import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

import { DEFAULT_GENOME, applyProposal, reflexProposal } from './genome.js';
import * as monster from './monster.js';
import { home, works, dossier, lab, notFound } from './pages.js';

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
    fs.writeFileSync(tmp, JSON.stringify({ genome: state.genome, history: state.history }, null, 2));
    fs.renameSync(tmp, STATE_FILE);
  } catch (e) {
    console.error('[state] could not persist:', e.message);
  }
}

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

  try {
    const r = await monster.propose(state.genome, state.history);
    proposal = r.proposal;
    meta = r.meta;
    by = meta.model;
    state.alive = true;
  } catch (e) {
    reason = e.message;
    state.alive = false;
    console.warn(`[operate] monster unavailable (${reason}); falling back to reflex`);
    proposal = reflexProposal(state.genome, Math.floor(Date.now() / PERIOD_MS));
  }

  let { genome, changed } = applyProposal(state.genome, proposal);

  // A no-op operation is worse than a reflex: the site is supposed to be
  // visibly different every hour. If the model proposed nothing usable, twitch.
  if (changed.length === 0) {
    console.warn('[operate] proposal changed nothing; twitching instead');
    const twitch = applyProposal(state.genome, reflexProposal(state.genome, Date.now()));
    genome = twitch.genome;
    changed = twitch.changed;
    by = by === 'reflex' ? 'reflex' : `${by} (empty → reflex)`;
  }

  genome.rev = state.genome.rev + 1;
  genome.by = by;
  genome.at = new Date().toISOString();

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
  });
  state.history = state.history.slice(0, HISTORY_MAX);
  state.nextAt = Date.now() + PERIOD_MS;
  save();

  console.log(`[operate] rev ${genome.rev} by ${by}: ${changed.join(', ')} (${Date.now() - t0} ms)`);
  return { rev: genome.rev, by, changed };
}

// ------------------------------------------------------------- routing ----

const send = (res, code, type, body, extra = {}) => {
  res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store', ...extra });
  res.end(body);
};

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const route = url.pathname.replace(/\/+$/, '') || '/';

  try {
    switch (route) {
      case '/':        return send(res, 200, 'text/html; charset=utf-8', home(state));
      case '/works':   return send(res, 200, 'text/html; charset=utf-8', works(state));
      case '/dossier': return send(res, 200, 'text/html; charset=utf-8', dossier(state));
      case '/resume':  return send(res, 302, 'text/plain', '', { Location: '/dossier' });
      case '/lab':     return send(res, 200, 'text/html; charset=utf-8', lab(state));

      case '/healthz':
        return send(res, 200, 'application/json', JSON.stringify({
          ok: true, rev: state.genome.rev, sparkReachable: state.alive,
          nextOperationInSec: Math.max(0, Math.round((state.nextAt - Date.now()) / 1000)),
        }));

      case '/api/genome':
        return send(res, 200, 'application/json', JSON.stringify({
          genome: state.genome, history: state.history, alive: state.alive, nextAt: state.nextAt,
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

      case '/robots.txt':
        return send(res, 200, 'text/plain', 'User-agent: *\nAllow: /\n');

      default:
        return send(res, 404, 'text/html; charset=utf-8', notFound(state));
    }
  } catch (e) {
    console.error('[http]', route, e);
    return send(res, 500, 'text/plain', 'The specimen is indisposed.');
  }
});

load();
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
