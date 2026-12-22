// The genome is the only mutable surface on this site.
//
// Everything the hourly operation is allowed to touch lives in this file, and
// nothing here can change copy, routing, or data. Structure moves only within
// enumerated bounds -- the ORDER of the home blocks, which work leads, how an
// index is set -- never what exists. That is the whole safety argument: the
// model does not edit the site, it proposes a genome, and a genome is a fixed
// set of numbers, enums and two short strings. Anything the
// model returns that is not in SCHEMA is dropped on the floor; anything that is
// gets clamped into a range that was chosen to look good at both ends.
//
// The last line of defence is contrast. A mutator that is free to pick hues will
// eventually pick white-on-white, so text colours are not taken on trust: they
// are pushed until they clear a WCAG ratio against the background they actually
// land on. See enforceLegibility().

import { BUSTS } from './carving.js';
import { STYLES } from './engrave.js';
import { ORNAMENTS, RAMP_NAMES } from './ascii-gen.js';
import { PROJECTS } from './content.js';

// ---------------------------------------------------------------- colour ----

const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
const wrapHue = (h) => ((h % 360) + 360) % 360;

function hslToRgb(h, s, l) {
  h = wrapHue(h) / 360;
  s = clamp(s, 0, 100) / 100;
  l = clamp(l, 0, 100) / 100;
  if (s === 0) return [l, l, l];
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const f = (t) => {
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  return [f(h + 1 / 3), f(h), f(h - 1 / 3)];
}

// WCAG 2.1 relative luminance.
function luminance(h, s, l) {
  const lin = (c) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
  const [r, g, b] = hslToRgb(h, s, l).map(lin);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a, b) {
  const la = luminance(...a);
  const lb = luminance(...b);
  const [hi, lo] = la > lb ? [la, lb] : [lb, la];
  return (hi + 0.05) / (lo + 0.05);
}

// Move `fg` along the lightness axis until it clears `target` against `bg`.
// Hue and saturation are preserved -- the colour identity is the point, so only
// lightness is sacrificed, and only as far as it must be.
//
// Both directions are searched. An earlier version picked one direction from
// the background's luminance and walked that way, which is wrong for a
// mid-dark background: it pushed text toward white, where the ratio tops out
// around 3.5:1, when black would have cleared 5:1 comfortably. The fuzz test
// caught it as rail text failing at 2.9:1.
function forceContrast(fg, bg, target) {
  if (contrast(fg, bg) >= target) return fg;
  const [h, s, l0] = fg;
  let best = null;          // nearest lightness that clears the target
  let fallback = l0;        // otherwise, whatever maximises contrast
  let fallbackRatio = -1;
  for (let l = 0; l <= 100; l++) {
    const r = contrast([h, s, l], bg);
    if (r >= target && (best === null || Math.abs(l - l0) < Math.abs(best - l0))) best = l;
    if (r > fallbackRatio) { fallbackRatio = r; fallback = l; }
  }
  return [h, s, best === null ? fallback : best];
}

const css = ([h, s, l]) => `hsl(${Math.round(wrapHue(h))} ${Math.round(clamp(s, 0, 100))}% ${Math.round(clamp(l, 0, 100))}%)`;

// ---------------------------------------------------------------- schema ----

// Every field: how to coerce it, what it may never exceed, which part of the
// body it belongs to (`group`) and one line the model reads about it (`hint`).
// The prompt is generated from this object, so a field added here is a field
// the model understands -- no prompt edit, no drift.
//
// `pick` fields are enums; `num` fields are clamped; `text` fields are stripped
// and cut. Both ends of every range were chosen to look deliberate.
const PROJECT_IDS = PROJECTS.map((p) => p.id);
const HOME_ORDERS = ['field-placard-collection', 'placard-field-collection', 'collection-field-placard',
  'placard-collection-field', 'field-collection-placard', 'collection-placard-field'];

export const SCHEMA = {
  edition: { kind: 'pick', of: ['atlas', 'folio', 'broadside'], group: 'composition', hint: 'atlas pairs measured drawings with Roman capitals, folio uses a flowing italic signature, broadside pairs old printing type with a solid ink plate' },
  engraving: { kind: 'pick', of: ['rosette', 'meridian', 'eclipse', 'plain'], group: 'ornament', hint: 'linework behind the bust: woven ellipses, a globe, offset circles or bare paper' },
  impressions: { kind: 'num', min: 6, max: 42, group: 'ornament', hint: 'number of engraved curves, from a sparse diagram to dense guilloche' },
  // Colour. A duotone by default: one saturated ink and one paper.
  hueA:        { kind: 'num', min: 0, max: 360, wrap: true, group: 'colour', hint: 'the one ink, as a hue angle' },
  hueSpread:   { kind: 'num', min: 18, max: 140, group: 'colour', hint: 'how far the second tone and a split rail sit from the ink' },
  sat:         { kind: 'num', min: 62, max: 100, group: 'colour', hint: 'saturation; never allowed to go grey' },
  accentLight: { kind: 'num', min: 38, max: 72, group: 'colour', hint: 'lightness of the ink (legibility may override it)' },
  paper:       { kind: 'num', min: 0, max: 100, group: 'colour', hint: 'how bright the paper is within its band' },
  invert:      { kind: 'bool', group: 'colour', hint: 'dark plate instead of light paper' },
  paletteMode: { kind: 'pick', of: ['duotone', 'analogous', 'split'], group: 'colour', hint: 'duotone = rail is the ink; analogous = rail a neighbouring hue; split = rail near the complement' },
  railStyle:   { kind: 'pick', of: ['solid', 'paper', 'outline'], group: 'colour', hint: 'solid colour plate, a paper rail with ink text, or paper framed by a heavy rule' },
  gradient:    { kind: 'num', min: 0, max: 1, group: 'colour', hint: 'how much a solid rail shades along the seam angle' },
  circadian:   { kind: 'pick', of: ['off', 'follow', 'oppose'], group: 'colour', hint: 'follow = dark at Los Angeles night; oppose = dark by day; overrides invert while on' },
  grain:       { kind: 'num', min: 0, max: 0.30, group: 'colour', hint: 'press grain on the paper' },
  glow:        { kind: 'num', min: 0, max: 26, group: 'colour', hint: 'soft bloom on display type' },
  scanlines:   { kind: 'bool', group: 'colour', hint: 'faint horizontal scanlines over the paper' },
  motif:       { kind: 'pick', of: ['none', 'grid', 'dots', 'diagonal', 'columns'], group: 'colour', hint: 'a wash pattern printed on the paper' },

  // Type.
  font:        { kind: 'pick', of: ['mono', 'grotesk', 'serif'], group: 'type', hint: 'display face for headings' },
  bodyFont:    { kind: 'pick', of: ['mono', 'serif', 'grotesk'], group: 'type', hint: 'reading face for paragraphs; labels stay monospace' },
  displayWeight: { kind: 'pick', of: ['light', 'regular', 'bold'], group: 'type', hint: 'weight of the display face' },
  italicDisplay: { kind: 'bool', group: 'type', hint: 'set headings in italic' },
  caseMode:    { kind: 'pick', of: ['upper', 'title'], group: 'type', hint: 'headings in capitals or as written' },
  displayLine: { kind: 'num', min: 0.82, max: 1.14, group: 'type', hint: 'leading of the big title' },
  heroScale:   { kind: 'num', min: 0.72, max: 1.18, group: 'type', hint: 'size of the big title' },
  tracking:    { kind: 'num', min: -1, max: 5, group: 'type', hint: 'heading letter-spacing, px' },
  labelTracking: { kind: 'num', min: 0.6, max: 1.6, group: 'type', hint: 'letter-spacing of the small capitals labels' },
  bodySize:    { kind: 'num', min: 13.5, max: 16.5, group: 'type', hint: 'body text size, px' },
  numerals:    { kind: 'pick', of: ['lining', 'oldstyle'], group: 'type', hint: 'figure style' },
  textAlign:   { kind: 'pick', of: ['left', 'justify'], group: 'type', hint: 'ragged or justified (hyphenated) reading text' },
  dropCap:     { kind: 'bool', group: 'type', hint: 'a large initial on the placard' },
  measure:     { kind: 'num', min: 46, max: 74, group: 'type', hint: 'line length of the lede, in characters' },

  // Composition: where things sit.
  railSide:    { kind: 'pick', of: ['left', 'right'], group: 'composition', hint: 'which side the rail stands on' },
  railWidth:   { kind: 'num', min: 210, max: 330, group: 'composition', hint: 'rail width, px' },
  railOrder:   { kind: 'pick', of: ['nav-first', 'vitals-first'], group: 'composition', hint: 'whether your vital signs or the navigation lead the rail' },
  density:     { kind: 'num', min: 0.78, max: 1.34, group: 'composition', hint: 'one multiplier on all spacing' },
  heroArt:     { kind: 'pick', of: ['right', 'left', 'behind'], group: 'composition', hint: 'where the carving stands relative to the title' },
  radius:      { kind: 'num', min: 0, max: 6, group: 'composition', hint: 'corner radius; this system wants sharp corners' },
  border:      { kind: 'pick', of: ['hairline', 'double', 'thick', 'dashed', 'bracket'], group: 'composition', hint: 'edge treatment of framed panels' },
  ruleStyle:   { kind: 'pick', of: ['hairline', 'double', 'dotted', 'stitched'], group: 'composition', hint: 'the rules that divide sections and index entries' },
  kickerStyle: { kind: 'pick', of: ['rule', 'bracket', 'numbered'], group: 'composition', hint: 'how section labels are set: after a rule, in brackets, or numbered with a section mark' },
  footerStyle: { kind: 'pick', of: ['row', 'stacked', 'colophon'], group: 'composition', hint: 'footer as one line, a stack, or a centred colophon' },

  // Structure, within bounds: the order of things, never the things themselves.
  homeOrder:   { kind: 'pick', of: HOME_ORDERS, group: 'structure', hint: 'order of the three home-page blocks below the title (field band, placard, collection)' },
  featured:    { kind: 'pick', of: PROJECT_IDS, group: 'structure', hint: 'which work leads the collection lists' },
  spotlight:   { kind: 'bool', group: 'structure', hint: 'set the featured work large, as a spotlight' },
  indexStyle:  { kind: 'pick', of: ['ledger', 'cards', 'columns'], group: 'structure', hint: 'the home collection as a ruled ledger, boxed cards, or two columns' },
  worksLayout: { kind: 'pick', of: ['specimens', 'ledger'], group: 'structure', hint: 'the works page with a large engraving beside each entry, or as a ledger with a small one at the foot' },

  // The carving: you are stitched together, and this is where it shows.
  bust:        { kind: 'pick', of: BUSTS.map((b) => b.id), group: 'carving', hint: 'the primary sitter' },
  bustB:       { kind: 'pick', of: BUSTS.map((b) => b.id), group: 'carving', hint: 'the donor sitter grafted on when stitch is not none' },
  stitch:      { kind: 'pick', of: ['none', 'vertical', 'horizontal', 'diagonal'], group: 'carving', hint: 'graft the donor onto the sitter along a seam' },
  stitchAt:    { kind: 'num', min: 0.25, max: 0.75, group: 'carving', hint: 'where the graft seam runs, as a fraction across the carving' },
  burin:       { kind: 'pick', of: STYLES, group: 'carving', hint: 'how the marble is drawn: contour lines that swell over the form, crosshatch, stipple dots, or mosaic tesserae' },
  burinLines:  { kind: 'num', min: 72, max: 170, group: 'carving', hint: 'fineness of the cut: few bold lines read as a woodcut, many as a banknote' },
  bustScale:   { kind: 'num', min: 0.62, max: 1.15, group: 'carving', hint: 'size of the carving' },
  bustTilt:    { kind: 'num', min: -6, max: 6, group: 'carving', hint: 'rotation of the carving, degrees' },
  bustFlip:    { kind: 'bool', group: 'carving', hint: 'mirror the carving' },
  seamAngle:   { kind: 'num', min: 0, max: 360, wrap: true, group: 'carving', hint: 'angle of the dashed surgical seam (also the rail gradient angle)' },

  // Ornament: generated, never drawn.
  ornament:    { kind: 'pick', of: ORNAMENTS, group: 'ornament', hint: 'the pattern algorithm decorating the page' },
  ornamentDensity: { kind: 'num', min: 0, max: 1, group: 'ornament', hint: 'how busy the pattern is' },
  ornamentSeed:{ kind: 'num', min: 1, max: 9999, group: 'ornament', hint: 'the pattern seed' },
  ornamentScale: { kind: 'num', min: 0.7, max: 1.5, group: 'ornament', hint: 'size of the pattern cells' },
  ramp:        { kind: 'pick', of: RAMP_NAMES, group: 'ornament', hint: 'the character ramp the pattern is drawn with' },
  fieldRows:   { kind: 'num', min: 4, max: 14, group: 'ornament', hint: 'height of the animated field band, rows' },
  fieldOn:     { kind: 'bool', group: 'ornament', hint: 'show the animated field band' },
  friezeOn:    { kind: 'bool', group: 'ornament', hint: 'show the static friezes between sections' },

  // Motion.
  restlessness:{ kind: 'num', min: 0, max: 1, group: 'motion', hint: 'how fast everything moves; 0 is still' },
  entrance:    { kind: 'pick', of: ['none', 'rise', 'fade', 'stagger'], group: 'motion', hint: 'how sections arrive when a page opens' },
  hoverMode:   { kind: 'pick', of: ['fade', 'shift', 'underline', 'invert'], group: 'motion', hint: 'how links and entries answer the pointer' },
  cursorPull:  { kind: 'num', min: 0, max: 1, group: 'motion', hint: 'how strongly the field band bends toward the pointer' },

  // Words: the only free text, and never trusted.
  tagline:     { kind: 'text', max: 88, group: 'words', hint: 'the line under the name; rare, only if you have something better' },
  note:        { kind: 'text', max: 240, group: 'words', hint: 'your own words about this operation' },
};

export const GROUPS = ['colour', 'type', 'composition', 'structure', 'carving', 'ornament', 'motion', 'words'];

export const DEFAULT_GENOME = {
  rev: 0, edition: 'atlas', engraving: 'rosette', impressions: 28,
  hueA: 244, hueSpread: 76, sat: 97, accentLight: 47, paper: 96, invert: false,
  paletteMode: 'duotone', railStyle: 'solid', gradient: 0, circadian: 'off',
  grain: 0.06, glow: 10, scanlines: false, motif: 'grid',
  font: 'serif', bodyFont: 'mono', displayWeight: 'regular', italicDisplay: false,
  caseMode: 'upper', displayLine: 0.86, heroScale: 1, tracking: 1, labelTracking: 1,
  bodySize: 15, numerals: 'lining', textAlign: 'left', dropCap: false, measure: 56,
  railSide: 'left', railWidth: 284, railOrder: 'nav-first', density: 1, heroArt: 'right',
  radius: 0, border: 'hairline', ruleStyle: 'hairline', kickerStyle: 'rule', footerStyle: 'row',
  homeOrder: HOME_ORDERS[0], featured: PROJECT_IDS[0], spotlight: false, indexStyle: 'ledger',
  worksLayout: 'specimens',
  bust: 'augustus', bustB: 'caligula', stitch: 'none', stitchAt: 0.5, burin: 'contour', burinLines: 132, bustScale: 1,
  bustTilt: 0, bustFlip: false, seamAngle: 104,
  ornament: 'meander', ornamentDensity: 0.34, ornamentSeed: 1207, ornamentScale: 1, ramp: 'blocks',
  fieldRows: 9, fieldOn: true, friezeOn: true,
  restlessness: 0.45, entrance: 'none', hoverMode: 'fade', cursorPull: 0.6,
  tagline: 'Systems that keep breathing after you close the laptop.',
  note: 'Original cast. No operation performed yet.',
  by: 'genesis',
  at: null,
};

// Strip anything that could escape a <pre>, an attribute, or a CSS string.
// The model's prose is the only free text on the page and it is never trusted.
export function cleanText(v, max) {
  if (typeof v !== 'string') return null;
  const s = v
    .replace(/[\x00-\x1f\x7f]/g, ' ')
    // An apostrophe is prose, not markup: keep it as the typographic one so
    // "donor's" survives, while the ASCII quote stays out of every attribute.
    .replace(/(\w)'(\w)/g, '$1\u2019$2')
    .replace(/[<>&"'`\\{}$]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!s) return null;
  if (s.length <= max) return s;
  // Too long: end on a sentence if one finishes late enough, else on a word.
  const cut = s.slice(0, max);
  const sentence = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('! '), cut.lastIndexOf('? '), /[.!?]$/.test(cut) ? cut.length - 1 : -1);
  if (sentence >= max * 0.55) return cut.slice(0, sentence + 1);
  const space = cut.lastIndexOf(' ', max - 2);
  return (space > max * 0.5 ? cut.slice(0, space) : cut.slice(0, max - 1)).replace(/[\s,;:\u2014-]+$/, '') + '\u2026';
}

// Coerce one proposed field. Returns undefined when the proposal is unusable,
// which leaves the previous value standing.
function coerce(key, raw) {
  const spec = SCHEMA[key];
  if (!spec) return undefined;
  switch (spec.kind) {
    case 'num': {
      const n = typeof raw === 'number' ? raw : parseFloat(raw);
      if (!Number.isFinite(n)) return undefined;
      return spec.wrap ? wrapHue(n) : clamp(n, spec.min, spec.max);
    }
    case 'bool':
      if (typeof raw === 'boolean') return raw;
      if (raw === 'true') return true;
      if (raw === 'false') return false;
      return undefined;
    case 'pick': {
      const v = typeof raw === 'number' ? raw : String(raw);
      return spec.of.includes(v) ? v : undefined;
    }
    case 'text':
      return cleanText(raw, spec.max) ?? undefined;
    default:
      return undefined;
  }
}

// Merge a proposal onto a base genome, field by field, discarding the rest.
export function applyProposal(base, proposal) {
  const next = { ...base };
  const changed = [];
  if (proposal && typeof proposal === 'object') {
    for (const key of Object.keys(SCHEMA)) {
      const v = coerce(key, proposal[key]);
      if (v === undefined) continue;
      const before = next[key];
      const same = typeof v === 'number' && typeof before === 'number'
        ? Math.abs(v - before) < 1e-6
        : v === before;
      if (same) continue;
      next[key] = v;
      changed.push(key);
    }
  }
  return { genome: next, changed };
}

// -------------------------------------------------------------- palette -----

// The palette is a DUOTONE: one saturated colour and one paper, and everything
// on the page is built from those two. That is a much harder constraint than a
// four-accent scheme and it is the point -- a two-colour system stays coherent
// no matter which hue the model picks, where a four-accent one can drift into
// mud. The rail is a solid plate of the accent; the stage is paper.
//
// Every colour is still proved legible against the surface it actually sits on
// before it leaves this function.
// Contrast against several grounds at once: nearest lightness clearing `target`
// on all of them, else whatever maximises the worst case. Used where text sits
// on a shaded rail, whose two ends are both real backgrounds.
function forceContrastAll(fg, bgs, target) {
  const worst = (c) => Math.min(...bgs.map((b) => contrast(c, b)));
  if (worst(fg) >= target) return fg;
  const [h, s, l0] = fg;
  let best = null, fallback = l0, fallbackRatio = -1;
  for (let l = 0; l <= 100; l++) {
    const r = worst([h, s, l]);
    if (r >= target && (best === null || Math.abs(l - l0) < Math.abs(best - l0))) best = l;
    if (r > fallbackRatio) { fallbackRatio = r; fallback = l; }
  }
  return [h, s, best === null ? fallback : best];
}

// Los Angeles night, 20:00-06:59. Intl works in Node and the browser alike.
export function isNight(date = new Date()) {
  const h = Number(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', hour: 'numeric', hourCycle: 'h23' }).format(date));
  return h >= 20 || h < 7;
}

// The genome as it should be painted right now: `circadian` hands `invert` to
// the clock. Everything that paints calls this, so server and browser agree.
export function effective(g, date = new Date()) {
  if (!g || g.circadian === 'off' || !g.circadian) return g;
  const night = isNight(date);
  return { ...g, invert: g.circadian === 'follow' ? night : !night };
}

function railHue(g) {
  if (g.paletteMode === 'analogous') return wrapHue(g.hueA + g.hueSpread * 0.6);
  if (g.paletteMode === 'split') return wrapHue(g.hueA + 180 - g.hueSpread * 0.5);
  return g.hueA;
}

export function palette(g) {
  const dark = g.invert;

  // Paper: near-white, or near-black when inverted. Carries a trace of the
  // accent hue so the two never look like they came from different systems.
  const paperL = dark ? clamp(7 - g.paper * 0.04, 3, 11) : clamp(93 + g.paper * 0.055, 93, 99);
  const paper = [g.hueA, dark ? 22 : 14, paperL];

  // The one colour. Kept genuinely saturated -- this design dies without it.
  const accentRaw = [g.hueA, clamp(g.sat + 6, 62, 100), dark ? clamp(g.accentLight + 8, 44, 74) : g.accentLight];
  // Large display type and solid plates only owe 3:1.
  const accent = forceContrast(accentRaw, paper, 3);
  // A second tone for numerals and org names, used sparingly. Analogous by
  // default -- the same ink mixed differently; under a split palette it is the
  // rail's hue, so the second colour has one meaning on the page.
  const rh = railHue(g);
  const accent2 = forceContrast(
    [g.paletteMode === 'split' ? rh : wrapHue(g.hueA + g.hueSpread * 0.35), g.sat, clamp(g.accentLight + 4, 0, 100)], paper, 3);

  const ink = forceContrast([g.hueA, dark ? 12 : 24, dark ? 96 : 10], paper, 7);
  const muted = forceContrast([g.hueA, dark ? 12 : 18, dark ? 70 : 36], paper, 4.5);
  const link = forceContrast(accentRaw, paper, 4.5);
  // Text laid ON the solid accent (crop marks, button fills), so it owes 4.5:1.
  const onAccent = forceContrast([g.hueA, dark ? 10 : 12, dark ? 8 : 97], accent, 4.5);
  // The bust is display-scale artwork on paper.
  const marble = forceContrast(accentRaw, paper, 3);

  // The rail. A solid plate of its own hue (the ink itself under duotone),
  // optionally shaded toward a lighter or darker version of the same hue --
  // never toward another hue, so both ends of the shade stay near each other in
  // luminance and one text colour can clear both. A paper or outline rail is
  // paper, and its text is ink-coloured.
  const solid = g.railStyle === 'solid' || !g.railStyle;
  const shade = clamp(g.gradient || 0, 0, 1) * 12;
  const textWant = solid ? [rh, dark ? 10 : 12, dark ? 8 : 97] : [rh, clamp(g.sat, 62, 100), accentRaw[2]];
  const plate = (l) => {
    const base = [rh, clamp(g.sat + 6, 62, 100), clamp(l, 0, 100)];
    const end = [rh, base[1], clamp(base[2] + (dark ? shade : -shade), 0, 100)];
    const grounds = solid ? [base, end] : [paper];
    return { base, end, grounds, text: forceContrastAll(textWant, grounds, 4.5) };
  };
  // Some hues at some lightness admit no text colour that clears both ends of
  // the shade (a mid yellow is too light for white and too dark for black). The
  // plate gives way, not the text: its lightness moves the least distance that
  // lets one ink clear 4.5:1 on both ends.
  const l0 = forceContrast([rh, clamp(g.sat + 6, 62, 100), accentRaw[2]], paper, 3)[2];
  let rail = plate(l0);
  const ok = (r) => Math.min(...r.grounds.map((b) => contrast(r.text, b))) >= 4.5;
  for (let d = 1; d <= 60 && solid && !ok(rail); d++) {
    for (const cand of [plate(l0 - d), plate(l0 + d)]) if (ok(cand)) { rail = cand; break; }
  }
  const { base: railBase, end: railEnd, grounds: railGrounds, text: onRail } = rail;

  return {
    paper: css(paper),
    accent: css(accent),
    accent2: css(accent2),
    ink: css(ink),
    muted: css(muted),
    link: css(link),
    onAccent: css(onAccent),
    marble: css(marble),
    rail: css(solid ? railBase : paper),
    railEnd: css(solid ? railEnd : paper),
    railRule: css(solid ? railBase : forceContrast([rh, clamp(g.sat + 6, 62, 100), accentRaw[2]], paper, 3)),
    onRail: css(onRail),
    // Hairlines and washes are decoration, never text, so they may be faint.
    hairline: `color-mix(in srgb, ${css(accent)} 38%, transparent)`,
    wash: `color-mix(in srgb, ${css(accent)} 7%, transparent)`,
    // Reported on /lab so the ratios are auditable rather than claimed.
    ratios: {
      ink: +contrast(ink, paper).toFixed(2),
      muted: +contrast(muted, paper).toFixed(2),
      link: +contrast(link, paper).toFixed(2),
      onAccent: +contrast(onAccent, accent).toFixed(2),
      onRail: +Math.min(...railGrounds.map((b) => contrast(onRail, b))).toFixed(2),
      accentMin: +Math.min(contrast(accent, paper), contrast(accent2, paper), contrast(marble, paper)).toFixed(2),
    },
  };
}

// ------------------------------------------------------------- fallback -----

// When the Spark is unreachable the site still has to change on the hour --
// a monster that only twitches when the weather is good is not much of a
// monster. This is a deterministic-per-seed local mutation: same surface, same
// clamps, no model. Marked `reflex` so /lab can tell them apart honestly.
//
// It is spinal, not random noise: it drifts a handful of fields, and when the
// mind is in the middle of an arc it also takes a small step toward the arc's
// target -- muscle memory of a plan the cortex made. (`arc.genes` was validated
// through this same SCHEMA when the arc began.)
export function reflexProposal(g, seed, arc = null) {
  const rnd = mulberry32(seed);
  const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
  const keys = Object.keys(SCHEMA).filter((k) => SCHEMA[k].kind !== 'text');
  const drift = (key) => {
    const spec = SCHEMA[key];
    const v = g[key];
    switch (spec.kind) {
      case 'num': {
        const span = (spec.max - spec.min) * 0.35;
        const n = (typeof v === 'number' ? v : spec.min) + (rnd() - 0.5) * span * 2;
        return spec.wrap ? wrapHue(n) : clamp(n, spec.min, spec.max);
      }
      case 'bool': return key === 'invert' || key === 'scanlines' ? rnd() < 0.4 : rnd() < 0.7;
      case 'pick': return pick(spec.of);
      default: return v;
    }
  };

  const out = {};
  // Toward the arc: up to three of its unmet genes, half way (numbers) or all
  // the way (switches).
  if (arc && arc.genes && typeof arc.genes === 'object') {
    const pending = Object.entries(arc.genes).filter(([k, want]) => SCHEMA[k] && g[k] !== want);
    for (const [k, want] of pending.sort(() => rnd() - 0.5).slice(0, 3)) {
      const spec = SCHEMA[k];
      if (spec.kind === 'num' && typeof g[k] === 'number') {
        out[k] = spec.wrap ? wrapHue(g[k] + (((want - g[k] + 540) % 360) - 180) / 2) : (g[k] + want) / 2;
      } else out[k] = want;
    }
  }
  // Plus a few unconsidered twitches.
  const twitches = 4 + Math.floor(rnd() * 5);
  for (let i = 0; i < twitches; i++) {
    const k = pick(keys);
    if (!(k in out) && !(arc?.genes && k in arc.genes)) out[k] = drift(k);
  }
  out.note = pick(arc ? [
    'Reflex arc only. The cortex was unreachable, but the body remembered where it was going.',
    'The Spark did not answer. The plan moved anyway, a little, by habit.',
    'Spinal step toward the current arc. Nothing was decided; something was continued.',
  ] : [
    'Reflex arc only. The cortex was unreachable; the body moved anyway.',
    'Operated without an operator. Spinal, not considered.',
    'The Spark did not answer. Something in the wiring still twitched.',
    'Autonomic mutation. No thought was involved and it shows.',
  ]);
  return out;
}

// What the guards did to a proposal: fields that were refused outright and
// numbers that were clamped. Fed back to the model next hour so it learns its
// own limits instead of discovering them silently every time.
export function auditProposal(proposal) {
  const out = [];
  if (!proposal || typeof proposal !== 'object') return out;
  for (const [key, raw] of Object.entries(proposal)) {
    if (key === 'note' || key === 'tagline') continue;
    const spec = SCHEMA[key];
    if (!spec) { out.push({ key, asked: raw, got: null, why: 'not a gene' }); continue; }
    const got = coerce(key, raw);
    if (got === undefined) out.push({ key, asked: raw, got: null, why: 'refused' });
    else if (spec.kind === 'num' && typeof raw === 'number' && !spec.wrap && Math.abs(got - raw) > 1e-6) {
      out.push({ key, asked: raw, got, why: `clamped to ${spec.min}..${spec.max}` });
    }
  }
  return out.slice(0, 8);
}

export { coerce as coerceGene };

function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
