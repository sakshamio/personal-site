// The engraver: turns a plate (tone + relief, made by tools/plates.py from a
// photograph of a real marble) into copperplate linework.
//
// An engraver has one tool and one ink. Tone comes only from how wide a line
// swells and whether another set crosses it; form comes from the lines bending
// over the surface. So: a set of parallel lines rides over the relief and
// swells where the stone is dark; a second set crosses it in the half-shadows;
// a third in the deep ones. On a dark page the ink is lighter than the paper,
// so the same drawing is made in reverse, swelling where the stone is LIGHT.
//
// Pure and dependency-free. The server calls it for the first paint and the
// browser calls it again when the light moves, so there is one drawing.

export const STYLES = ['contour', 'crosshatch', 'stipple', 'mosaic'];

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// Decompressed bytes -> plate.
export function readPlate(bytes) {
  const w = bytes[0] | (bytes[1] << 8), h = bytes[2] | (bytes[3] << 8), n = w * h;
  if (bytes.length !== 4 + 2 * n) throw new Error('bad plate');
  return { w, h, tone: bytes.subarray(4, 4 + n), relief: bytes.subarray(4 + n) };
}

// Bilinear, 0..255. Outside the plate is 0.
function at(map, w, h, x, y) {
  if (x < 0 || y < 0 || x > w - 1.001 || y > h - 1.001) return 0;
  const x0 = x | 0, y0 = y | 0, fx = x - x0, fy = y - y0, i = y0 * w + x0;
  return (map[i] * (1 - fx) + map[i + 1] * fx) * (1 - fy) + (map[i + w] * (1 - fx) + map[i + w + 1] * fx) * fy;
}

// ------------------------------------------------------------- chimera -----
// Two sitters, one block of stone. The faces are registered by the eyes and
// chin (FACE below, fractions of each plate), the donor is scaled to match,
// and everything beyond the seam is theirs.
// [eye line y, chin y, face centre x], measured on the plates.
export const FACE = {
  augustus: [.485, .93, .50], caligula: [.268, .52, .37], constantine: [.305, .69, .47], herodotos: [.265, .50, .50],
  woman: [.185, .375, .55], caracalla: [.33, .69, .48], antoninus: [.385, .80, .47], verus: [.27, .70, .36],
  faustina: [.39, .72, .565], athlete: [.47, .80, .43],
};

export function graft(a, b, fa, fb, mode, seam) {
  const faceA = (fa[1] - fa[0]) * a.h, faceB = (fb[1] - fb[0]) * b.h, s = faceA / faceB;
  const ax = fa[2] * a.w, ay = fa[0] * a.h, bx = fb[2] * b.w, by = fb[0] * b.h;
  // Common frame in the sitter's pixels, grown to hold the scaled donor.
  const l = Math.min(0, ax - bx * s), r = Math.max(a.w, ax + (b.w - bx) * s);
  const t = Math.min(0, ay - by * s), d = Math.max(a.h, ay + (b.h - by) * s);
  const w = Math.ceil(r - l), h = Math.ceil(d - t), n = w * h;
  const tone = new Uint8Array(n), relief = new Uint8Array(n), cut = new Uint8Array(n);
  // The seam is placed on the face, not the frame, so 0.5 always splits it.
  const k = (clamp(seam, .25, .75) - .5) * 2 * faceA;
  const cx = ax - l + (mode === 'horizontal' ? 0 : k), cy = ay - t + faceA * .42 + (mode === 'horizontal' ? k : 0);
  const [nx, ny] = mode === 'horizontal' ? [0, 1] : mode === 'diagonal' ? [Math.SQRT1_2, Math.SQRT1_2] : [1, 0];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, side = (x - cx) * nx + (y - cy) * ny;
    const px = x + l, py = y + t, qx = (px - ax) / s + bx, qy = (py - ay) / s + by;
    const [m, u, v] = side < 0 ? [a, px, py] : [b, qx, qy];
    tone[i] = u >= 0 && v >= 0 && u < m.w && v < m.h ? m.tone[(v | 0) * m.w + (u | 0)] : 0;
    relief[i] = at(m.relief, m.w, m.h, u, v);
    if (Math.abs(side) < 1.6 && tone[i]) cut[i] = 1;
  }
  return trim({ w, h, tone, relief, cut, seam: { cx, cy, nx, ny } });
}

function trim(p) {
  let x0 = p.w, x1 = 0, y0 = p.h, y1 = 0;
  for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) if (p.tone[y * p.w + x]) {
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  const w = x1 - x0 + 1, h = y1 - y0 + 1, cutout = (m) => {
    const o = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) o.set(m.subarray((y + y0) * p.w + x0, (y + y0) * p.w + x0 + w), y * w);
    return o;
  };
  return { w, h, tone: cutout(p.tone), relief: cutout(p.relief),
    seam: { ...p.seam, cx: p.seam.cx - x0, cy: p.seam.cy - y0 } };
}

// ------------------------------------------------------------- drawing -----

// A swelling line: out along one edge, back along the other. Relative, in tenths of a pixel, which halves
// the bytes; rounding is taken from the running absolute position so it never drifts.
function band(up, dn) {
  let px = Math.round(up[0][0] * 10), py = Math.round(up[0][1] * 10), s = `M${px} ${py}l`, first = true;
  for (const [x, y] of up.slice(1).concat(dn.reverse())) {
    const qx = Math.round(x * 10), qy = Math.round(y * 10), dx = qx - px, dy = qy - py;
    s += (first || dx < 0 ? '' : ' ') + dx + (dy < 0 ? '' : ' ') + dy;
    px = qx; py = qy; first = false;
  }
  return s + 'z';
}

// opts: style, lines (line count over the height), reverse (light ink on dark),
//       light {x,y} in -1..1 or null for the photograph's own light.
// Returns SVG path data in TENTHS of a plate pixel: one string per layer of the cut.
export function engrave(p, opts = {}) {
  const { w, h } = p, style = STYLES.includes(opts.style) ? opts.style : 'contour';
  const lines = clamp(opts.lines || 132, 30, 240), gap = h / lines, reverse = !!opts.reverse;
  const L = opts.light, ll = L ? Math.hypot(L.x, L.y, .8) : 1;

  // Ink wanted at a point, 0..1, or -1 off the stone.
  const ink = (x, y) => {
    const t = at(p.tone, w, h, x, y);
    if (t < 1 || !p.tone[(y | 0) * w + (x | 0)]) return -1;
    let v = t / 255;
    if (L) {
      const gx = at(p.relief, w, h, x + 3, y) - at(p.relief, w, h, x - 3, y);
      const gy = at(p.relief, w, h, x, y + 3) - at(p.relief, w, h, x, y - 3);
      const nl = Math.hypot(gx, gy, 16), lam = (-gx * L.x - gy * L.y + 16 * .8) / (nl * ll);
      v = clamp(v * .62 + .5 * Math.max(0, lam) - .06, 0, 1);
    }
    return reverse ? v : 1 - v;
  };
  if (style === 'stipple') return [stipple(p, ink, gap)];
  if (style === 'mosaic') return [mosaic(p, ink, gap * 1.35)];

  // One family of parallel lines. `tone` maps ink wanted -> coverage of this family.
  const family = (deg, pitch, bend, tone) => {
    const a = deg * Math.PI / 180, ux = Math.cos(a), uy = Math.sin(a), vx = -uy, vy = ux;
    const cx = w / 2, cy = h / 2, R = (Math.abs(ux) * w + Math.abs(uy) * h) / 2 + 2;
    const V = (Math.abs(vx) * w + Math.abs(vy) * h) / 2 + bend, step = Math.max(1.5, gap * .42);
    const out = [];
    for (let v = -V; v <= V; v += pitch) {
      let up = [], dn = [];
      const flush = () => { if (up.length > 1) out.push(band(up, dn)); up = []; dn = []; };
      for (let u = -R; u <= R; u += step) {
        const bx = cx + ux * u + vx * v, by = cy + uy * u + vy * v;
        const lift = bend * (at(p.relief, w, h, bx, by) / 255 - .5);
        const x = bx - vx * lift, y = by - vy * lift, d = ink(x, y);
        const c = d < 0 ? 0 : tone(d);
        if (c < .035) { flush(); continue; }
        const hw = c * pitch / 2;
        up.push([x - vx * hw, y - vy * hw]);
        dn.push([x + vx * hw, y + vy * hw]);
      }
      flush();
    }
    return out.join('');
  };
  const bend = h * (opts.bend ?? .075);
  if (style === 'crosshatch') return [
    family(-38, gap * 1.12, bend * .5, (d) => clamp(d * .62 - .02, 0, .6)),
    family(34, gap * 1.12, bend * .5, (d) => smooth(.34, .95, d) * .58),
    family(0, gap * 1.12, bend * .5, (d) => smooth(.66, 1, d) * .6),
  ];
  return [
    family(0, gap, bend, (d) => clamp(.02 + .86 * d ** 1.12, 0, .84)),
    family(52, gap * 1.15, bend * .6, (d) => smooth(.62, 1, d) * .5),
  ];
}

// Dots on a jittered hexagonal grid, sized by tone.
function stipple(p, ink, gap) {
  const g = gap * .92, out = [];
  let row = 0, s = 7;
  const r = () => ((s = (s * 16807) % 2147483647) / 2147483647 - .5) * g * .5;
  for (let y = g / 2; y < p.h; y += g * .866, row++) for (let x = (row % 2) * g / 2; x < p.w; x += g) {
    const px = x + r(), py = y + r(), d = ink(px, py);
    if (d < .05) continue;
    const q = g * .60 * Math.sqrt(d);
    if (q > .22) { const Q = Math.round(q * 10); out.push(`M${Math.round(px * 10) - Q} ${Math.round(py * 10)}a${Q} ${Q} 0 1 0 ${2 * Q} 0a${Q} ${Q} 0 1 0 ${-2 * Q} 0`); };
  }
  return out.join('');
}

// Tesserae: courses of cut stone, laid along the relief, each trimmed to the tone it has to carry.
function mosaic(p, ink, g) {
  const out = [], { w, h } = p, f = (v) => Math.round(v * 10);
  let s = 11;
  const r = () => ((s = (s * 16807) % 2147483647) / 2147483647 - .5);
  for (let row = 0, y = g / 2; y < h; y += g, row++) for (let x = (row % 2) * g / 2; x < w; x += g) {
    const d = ink(x, y);
    if (d < .03) continue;
    const gx = at(p.relief, w, h, x + 6, y) - at(p.relief, w, h, x - 6, y), gy = at(p.relief, w, h, x, y + 6) - at(p.relief, w, h, x, y - 6);
    // Courses turn with the surface where it slopes, and stay level where it does not.
    const a = clamp(gx * gy / 900, -.6, .6) + r() * .16, q = g * (.10 + .39 * Math.sqrt(d));
    const c = Math.cos(a) * q, e = Math.sin(a) * q;
    out.push(`M${f(x - c + e)} ${f(y - e - c)}L${f(x + c + e)} ${f(y + e - c)} ${f(x + c - e)} ${f(y + e + c)} ${f(x - c - e)} ${f(y - e + c)}z`);
  }
  return out.join('');
}

// The sutures of a chimera: short stitches laid across the seam.
export function sutures(p, spacing) {
  if (!p.seam) return '';
  const { cx, cy, nx, ny } = p.seam, tx = -ny, ty = nx, L = p.w + p.h, k = spacing * .8, out = [];
  const f = (v) => Math.round(v * 10);
  for (let u = -L; u < L; u += spacing) {
    const x = cx + tx * u, y = cy + ty * u;
    if (x < 1 || y < 1 || x > p.w - 1 || y > p.h - 1 || !p.tone[(y | 0) * p.w + (x | 0)]) continue;
    out.push(`M${f(x - nx * k - tx * k * .3)} ${f(y - ny * k - ty * k * .3)}L${f(x + nx * k + tx * k * .3)} ${f(y + ny * k + ty * k * .3)}`);
  }
  return out.join('');
}

export function plateSvg(p, opts = {}) {
  const st = p.seam ? sutures(p, p.h / 30) : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${p.w * 10} ${p.h * 10}">` +
    engrave(p, opts).map((d) => `<path d="${d}"/>`).join('') +
    (st ? `<path d="${st}" fill="none" stroke="#000" stroke-width="${Math.round(p.h / 23)}" stroke-linecap="round"/>` : '') + '</svg>';
}

// The stone's outline, filled. Laid under the linework in the paper's colour so
// whatever is printed behind the bust does not show through between the lines.
export function silhouettePath(p) {
  const out = [], q = 2;
  for (let y = 0; y < p.h; y += q) for (let x = 0; x < p.w; x++) {
    if (!p.tone[y * p.w + x]) continue;
    const x0 = x;
    while (x < p.w && p.tone[y * p.w + x]) x++;
    if (x - x0 > 2) out.push(`M${x0 * 10 + 6} ${y * 10}h${(x - x0) * 10 - 12}v${q * 10 + 1}H${x0 * 10 + 6}z`);
  }
  return out.join('');
}
export const silhouetteSvg = (p) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${p.w * 10} ${p.h * 10}"><path d="${silhouettePath(p)}"/></svg>`;
