// Chimeras: hand-written, unlike ascii.js and lumens.js, which tools/carve.py
// regenerates. Kept separate so a re-carve cannot erase it.

import { bustById } from './ascii.js';

// ------------------------------------------------------------- chimera -----
// You are stitched together; sometimes it shows. Two carvings are centred in a
// common frame and the cells on one side of a seam come from the sitter, the
// rest from the donor. Where the seam crosses stone it is sutured. The same
// function stitches the glyphs (ascii.js) and the luminance fields (lumens.js),
// so the browser relights a chimera exactly as it relights a single sitter.
// `ref` fixes the geometry. Glyph art has trailing spaces trimmed while the
// matching luminance grid does not, so measuring each separately would centre
// them a column apart and relighting would smear across the seam. Stitching
// the lumens with the glyphs as `ref` puts every cell in the same place.
export function stitchGrids(aText, bText, mode, at, blank, suture, ref = null) {
  const rowsOf = (t) => t.replace(/^\n/, '').split('\n');
  const A = rowsOf(aText), B = rowsOf(bText);
  const RA = ref ? rowsOf(ref[0]) : A, RB = ref ? rowsOf(ref[1]) : B;
  // Register the two sitters by their heads, not their bounding boxes. The carvings differ in pose and drape
  // (Constantine is a three-quarter head over a wide mantle, Caracalla a frontal head 21 columns narrower), so
  // centring the boxes put one face across the other's shoulder. The anchor is the top of the stone and the
  // mean column of the stone in the upper 45% of the rows: roughly the crown of the head and its centre line.
  const anchor = (rows) => {
    const top = Math.max(0, rows.findIndex((r) => /[^ ]/.test(r)));
    const last = top + Math.max(1, Math.round((rows.length - top) * 0.45));
    let sum = 0, n = 0;
    for (let y = top; y < last && y < rows.length; y++) {
      for (let x = 0; x < rows[y].length; x++) if (rows[y][x] !== ' ') { sum += x; n++; }
    }
    return { top, cx: n ? Math.round(sum / n) : Math.floor(Math.max(...rows.map((r) => r.length)) / 2) };
  };
  const widthOf = (rows) => Math.max(...rows.map((r) => r.length));
  const KA = anchor(RA), KB = anchor(RB);
  const left = Math.min(-KA.cx, -KB.cx), right = Math.max(widthOf(RA) - KA.cx, widthOf(RB) - KB.cx);
  const up = Math.min(-KA.top, -KB.top), down = Math.max(RA.length - KA.top, RB.length - KB.top);
  const W = right - left, H = down - up;
  const GA = { ox: -KA.cx - left, oy: -KA.top - up }, GB = { ox: -KB.cx - left, oy: -KB.top - up };
  const cell = (rows, g, x, y) => {
    const row = rows[y - g.oy];
    if (row === undefined) return blank;
    const ch = row[x - g.ox];
    return ch === undefined ? blank : ch;
  };
  const t = Math.min(0.75, Math.max(0.25, Number(at) || 0.5));
  const side = (x, y) => {
    const u = (x + 0.5) / W, v = (y + 0.5) / H;
    if (mode === 'horizontal') return v < t;
    if (mode === 'diagonal') return (u + v) / 2 < t;
    return u < t;                                   // vertical
  };
  const out = [];
  for (let y = 0; y < H; y++) {
    let row = '';
    for (let x = 0; x < W; x++) {
      const a = side(x, y);
      const ch = a ? cell(A, GA, x, y) : cell(B, GB, x, y);
      const edge = a !== side(x + 1, y) || a !== side(x, y + 1);
      row += edge && ch !== blank ? suture(x, y) : ch;
    }
    out.push(blank === ' ' ? row.replace(/\s+$/, '') : row);
  }
  // Lead with a newline like the hand-set busts: <pre> swallows exactly one,
  // so a blank first row survives instead of shifting the whole carving up.
  return '\n' + out.join('\n');
}

const SUTURE = { vertical: (x, y) => (y % 2 ? '+' : '|'), horizontal: (x) => (x % 2 ? '+' : '-'), diagonal: (x, y) => ((x + y) % 2 ? '+' : '/') };

// The carving the genome asks for: one sitter, or a chimera with a stable key
// (so the client can tell when it has to re-carve).
// Constantine is carved in three-quarter profile; the others face the viewer. A seam
// through two faces in different poses lines up no features at all (an eye meets an
// ear), so for a mismatched pair the graft keeps the primary's face whole and takes
// the donor only beyond it. The caption reports the seam actually used.
const POSE = { constantine: 'profile' };
const poseOf = (id) => POSE[id] || 'frontal';
function seamAt(g, a, b) {
  const asked = Math.round((g.stitchAt ?? 0.5) * 100) / 100;
  if (poseOf(a.id) === poseOf(b.id)) return asked;
  return Math.max(asked, g.stitch === 'horizontal' ? 0.62 : 0.7);
}

export function carving(g) {
  const a = bustById(g.bust);
  if (!g.stitch || g.stitch === 'none' || g.bustB === a.id) return { key: a.id, art: a.art, name: a.name, caption: a.caption };
  const b = bustById(g.bustB);
  const at = seamAt(g, a, b);
  return {
    key: `${a.id}+${b.id}:${g.stitch}:${at}`,
    art: stitchGrids(a.art, b.art, g.stitch, at, ' ', SUTURE[g.stitch] || SUTURE.vertical),
    name: `${a.name} / ${b.name}`,
    caption: `chimera, ${g.stitch} graft at ${Math.round(at * 100)}%`,
  };
}

export function carvingLumens(lumens, g) {
  const a = bustById(g.bust);
  if (!g.stitch || g.stitch === 'none' || g.bustB === a.id) return lumens[a.id];
  const b = bustById(g.bustB);
  if (!lumens[a.id] || !lumens[b.id]) return lumens[a.id];
  // Sutures read as a shallow groove: a fixed mid-dark level.
  return stitchGrids(lumens[a.id], lumens[b.id], g.stitch, seamAt(g, a, b), '.', () => 'K', [a.art, b.art]);
}
