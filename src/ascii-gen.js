// Generated ornament.
//
// Nothing in here is drawn by hand. Classical ornament is algorithmic by
// nature -- a meander is a repeating spiral, fluting is a sampled cosine, a
// rosette is a polar rose -- so it is generated from parameters the genome
// owns, which means the hourly operation can change the ornament itself rather
// than only its colour.
//
// Every function is pure and deterministic given its arguments, runs in Node
// and the browser alike, and returns plain strings safe to drop into a <pre>.

export const RAMPS = {
  blocks: ' ░▒▓█',
  classic: ' .:-=+*#%@',
  fine: ' ·∙•●',
  line: ' ─┄┈━',
  stone: ' ,;/(#&@',
};

export const RAMP_NAMES = Object.keys(RAMPS);

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const pick = (ramp, v) => ramp[Math.min(ramp.length - 1, Math.max(0, Math.round(clamp01(v) * (ramp.length - 1))))];

// Cheap deterministic value noise -- no tables, no dependencies.
function hash2(x, y, seed) {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(seed | 0, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function noise2(x, y, seed) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash2(xi, yi, seed), b = hash2(xi + 1, yi, seed);
  const c = hash2(xi, yi + 1, seed), d = hash2(xi + 1, yi + 1, seed);
  return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
}
function fbm(x, y, seed, octaves = 3) {
  let sum = 0, amp = 0.5, freq = 1, norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += amp * noise2(x * freq, y * freq, seed + i * 101);
    norm += amp;
    amp *= 0.5; freq *= 2.07;
  }
  return sum / norm;
}

// ------------------------------------------------------------- ornament ----

// A Greek key: a square spiral of the given depth, repeated. Built on a
// boolean grid so the connecting runs between cells line up exactly.
export function meander(cols, depth = 2, ramp = RAMPS.blocks) {
  const d = Math.max(1, Math.min(4, Math.round(depth)));
  const s = 2 * d + 2;                 // spiral bounding box
  const h = s + 1;                     // plus the connecting run beneath it
  const on = Array.from({ length: h }, () => new Uint8Array(cols));

  // A meander IS a rectangular spiral. Walking one with the classic decreasing
  // run lengths (s-1, s-1, s-2, s-2, s-3, …) draws it exactly; the earlier
  // attempt stroked nested rectangles, which fills solid instead of coiling.
  const plot = (x, y) => { if (x >= 0 && x < cols && y >= 0 && y < h) on[y][x] = 1; };

  for (let x0 = 0; x0 < cols; x0 += s + 2) {
    let x = x0, y = s - 1;
    let dir = 0;                       // 0 right, 1 up, 2 left, 3 down
    let len = s - 1;
    let sinceShrink = 0;
    plot(x, y);
    for (let leg = 0; leg < 2 * d + 1 && len > 0; leg++) {
      const [dx, dy] = [[1, 0], [0, -1], [-1, 0], [0, 1]][dir];
      for (let i = 0; i < len; i++) { x += dx; y += dy; plot(x, y); }
      dir = (dir + 1) % 4;
      if (++sinceShrink === 2) { sinceShrink = 0; len--; }
    }
    // The base run that ties consecutive keys into a continuous band.
    for (let bx = x0; bx < Math.min(cols, x0 + s + 2); bx++) plot(bx, h - 1);
  }

  const full = ramp[ramp.length - 1], empty = ramp[0];
  return Array.from(on, (row) => Array.from(row, (v) => (v ? full : empty)).join(''));
}

// Column fluting: a sampled cosine across x, so the flutes are lit from one
// side and the whole band reads as carved rather than striped.
export function fluting(cols, rows, freq = 0.55, ramp = RAMPS.blocks) {
  const out = [];
  for (let y = 0; y < rows; y++) {
    let line = '';
    for (let x = 0; x < cols; x++) {
      const v = 0.5 + 0.5 * Math.cos(x * freq);
      // A slight vertical taper reads as a shaft rather than a flat pattern.
      const taper = 0.82 + 0.18 * Math.sin((y / Math.max(1, rows - 1)) * Math.PI);
      line += pick(ramp, v * taper);
    }
    out.push(line);
  }
  return out;
}

// A polar rose. Petal count and twist are the only parameters that matter.
export function rosette(cols, rows, petals = 6, twist = 0, ramp = RAMPS.blocks, f = {}) {
  const out = [];
  const cx = (cols - 1) * (f.fx ?? 0.5), cy = (rows - 1) * (f.fy ?? 0.5);
  // Character cells are about 0.55 as wide as tall; without this the rose is
  // an ellipse.
  const ar = 0.55;
  for (let y = 0; y < rows; y++) {
    let line = '';
    for (let x = 0; x < cols; x++) {
      const dx = (x - cx) * ar, dy = y - cy;
      const r = Math.hypot(dx, dy) / (Math.min(cols * ar, rows) / 2);
      const th = Math.atan2(dy, dx);
      // Petals should read as petals: shape the rose, then fade only at the
      // rim. Multiplying straight through by (1 - r) washed the whole thing out.
      const petal = Math.abs(Math.cos(petals * th * 0.5 + twist + r * 2.2));
      const edge = clamp01((1 - r) * 2.4);
      const v = clamp01(petal * 1.15 - r * 0.55) * edge;
      line += pick(ramp, v);
    }
    out.push(line);
  }
  return out;
}

// Interfering wavefronts -- the same construction the amplification plot uses
// for intuition, but rendered as relief.
export function interference(cols, rows, sources = 3, phase = 0, ramp = RAMPS.blocks, f = {}) {
  const out = [];
  const n = Math.max(1, Math.min(6, Math.round(sources)));
  const pts = Array.from({ length: n }, (_, i) => ({
    x: cols * (0.5 + 0.42 * Math.cos((i / n) * 6.283 + phase * 0.6)),
    y: rows * (0.5 + 0.42 * Math.sin((i / n) * 6.283 + phase * 0.9)),
  }));
  // A source pinned under the pointer: the ripples come from where you are.
  if (f.fx !== undefined) pts.push({ x: cols * f.fx, y: rows * f.fy });
  for (let y = 0; y < rows; y++) {
    let line = '';
    for (let x = 0; x < cols; x++) {
      let v = 0;
      for (const p of pts) {
        const d = Math.hypot((x - p.x) * 0.55, y - p.y);
        v += Math.sin(d * 0.55 - phase * 2.2);
      }
      line += pick(ramp, 0.5 + v / (2 * pts.length));
    }
    out.push(line);
  }
  return out;
}

// Domain-warped noise: marble veining, essentially.
export function veining(cols, rows, seed = 1, warp = 1.6, phase = 0, ramp = RAMPS.blocks, f = {}) {
  const out = [];
  const ox = ((f.fx ?? 0.5) - 0.5) * 6, oy = ((f.fy ?? 0.5) - 0.5) * 4;
  for (let y = 0; y < rows; y++) {
    let line = '';
    for (let x = 0; x < cols; x++) {
      const sx = x * 0.09 * 0.55 + ox, sy = y * 0.09 + oy;
      const qx = fbm(sx + phase * 0.15, sy, seed, 3);
      const qy = fbm(sx + 5.2, sy + 1.3 - phase * 0.1, seed + 37, 3);
      const v = fbm(sx + warp * qx, sy + warp * qy, seed + 91, 3);
      line += pick(ramp, (v - 0.5) * 1.9 + 0.5);
    }
    out.push(line);
  }
  return out;
}

// A lattice/coffer grid, the ceiling of the room rather than the wall.
export function lattice(cols, rows, pitch = 6, phase = 0, ramp = RAMPS.blocks) {
  const out = [];
  const px = Math.max(2, pitch), py = Math.max(2, Math.round(pitch * 0.55));
  for (let y = 0; y < rows; y++) {
    let line = '';
    for (let x = 0; x < cols; x++) {
      const u = Math.abs(Math.sin((x / px) * Math.PI + phase * 0.4));
      const v = Math.abs(Math.sin((y / py) * Math.PI - phase * 0.25));
      line += pick(ramp, 1 - Math.min(u, v) ** 0.7);
    }
    out.push(line);
  }
  return out;
}

export const ORNAMENTS = ['meander', 'fluting', 'rosette', 'interference', 'veining', 'lattice'];

// One entry point the renderer and the client both use.
//
// `focus` is a normalised pointer position. Each generator reads it in whatever
// way is natural for its own construction -- the rose recentres, the wavefronts
// gain a source under the cursor, the veining samples from a different place --
// so the same control makes every pattern interactive without a special case
// per pattern at the call site.
export function ornament(kind, cols, rows, o = {}) {
  const ramp = RAMPS[o.ramp] || RAMPS.blocks;
  const seed = o.seed ?? 1;
  const phase = o.phase ?? 0;
  const density = o.density ?? 0.5;
  const fx = o.focus?.x ?? 0.5;
  const fy = o.focus?.y ?? 0.5;
  switch (kind) {
    case 'meander':
      return meander(cols, 1 + Math.round(density * 3), ramp);
    case 'fluting':
      return fluting(cols, rows, 0.2 + density * 0.9 + (fx - 0.5) * 0.35, ramp);
    case 'rosette': {
      // A single rose stranded in a wide band reads as scattered noise. Real
      // friezes repeat their rosettes, so tile one square-ish cell across the
      // width -- and let the pointer pick which cell is the centre of attention.
      const petals = 3 + Math.round(density * 9);
      const tileW = Math.max(6, Math.round(rows / 0.55));
      if (cols <= tileW * 1.6) return rosette(cols, rows, petals, phase, ramp, { fx, fy });
      const tiles = Math.max(1, Math.round(cols / tileW));
      const cells = [];
      for (let t = 0; t < tiles; t++) {
        // Each tile is twisted a little differently, and more so the nearer it
        // is to the cursor, so the whole band responds without churning.
        const centre = (t + 0.5) / tiles;
        const near = 1 - Math.min(1, Math.abs(centre - fx) * 3);
        cells.push(rosette(tileW, rows, petals, phase + near * 1.6, ramp, { fx: 0.5, fy }));
      }
      const out = [];
      for (let y = 0; y < rows; y++) {
        let line = '';
        for (const c of cells) line += c[y] ?? '';
        out.push(line.slice(0, cols).padEnd(cols, ramp[0]));
      }
      return out;
    }
    case 'interference':
      return interference(cols, rows, 2 + Math.round(density * 4), phase, ramp, { fx, fy });
    case 'veining':
      return veining(cols, rows, seed, 0.6 + density * 2.4, phase, ramp, { fx, fy });
    case 'lattice':
      return lattice(cols, rows, 3 + Math.round(density * 9), phase + fx * 3, ramp);
    default:
      return fluting(cols, rows, 0.5, ramp);
  }
}

// -------------------------------------------------------------- frieze -----

// A single-line band for section dividers. Same generators, one row tall,
// which keeps the page's ornament from being two unrelated vocabularies.
export function frieze(cols, kind, o = {}) {
  if (kind === 'meander') {
    const rows = meander(cols, 1, RAMPS[o.ramp] || RAMPS.blocks);
    return rows[Math.max(0, rows.length - 2)] ?? rows[0];
  }
  // Render a band and take a row from the middle of it. Asking these
  // generators for a single row directly lands on a degenerate slice -- the
  // lattice, for instance, returns its solid gridline and nothing else.
  const rows = ornament(kind, cols, 7, o);
  return rows[Math.floor(rows.length / 2)] ?? '';
}
