// The cast, and what the genome asks the engraver for.
//
// Every sitter is a real Roman marble in the Metropolitan Museum of Art, from
// its open-access photographs (public domain; object numbers below).
// tools/plates.py prepares them, engrave.js draws them.

import { STYLES, FACE, graft, plateSvg, silhouetteSvg } from './engrave.js';

export const BUSTS = [
  { id: 'augustus',    met: 247993, name: 'AVGVSTVS',     caption: 'marble portrait of the emperor, ca. 14–37 CE' },
  { id: 'caligula',    met: 248851, name: 'GAIVS',        caption: 'known as Caligula, 37–41 CE' },
  { id: 'constantine', met: 252884, name: 'CONSTANTINVS', caption: 'portrait head, ca. 325–370 CE' },
  { id: 'herodotos',   met: 245829, name: 'HERODOTVS',    caption: 'the historian, 2nd century CE' },
  { id: 'woman',       met: 248897, name: 'MATRONA',      caption: 'portrait bust of a woman, ca. 100–120 CE' },
  { id: 'caracalla',   met: 253592, name: 'CARACALLA',    caption: 'portrait of the emperor, 212–217 CE' },
  { id: 'antoninus',   met: 253386, name: 'ANTONINVS PIVS', caption: 'portrait of the emperor, ca. 138–161 CE' },
  { id: 'verus',       met: 248783, name: 'LVCIVS VERVS', caption: 'the co-emperor, broken at the brow, 161–169 CE' },
  { id: 'faustina',    met: 255868, name: 'FAVSTINA',     caption: 'the empress, veiled, ca. 161–180 CE' },
  { id: 'athlete',     met: 248579, name: 'ATHLETA',      caption: 'marble head of an athlete, ca. 138–192 CE' },
];

// Plates that are not portraits: architecture and relief for the other pages.
export const PIECES = {
  column:   { met: 250646, title: 'Marble column with base and capital, ca. 117–138 CE' },
  capital:  { met: 252548, title: 'Marble pilaster capital, 1st century CE' },
  eros:     { met: 254643, title: 'Eros leaning on a reversed torch, sarcophagus fragment, mid-2nd century CE' },
  lions:    { met: 854888, title: 'Marble sarcophagus with lions felling antelope, 3rd century CE' },
  garlands: { met: 239584, title: 'Marble sarcophagus with garlands, ca. 200–225 CE' },
};

export const PLATE_NAMES = new Set([...BUSTS.map((b) => b.id), ...Object.keys(PIECES)]);
export const bustById = (id) => BUSTS.find((b) => b.id === id) || BUSTS[0];
const SEAMS = ['vertical', 'horizontal', 'diagonal'];

// Bump when engrave.js or the plates change: plate URLs are cached for a year.
const EDITION = 1;

// On a dark ground the ink is lighter than the paper, so the plate is cut in reverse.
export const isReverse = (g) => !!g.invert !== (g.edition === 'broadside');

export function carving(g) {
  const a = bustById(g.bust), b = bustById(g.bustB);
  const joined = SEAMS.includes(g.stitch) && b.id !== a.id;
  const at = Math.round((g.stitchAt ?? 0.5) * 100);
  const q = { b: a.id, k: STYLES.includes(g.burin) ? g.burin : 'contour', n: Math.round(g.burinLines || 132), r: isReverse(g) ? 1 : 0 };
  if (joined) Object.assign(q, { d: b.id, s: g.stitch, at });
  return {
    q, key: plateUrl(q), silhouette: plateUrl({ ...q, k: 'paper' }),
    name: joined ? `${a.name} / ${b.name}` : a.name,
    caption: joined ? `chimera, ${g.stitch} graft at ${at}%` : a.caption,
    label: joined ? `Engraving of two Roman marble portraits grafted into one: ${a.name} and ${b.name}` : `Engraving of a Roman marble: ${a.name}, ${a.caption}`,
  };
}

export const plateUrl = (q) => `/art/plate.svg?${Object.entries({ ...q, v: EDITION }).map(([k, v]) => `${k}=${v}`).join('&')}`;
export const plateFile = (name) => `/art/${name}.plate?v=${EDITION}`;

// Query -> a clean request, or null. Everything is an enum or a clamped integer.
export function parsePlate(params) {
  const int = (k, d, lo, hi) => { const v = Number.parseInt(params.get(k) ?? d, 10); return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d; };
  const b = params.get('b'), d = params.get('d'), s = params.get('s'), k = params.get('k') || 'contour';
  if (!PLATE_NAMES.has(b) || !(STYLES.includes(k) || k === 'paper')) return null;
  const q = { b, k, n: int('n', 132, 40, 180), r: int('r', 0, 0, 1) };
  if (d) {
    if (!Object.hasOwn(FACE, b) || !Object.hasOwn(FACE, d) || !SEAMS.includes(s)) return null;
    Object.assign(q, { d, s, at: int('at', 50, 25, 75) });
  }
  if (PIECES[b]) q.bend = b === 'garlands' ? 0.02 : 0.04;
  return q;
}

// `load(name)` returns a decoded plate.
export const composePlate = (q, load) => (q.d ? graft(load(q.b), load(q.d), FACE[q.b], FACE[q.d], q.s, q.at / 100) : load(q.b));
export const cutOpts = (q) => ({ style: q.k, lines: q.n, reverse: !!q.r, bend: q.bend });
export const drawPlate = (q, load) => {
  const p = composePlate(q, load);
  return q.k === 'paper' ? silhouetteSvg(p) : plateSvg(p, cutOpts(q));
};
