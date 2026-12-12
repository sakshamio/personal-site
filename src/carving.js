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
  const H = Math.max(RA.length, RB.length);
  const widthOf = (rows) => Math.max(...rows.map((r) => r.length));
  const W = Math.max(widthOf(RA), widthOf(RB));
  const geo = (refRows) => ({ oy: Math.floor((H - refRows.length) / 2), ox: Math.floor((W - widthOf(refRows)) / 2) });
  const GA = geo(RA), GB = geo(RB);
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
export function carving(g) {
  const a = bustById(g.bust);
  if (!g.stitch || g.stitch === 'none' || g.bustB === a.id) return { key: a.id, art: a.art, name: a.name, caption: a.caption };
  const b = bustById(g.bustB);
  const at = Math.round((g.stitchAt ?? 0.5) * 100) / 100;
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
  return stitchGrids(lumens[a.id], lumens[b.id], g.stitch, Math.round((g.stitchAt ?? 0.5) * 100) / 100, '.', () => 'K', [a.art, b.art]);
}
