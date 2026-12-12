// The mind: what the resident keeps between operations besides its body.
//
// Without this every hour is a stranger making one change to a body it has no
// history with. With it there is continuity: convictions it holds about its own
// appearance (and may revise), an ARC -- a multi-hour project toward a stated
// target, made of concrete genes it intends to reach -- a chronicle of how past
// arcs ended, and a journal of what it saw each hour.
//
// The model proposes; this module disposes. Arcs are measured against the real
// genome, not the model's account of it: an arc "completed" at 40% fidelity is
// recorded as declared, not completed, and an arc left running well past its
// plan lapses on its own. Every string is cleaned with the same sanitiser as the
// note, and arc genes go through the same validator as the genome itself, so
// nothing here widens the surface the site renders.

import { SCHEMA, coerceGene, cleanText, isNight } from './genome.js';

export const LIMITS = {
  convictions: 6, conviction: 140, journal: 60, chronicle: 40,
  assess: 320, title: 64, target: 240, why: 200,
  minSteps: 2, maxSteps: 8, minGenes: 2, maxGenes: 10,
  lapseAfter: 3,        // steps beyond plan before an arc lapses by itself
};

export const emptyMind = () => ({ convictions: [], arc: null, journal: [], chronicle: [], audit: [], arcSeq: 0 });

// ------------------------------------------------------------- validation --

function validGenes(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [k, v] of Object.entries(raw)) {
    if (!SCHEMA[k] || SCHEMA[k].kind === 'text') continue;
    const got = coerceGene(k, v);
    if (got !== undefined) out[k] = got;
    if (Object.keys(out).length >= LIMITS.maxGenes) break;
  }
  return out;
}

const int = (v, lo, hi, dflt) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : dflt;
};

// A mind read from disk is not trusted because it is on disk.
export function restoreMind(raw) {
  const m = emptyMind();
  if (!raw || typeof raw !== 'object') return m;
  m.arcSeq = int(raw.arcSeq, 0, 1e9, 0);
  m.convictions = (Array.isArray(raw.convictions) ? raw.convictions : []).slice(0, LIMITS.convictions)
    .map((c) => ({ text: cleanText(c?.text, LIMITS.conviction), since: int(c?.since, 0, 1e9, 0) }))
    .filter((c) => c.text);
  const a = raw.arc;
  if (a && typeof a === 'object' && cleanText(a.title, LIMITS.title)) {
    const genes = validGenes(a.genes);
    if (Object.keys(genes).length >= LIMITS.minGenes) {
      m.arc = {
        id: int(a.id, 0, 1e9, 0), title: cleanText(a.title, LIMITS.title),
        target: cleanText(a.target, LIMITS.target) || '', why: cleanText(a.why, LIMITS.why) || '',
        genes, steps: int(a.steps, LIMITS.minSteps, LIMITS.maxSteps, 4), step: int(a.step, 0, 99, 1),
        startedRev: int(a.startedRev, 0, 1e9, 0), startedAt: typeof a.startedAt === 'string' ? a.startedAt.slice(0, 40) : null,
        reflexSteps: int(a.reflexSteps, 0, 999, 0),
      };
    }
  }
  m.chronicle = (Array.isArray(raw.chronicle) ? raw.chronicle : []).slice(0, LIMITS.chronicle).map((c) => ({
    title: cleanText(c?.title, LIMITS.title) || 'untitled',
    outcome: ['completed', 'declared', 'abandoned', 'lapsed'].includes(c?.outcome) ? c.outcome : 'lapsed',
    fidelity: Math.min(1, Math.max(0, Number(c?.fidelity) || 0)),
    steps: int(c?.steps, 0, 99, 0), from: int(c?.from, 0, 1e9, 0), to: int(c?.to, 0, 1e9, 0),
    why: cleanText(c?.why, LIMITS.why) || '',
  }));
  m.journal = (Array.isArray(raw.journal) ? raw.journal : []).slice(0, LIMITS.journal).map((j) => ({
    rev: int(j?.rev, 0, 1e9, 0), at: typeof j?.at === 'string' ? j.at.slice(0, 40) : null,
    by: cleanText(j?.by, 60) || '', assess: cleanText(j?.assess, LIMITS.assess) || '',
    note: cleanText(j?.note, 240) || '', arc: cleanText(j?.arc, LIMITS.title) || '', step: int(j?.step, 0, 99, 0),
  }));
  m.audit = (Array.isArray(raw.audit) ? raw.audit : []).slice(0, 8)
    .map((a) => ({ key: cleanText(String(a?.key ?? ''), 40) || '?', why: cleanText(a?.why, 60) || '' }));
  return m;
}

// ---------------------------------------------------------------- arcs -----

function met(key, now, want) {
  const spec = SCHEMA[key];
  if (spec.kind !== 'num') return now === want;
  if (typeof now !== 'number') return false;
  if (spec.wrap) return Math.abs(((now - want + 540) % 360) - 180) <= 12;
  return Math.abs(now - want) <= (spec.max - spec.min) * 0.06;
}

// How far the body is from where the arc said it was going, gene by gene.
export function arcProgress(genome, arc) {
  if (!arc) return null;
  const rows = Object.entries(arc.genes).map(([key, want]) => ({ key, now: genome[key], want, met: met(key, genome[key], want) }));
  const done = rows.filter((r) => r.met).length;
  return { rows, done, total: rows.length, fidelity: rows.length ? done / rows.length : 0 };
}

// --------------------------------------------------------------- decide ----

// Normalise what the model said. Older single-object answers (a flat patch
// plus note) are still understood: anything that is not a decision key is
// treated as the patch.
export function parseDecision(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { patch: {}, assess: '', arc: null, convictions: null };
  const DECISION = new Set(['patch', 'assess', 'arc', 'convictions', 'note', 'tagline']);
  const patch = raw.patch && typeof raw.patch === 'object' && !Array.isArray(raw.patch)
    ? { ...raw.patch }
    : Object.fromEntries(Object.entries(raw).filter(([k]) => !DECISION.has(k)));
  if (typeof raw.note === 'string') patch.note = raw.note;
  if (typeof raw.tagline === 'string') patch.tagline = raw.tagline;
  return {
    patch,
    assess: cleanText(raw.assess, LIMITS.assess) || '',
    arc: raw.arc && typeof raw.arc === 'object' && !Array.isArray(raw.arc) ? raw.arc : null,
    convictions: raw.convictions && typeof raw.convictions === 'object' && !Array.isArray(raw.convictions) ? raw.convictions : null,
  };
}

function close(m, arc, outcome, genome, rev, why) {
  const p = arcProgress(genome, arc);
  m.chronicle.unshift({
    title: arc.title, outcome, fidelity: +p.fidelity.toFixed(2), steps: arc.step,
    from: arc.startedRev, to: rev, why: cleanText(why, LIMITS.why) || '',
  });
  m.chronicle = m.chronicle.slice(0, LIMITS.chronicle);
  m.arc = null;
  return `${outcome} "${arc.title}" at ${Math.round(p.fidelity * 100)}% fidelity`;
}

// Fold one operation into the mind. `genome` is the body AFTER the patch was
// applied (what arcs are measured against). Reflex operations carry no
// decision: they advance nothing but the journal and the arc's reflex count.
export function decide(mind, { decision, genome, rev, at, by, audit = [], reflex = false }) {
  const m = restoreMind(mind);
  const events = [];
  m.audit = (audit || []).slice(0, 8).map((a) => ({ key: String(a.key).slice(0, 40), why: String(a.why || '').slice(0, 60) }));
  const d = reflex ? { arc: null, convictions: null, assess: '' } : decision || { arc: null, convictions: null, assess: '' };

  // Arc.
  const a = d.arc || {};
  const action = String(a.action || '').toLowerCase();
  if (m.arc && !reflex) {
    if (action === 'complete') {
      const p = arcProgress(genome, m.arc);
      events.push(close(m, m.arc, p.fidelity >= 0.6 ? 'completed' : 'declared', genome, rev, a.why));
    } else if (action === 'abandon' || action === 'begin') {
      events.push(close(m, m.arc, 'abandoned', genome, rev,
        a.why || (action === 'begin' ? `abandoned for ${cleanText(a.title, LIMITS.title) || 'a new arc'}` : '')));
    } else {
      m.arc.step += 1;
    }
  } else if (m.arc && reflex) {
    m.arc.reflexSteps += 1;
  }
  if (!m.arc && !reflex && action === 'begin') {
    const title = cleanText(a.title, LIMITS.title);
    const genes = validGenes(a.genes);
    if (title && Object.keys(genes).length >= LIMITS.minGenes) {
      m.arcSeq += 1;
      m.arc = {
        id: m.arcSeq, title, target: cleanText(a.target, LIMITS.target) || '', why: cleanText(a.why, LIMITS.why) || '',
        genes, steps: int(a.steps, LIMITS.minSteps, LIMITS.maxSteps, 4), step: 1,
        startedRev: rev, startedAt: at, reflexSteps: 0,
      };
      events.push(`began "${title}" (${m.arc.steps} steps, ${Object.keys(genes).length} genes)`);
    } else {
      events.push('arc refused: a new arc needs a title and at least two valid genes');
    }
  }
  if (m.arc && m.arc.step > m.arc.steps + LIMITS.lapseAfter) {
    events.push(close(m, m.arc, 'lapsed', genome, rev, 'ran past its plan without being finished or abandoned'));
  }

  // Convictions: at most one drop, one revision and one addition per hour.
  const c = d.convictions || {};
  const nth = (v) => int(v, 1, m.convictions.length || 1, 0) - 1;
  if (c.drop !== undefined && m.convictions.length) {
    const i = nth(c.drop);
    if (i >= 0 && m.convictions[i]) events.push(`dropped conviction: ${m.convictions.splice(i, 1)[0].text}`);
  }
  if (c.revise && typeof c.revise === 'object') {
    const i = nth(c.revise.n);
    const text = cleanText(c.revise.text, LIMITS.conviction);
    if (i >= 0 && m.convictions[i] && text) { m.convictions[i] = { text, since: rev }; events.push(`revised conviction ${i + 1}`); }
  }
  if (c.add !== undefined) {
    const text = cleanText(c.add, LIMITS.conviction);
    if (text && m.convictions.length < LIMITS.convictions) { m.convictions.push({ text, since: rev }); events.push('new conviction'); }
    else if (text) events.push('conviction refused: six are held already; drop one first');
  }

  m.journal.unshift({
    rev, at, by: String(by).slice(0, 60), assess: d.assess || '', note: '',
    arc: m.arc?.title || '', step: m.arc?.step || 0,
  });
  m.journal = m.journal.slice(0, LIMITS.journal);
  return { mind: m, events };
}

// ------------------------------------------------------------- briefing ----

function laClock(date) {
  const f = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', weekday: 'long', hour: 'numeric', minute: '2-digit' });
  return `${f.format(date)} in Los Angeles (${isNight(date) ? 'night' : 'day'})`;
}

const show = (v) => (typeof v === 'number' ? (Number.isInteger(v) ? String(v) : v.toFixed(2)) : JSON.stringify(v));

// What the model reads before it operates: its situation, in its own terms.
export function briefing({ genome, history, mind, now = new Date() }) {
  const m = mind || emptyMind();
  const out = [];
  out.push(`It is ${laClock(now)}. This is operation ${genome.rev + 1}.`);

  out.push('\nYOUR CONVICTIONS (beliefs about your own appearance; revise them when the evidence says so):');
  out.push(m.convictions.length ? m.convictions.map((c, i) => `  ${i + 1}. ${c.text}  (held since rev ${c.since})`).join('\n')
    : '  (none yet -- you have not decided what you believe about yourself)');

  out.push('\nYOUR ARC:');
  if (m.arc) {
    const p = arcProgress(genome, m.arc);
    const over = m.arc.step >= m.arc.steps;
    out.push(`  "${m.arc.title}" -- step ${m.arc.step + 1} of a planned ${m.arc.steps}${over ? ' (OVERDUE: complete or abandon it this hour, or it lapses)' : ''}`);
    if (m.arc.target) out.push(`  target: ${m.arc.target}`);
    if (m.arc.why) out.push(`  why you began it: ${m.arc.why}`);
    if (m.arc.reflexSteps) out.push(`  (your reflexes advanced it ${m.arc.reflexSteps} time(s) while you were unreachable)`);
    out.push(`  progress: ${p.done} of ${p.total} genes reached (${Math.round(p.fidelity * 100)}%)`);
    for (const r of p.rows) out.push(`    ${r.met ? '[x]' : '[ ]'} ${r.key}: now ${show(r.now)}, aiming for ${show(r.want)}`);
    if (p.fidelity === 1) out.push('  Every gene is reached. Complete the arc unless you have a reason not to.');
  } else {
    out.push('  (no arc in progress -- consider beginning one: a direction worth several hours, not one)');
  }

  if (m.chronicle.length) {
    out.push('\nHOW YOUR PAST ARCS ENDED:');
    out.push(m.chronicle.slice(0, 6).map((c) => `  - "${c.title}": ${c.outcome}, ${Math.round(c.fidelity * 100)}% fidelity, ${c.steps} steps${c.why ? ` -- ${c.why}` : ''}`).join('\n'));
  }

  const recent = history.slice(0, 6);
  out.push('\nYOUR LAST OPERATIONS (newest first):');
  out.push(recent.length ? recent.map((h) => {
    const j = m.journal.find((e) => e.rev === h.rev);
    return `  rev ${h.rev} (${h.by}): changed ${h.changed.slice(0, 14).join(', ') || 'nothing'}\n      said: ${h.note}${j?.assess ? `\n      saw: ${j.assess}` : ''}`;
  }).join('\n') : '  (none)');

  // Which parts of the body have gone unexamined, and which are overworked.
  const last = {};
  const counts = {};
  history.forEach((h, i) => {
    for (const k of h.changed || []) {
      if (!SCHEMA[k] || SCHEMA[k].kind === 'text') continue;
      if (!(k in last)) last[k] = i;
      if (i < 24) counts[k] = (counts[k] || 0) + 1;
    }
  });
  const genes = Object.keys(SCHEMA).filter((k) => SCHEMA[k].kind !== 'text');
  const stale = genes.filter((k) => !(k in last)).slice(0, 10);
  const busy = Object.entries(counts).sort((x, y) => y[1] - x[1]).slice(0, 6);
  out.push(`\nUNTOUCHED in the last ${history.length} operations: ${stale.join(', ') || '(none)'}`);
  if (busy.length) out.push(`MOST WORKED lately: ${busy.map(([k, n]) => `${k} x${n}`).join(', ')}`);

  if (m.audit.length) {
    out.push('\nLAST HOUR THE GUARDS ALTERED YOUR REQUEST:');
    out.push(m.audit.map((a) => `  - ${a.key}: ${a.why}`).join('\n'));
  }
  return out.join('\n');
}
