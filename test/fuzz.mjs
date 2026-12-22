// Proves the claim the site makes on /lab: no proposal, however hostile, can
// produce an unreadable page or escape the schema. Run: node test/fuzz.mjs

import { DEFAULT_GENOME, applyProposal, palette, reflexProposal, SCHEMA, effective } from '../src/genome.js';
import { emptyMind, restoreMind, parseDecision, decide, arcProgress, briefing, LIMITS } from '../src/mind.js';
import fs from 'node:fs';
import zlib from 'node:zlib';
import { carving, parsePlate, drawPlate, PLATE_NAMES } from '../src/carving.js';
import { readPlate, STYLES } from '../src/engrave.js';
import { stylesheet } from '../src/render.js';
import { ornament, frieze } from '../src/ascii-gen.js';
import { home, works, dossier, lab } from '../src/pages.js';

let fail = 0;
const check = (cond, msg) => { if (!cond) { console.error('  FAIL:', msg); fail++; } };

// Adversarial proposals a real model (or a compromised one) might emit.
const HOSTILE = [
  { paper: 100, invert: false, sat: 100, accentLight: 72, hueA: 60 },   // white on white attempt
  { paper: 0, invert: true, sat: 100, accentLight: 38 },                // black on black attempt
  { grain: 999, glow: 1e9, radius: -500, tracking: 1e6, bustScale: 0 }, // range blowout
  { hueA: NaN, sat: 'purple', accentLight: null, paper: undefined },    // type garbage
  { bust: '../../etc/passwd', font: 'javascript:alert(1)', border: 'x' },// enum escape
  { rule: 99999, motif: '<script>' },
  { ornament: 'rm -rf /', ramp: '../secrets', ornamentSeed: -1e9, fieldRows: 1e9 },
  { railSide: 'top', railWidth: -400, density: 99, measure: 0, heroArt: 'nowhere' },
  { caseMode: 'SHOUT', displayLine: -3, bodySize: 900, restlessness: 42 },
  { tagline: '</pre><script>alert(1)</script>', note: '"><img src=x onerror=alert(1)>' },
  { note: '${process.env.LLM_TOKEN}', tagline: '`+require("fs")+`' },
  { tagline: 'A'.repeat(5000), note: 'B'.repeat(9000) },
  { rev: 99999, by: 'root', at: 'forged' },                              // non-schema fields
  { __proto__: { polluted: true } },
  {}, null, undefined, 'not an object', 42, [],
];

console.log('1. hostile proposals');
for (const [i, h] of HOSTILE.entries()) {
  const { genome } = applyProposal(DEFAULT_GENOME, h);
  const p = palette(genome);
  check(p.ratios.ink >= 7, `#${i} body contrast ${p.ratios.ink} < 7`);
  check(p.ratios.muted >= 4.5, `#${i} muted contrast ${p.ratios.muted} < 4.5`);
  check(p.ratios.link >= 4.5, `#${i} link contrast ${p.ratios.link} < 4.5`);
  check(p.ratios.accentMin >= 3, `#${i} accent contrast ${p.ratios.accentMin} < 3`);
  check(p.ratios.onAccent >= 4.5, `#${i} rail-text contrast ${p.ratios.onAccent} < 4.5`);
  check(p.ratios.onRail >= 4.5, `#${i} rail-shade contrast ${p.ratios.onRail} < 4.5`);
  check(genome.rev === DEFAULT_GENOME.rev, `#${i} rev was writable from a proposal`);
  check(genome.by === DEFAULT_GENOME.by, `#${i} by was writable from a proposal`);
  check(({}).polluted === undefined, `#${i} prototype pollution`);
  for (const [k, spec] of Object.entries(SCHEMA)) {
    const v = genome[k];
    if (spec.kind === 'num') check(Number.isFinite(v), `#${i} ${k} not finite: ${v}`);
    if (spec.kind === 'num' && !spec.wrap) check(v >= spec.min && v <= spec.max, `#${i} ${k}=${v} out of [${spec.min},${spec.max}]`);
    if (spec.kind === 'pick') check(spec.of.includes(v), `#${i} ${k}=${JSON.stringify(v)} not in enum`);
    if (spec.kind === 'text') check(typeof v === 'string' && v.length <= spec.max, `#${i} ${k} length ${v?.length}`);
    if (spec.kind === 'bool') check(typeof v === 'boolean', `#${i} ${k} not boolean`);
  }
  // Nothing the model wrote may survive into markup as active content.
  const evil = '"><img src=x onerror=alert(1)></pre><script>x</script>';
  const { mind } = decide(emptyMind(), { genome, rev: 1, at: 'x', by: evil, decision: parseDecision({
    assess: evil, arc: { action: 'begin', title: evil, target: evil, why: evil, genes: { sat: 70, hueA: 10, ...h && typeof h === 'object' ? h : {} } },
    convictions: { add: evil }, patch: h }) });
  const state = { genome, mind, history: [{ rev: 1, at: new Date().toISOString(), by: 'test', changed: ['sat'], note: genome.note }], alive: true, nextAt: Date.now() + 1e6 };
  for (const [name, fn] of [['home', home], ['works', works], ['dossier', dossier], ['lab', lab]]) {
    const html = fn(state);
    let bodyHtml = html.slice(html.indexOf('</style>'));
    // Exactly one script may exist and it must be the module loader, byte for
    // byte. Allowing <script> into the tag allowlist instead would gut the
    // assertion -- an injected one would then pass. Verify it, then remove it
    // so the scan below can still forbid the tag outright.
    const SCRIPT = '<script type="module" src="/client.js"></script>';
    const scripts = bodyHtml.match(/<script[^>]*>/g) || [];
    check(scripts.length === 1, `#${i} ${name}: expected exactly 1 script, found ${scripts.length}`);
    check(bodyHtml.includes(SCRIPT), `#${i} ${name}: the script tag is not the expected loader`);
    bodyHtml = bodyHtml.replace(SCRIPT, '');
    // Only the static colonnade may use SVG. No arbitrary attributes or elements.
    bodyHtml = bodyHtml.replace(/<svg viewBox="0 0 32 36" fill="currentColor" aria-hidden="true">\s*<path d="[MmlHvVhzZ0-9 .-]+"\/>\s*<\/svg>/, '');
    // The strong assertion: enumerate every tag the rendered body contains and
    // require it to be one the templates themselves emit. Model-authored text
    // cannot introduce a tag at all -- not <script>, not <img onerror>, not a
    // stray </pre> -- because it never survives with a '<' intact. Checking for
    // specific payload strings would be weaker: "onerror=alert(1)" as literal
    // text is inert, and banning it would only ban prose.
    const TAGS = new Set(['html', 'head', 'meta', 'title', 'link', 'style', 'body', 'div',
      'nav', 'span', 'a', 'section', 'h1', 'h2', 'h3', 'p', 'ul', 'li', 'pre', 'article',
      'footer', 'table', 'thead', 'tbody', 'tr', 'th', 'td', 'b', 'aside', 'main', 'hr',
      'button', 'ol', 'header', 'em']);
    for (const m of bodyHtml.matchAll(/<\/?([a-zA-Z][a-zA-Z0-9]*)/g)) {
      check(TAGS.has(m[1].toLowerCase()), `#${i} ${name}: unexpected tag <${m[1]}> in body`);
    }
    // And no attribute may carry a script URI.
    check(!/=["'\s]*javascript:/i.test(bodyHtml), `#${i} ${name}: javascript: uri in an attribute`);
  }
}

console.log('2. random walk — 4000 consecutive reflex mutations');
let g = { ...DEFAULT_GENOME };
let minInk = Infinity, minAcc = Infinity, darkSeen = 0, bustsSeen = new Set();
for (let i = 0; i < 4000; i++) {
  ({ genome: g } = applyProposal(g, reflexProposal(g, i)));
  const p = palette(g);
  minInk = Math.min(minInk, p.ratios.ink);
  minAcc = Math.min(minAcc, p.ratios.accentMin);
  if (g.invert) darkSeen++;
  bustsSeen.add(g.bust);
  check(p.ratios.ink >= 7, `walk ${i}: body contrast ${p.ratios.ink}`);
  check(p.ratios.muted >= 4.5, `walk ${i}: muted contrast ${p.ratios.muted}`);
  check(p.ratios.link >= 4.5, `walk ${i}: link contrast ${p.ratios.link}`);
  check(p.ratios.accentMin >= 3, `walk ${i}: accent contrast ${p.ratios.accentMin}`);
  check(p.ratios.onAccent >= 4.5, `walk ${i}: rail-text contrast ${p.ratios.onAccent}`);
  check(p.ratios.onRail >= 4.5, `walk ${i}: rail-shade contrast ${p.ratios.onRail}`);
  // Circadian flips invert without an operation; the flipped body must hold too.
  const night = palette(effective(g, new Date('2026-01-01T10:00:00Z')));
  check(night.ratios.ink >= 7 && night.ratios.onRail >= 4.5, `walk ${i}: circadian palette breaks contrast`);
  const css = stylesheet(g);
  check(!/NaN|undefined|Infinity/.test(css), `walk ${i}: bad value in stylesheet`);
  // The generated ornament must always produce clean, printable rows: the
  // model picks the algorithm, its density, ramp and seed, so a bad
  // combination must not be able to emit control characters or blow up.
  const band = ornament(g.ornament, 80, Math.round(g.fieldRows), {
    density: g.ornamentDensity, seed: Math.round(g.ornamentSeed), ramp: g.ramp,
    phase: i * 0.37, focus: { x: (i % 10) / 10, y: ((i * 7) % 10) / 10 },
  });
  check(band.length === Math.round(g.fieldRows) || g.ornament === 'meander',
    `walk ${i}: ${g.ornament} returned ${band.length} rows, wanted ${Math.round(g.fieldRows)}`);
  for (const row of band) {
    check(!/[\u0000-\u001f]/.test(row), `walk ${i}: control character in ${g.ornament}`);
    check(row.length <= 80, `walk ${i}: ${g.ornament} row overran to ${row.length}`);
  }
  check(frieze(80, g.ornament, { density: g.ornamentDensity, ramp: g.ramp }).length <= 80,
    `walk ${i}: frieze overran`);
}
console.log(`   worst body contrast ${minInk.toFixed(2)}:1, worst accent ${minAcc.toFixed(2)}:1`);
console.log(`   ${darkSeen} of 4000 revisions dark, ${bustsSeen.size} distinct busts reached`);
check(bustsSeen.size >= 4, 'random walk did not reach most busts');
check(darkSeen > 200 && darkSeen < 3800, 'light/dark balance is degenerate');

console.log('3. every enum value renders');
for (const [key, spec] of Object.entries(SCHEMA)) {
  if (spec.kind !== 'pick') continue;
  for (const v of spec.of) {
    const { genome } = applyProposal(DEFAULT_GENOME, { [key]: v });
    check(genome[key] === v, `${key}=${v} rejected`);
    const html = home({ genome, history: [], alive: false, nextAt: Date.now() });
    check(html.length > 3000 && !/NaN|undefined/.test(stylesheet(genome)), `${key}=${v} rendered badly`);
  }
}

console.log('4. mind');
{
  const g0 = { ...DEFAULT_GENOME, rev: 10 };
  // Hostile decisions never throw and never widen the mind past its limits.
  const JUNK = [null, 42, 'x', [], { arc: 'begin' }, { arc: { action: 'begin', genes: { sat: 70 } } },
    { arc: { action: 'begin', title: 'x', genes: { nope: 1, __proto__: 2, rev: 3 } } },
    { arc: { action: 'begin', title: 'A'.repeat(900), steps: 1e9, genes: Object.fromEntries(Object.keys(SCHEMA).map((k) => [k, DEFAULT_GENOME[k]])) } },
    { convictions: { add: 'C'.repeat(900), drop: -5, revise: { n: 99, text: 'x' } } },
    { convictions: { drop: 'all', revise: 'x', add: { toString: () => 'obj' } } }];
  let m = emptyMind();
  for (const [i, j] of JUNK.entries()) {
    try {
      m = decide(m, { decision: parseDecision(j), genome: g0, rev: 10 + i, at: 'now', by: 'fuzz' }).mind;
    } catch (e) { check(false, `junk decision #${i} threw: ${e.message}`); }
  }
  check(m.arc === null || (m.arc.title.length <= LIMITS.title && m.arc.steps <= LIMITS.maxSteps
    && Object.keys(m.arc.genes).length <= LIMITS.maxGenes), 'arc escaped its limits');
  check(m.convictions.every((c) => c.text.length <= LIMITS.conviction), 'conviction escaped its length');
  check(m.arc === null || !('rev' in m.arc.genes) && !('nope' in m.arc.genes), 'arc accepted non-genes');

  // Six convictions maximum; a seventh is refused, not silently replaced.
  m = emptyMind();
  for (let i = 0; i < 9; i++) m = decide(m, { decision: parseDecision({ convictions: { add: `belief ${i}` } }), genome: g0, rev: i, at: 'now', by: 't' }).mind;
  check(m.convictions.length === LIMITS.convictions, `held ${m.convictions.length} convictions`);

  // An arc measured against the real body: declaring victory early is recorded as such.
  m = decide(emptyMind(), { decision: parseDecision({ arc: { action: 'begin', title: 'Night', genes: { sat: 62, invert: true, hueA: 200 }, steps: 3 } }), genome: g0, rev: 11, at: 'now', by: 't' }).mind;
  check(m.arc?.title === 'Night', 'arc did not begin');
  let r = decide(m, { decision: parseDecision({ arc: { action: 'complete', why: 'bored' } }), genome: g0, rev: 12, at: 'now', by: 't' });
  check(r.mind.arc === null && r.mind.chronicle[0].outcome === 'declared', `early completion recorded as ${r.mind.chronicle[0]?.outcome}`);
  const reached = { ...g0, sat: 63, invert: true, hueA: 195 };
  check(arcProgress(reached, m.arc).fidelity === 1, 'tolerance on reached genes');
  r = decide(m, { decision: parseDecision({ arc: { action: 'complete' } }), genome: reached, rev: 12, at: 'now', by: 't' });
  check(r.mind.chronicle[0].outcome === 'completed', 'true completion not recorded');

  // Ignored arcs lapse; reflexes advance the arc's genes toward their targets.
  let lm = m;
  for (let i = 0; i < 8; i++) lm = decide(lm, { decision: parseDecision({ arc: { action: 'continue' } }), genome: g0, rev: 20 + i, at: 'now', by: 't' }).mind;
  check(lm.arc === null && lm.chronicle[0]?.outcome === 'lapsed', 'overdue arc did not lapse');
  let rg = { ...g0 };
  for (let i = 0; i < 6; i++) rg = applyProposal(rg, reflexProposal(rg, 1000 + i, m.arc)).genome;
  check(arcProgress(rg, m.arc).done >= 2, `reflexes ignored the arc (${arcProgress(rg, m.arc).done}/3)`);

  // A mind from disk is re-validated; the briefing renders for every state.
  const restored = restoreMind({ arc: { title: 'x', genes: { nope: 1 } }, convictions: 'many', journal: [{ assess: 5 }] });
  check(restored.arc === null && Array.isArray(restored.convictions), 'restoreMind trusted disk');
  for (const mm of [emptyMind(), m, lm, r.mind]) {
    const b = briefing({ genome: g0, history: [{ rev: 9, by: 't', changed: ['sat'], note: 'n' }], mind: mm });
    check(typeof b === 'string' && b.length > 200 && !/undefined|NaN/.test(b), 'briefing rendered badly');
  }

  // Engraving: every plate decodes, every pair and seam draws, and the URL the page asks for is one the server accepts.
  const P = {};
  for (const n of PLATE_NAMES) P[n] = readPlate(zlib.gunzipSync(fs.readFileSync(new URL(`../public/art/${n}.plate`, import.meta.url))));
  const load = (n) => P[n], params = (u) => new URL(u, 'http://x').searchParams;
  const ok = (svg) => /^<svg [^>]+><path d="M[-\d]/.test(svg) && !/NaN|undefined|Infinity/.test(svg) && svg.length > 9000;
  const busts = SCHEMA.bust.of;
  let n = 0;
  for (const a of busts) for (const b of busts) for (const stitch of SCHEMA.stitch.of) {
    const burin = STYLES[n++ % STYLES.length];
    const cg = applyProposal(DEFAULT_GENOME, { bust: a, bustB: b, stitch, stitchAt: 0.3, burin, burinLines: 80 }).genome;
    const c = carving(cg), q = parsePlate(params(c.key));
    check(q && q.b === a && q.k === burin && q.n === 80, `plate url ${c.key} did not parse`);
    if (stitch === 'none' || a !== b) check(ok(drawPlate(q, load)), `plate ${a}+${b}:${stitch}:${burin} drew badly`);
  }
  for (const n of PLATE_NAMES) check(ok(drawPlate(parsePlate(params(`/?b=${n}`)), load)), `plate ${n} drew badly`);
  for (const bad of ['', '?b=../../etc/passwd', '?b=augustus&k=<svg>', '?b=augustus&d=column&s=vertical', '?b=augustus&d=verus&s=x', '?b=__proto__', '?b=augustus&d=constructor&s=vertical']) {
    check(parsePlate(params('/' + bad)) === null, `bad plate request accepted: ${bad}`);
  }
  check(parsePlate(params('/?b=augustus&n=1e9&at=-4&r=77')).n <= 180, 'plate line count not clamped');
}

console.log('5. browser-safe modules');
{
  // Modules served to the browser must not touch Node globals at load time; one
  // unguarded process.env once silently killed the entire client.
  const fs = await import('node:fs');
  const src = fs.readFileSync(new URL('../src/server.js', import.meta.url), 'utf8');
  const list = [...src.match(/CLIENT_MODULES = new Set\(\[([\s\S]*?)\]\)/)[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
  check(list.length > 5, 'could not read CLIENT_MODULES');
  for (const name of list) {
    const code = fs.readFileSync(new URL(`../src/${name}`, import.meta.url), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    const bare = code.replace(/typeof process !== 'undefined' && process\.env/g, '');
    check(!/\bprocess\./.test(bare), `${name}: unguarded process.* in a browser module`);
    check(!/from 'node:|require\(/.test(code), `${name}: node-only import in a browser module`);
  }
}

console.log(fail === 0 ? '\nPASS — all invariants hold' : `\nFAILED — ${fail} problem(s)`);
process.exit(fail === 0 ? 0 : 1);
