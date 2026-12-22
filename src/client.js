// The living half of the site.
//
// Everything here is progressive: the server renders a complete, readable page
// and this script only makes it move. If it fails to load, or the browser has
// no module support, nothing below is missed except the motion.
//
// The important structural choice is that the client imports the SAME modules
// the server renders with. The clamps, the enum whitelist and the WCAG contrast
// floor have exactly one implementation, so the playground cannot drift from
// what the server would have allowed.

import { stylesheet, bustBlock } from '/js/render.js';
import { SCHEMA, applyProposal, palette, effective, isNight } from '/js/genome.js';
import { LUMENS, ALPHABET } from '/js/lumens.js';
import { carving, carvingLumens } from '/js/carving.js';
import { ornament } from '/js/ascii-gen.js';

const $ = (sel) => document.querySelector(sel);
const styleEl = $('#genome-css');
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

let live = null;      // the genome the server is actually serving
let shown = null;     // what is on screen (differs while previewing)

// ---------------------------------------------------------------- paint ----

function paint(g) {
  shown = g;
  if (styleEl) styleEl.textContent = stylesheet(g);
  paintBust(g);
  renumber(g);
  const tagline = $('#gallery-tagline');
  if (tagline) tagline.textContent = g.tagline;
  paintContrast(g);
  const json = $('#genome-json');
  if (json) {
    json.textContent = JSON.stringify(
      Object.fromEntries(Object.keys(SCHEMA).map((k) => [k, g[k]])), null, 2);
  }
  // The generated band reads its parameters from data attributes, so a
  // mutation has to update them before the next frame is drawn.
  const band = $('#fieldband');
  if (band) {
    band.dataset.kind = g.ornament;
    band.dataset.rows = String(Math.round(g.fieldRows));
    band.dataset.ramp = g.ramp;
    band.dataset.density = String(g.ornamentDensity);
    band.dataset.seed = String(Math.round(g.ornamentSeed));
    band.dataset.speed = String(g.restlessness);
    band.dataset.pull = String(g.cursorPull ?? 1);
    band.hidden = !g.fieldOn;
    measureField();
    drawField();
  }

  // Canvas scenes cannot inherit CSS custom properties, so they are told to
  // re-read the palette whenever the page restyles itself.
  dispatchEvent(new CustomEvent('genome:applied', { detail: g }));
}

// ----------------------------------------------------------------- field ---

// The generated band: animated, and the pattern reshapes around the pointer.
// The server painted frame zero, so this only ever improves on what is there.
let fieldState = null;

function armField() {
  const band = $('#fieldband');
  const pre = $('#field');
  if (!band || !pre) return;

  // Measure one character rather than guessing: the monospace stack differs by
  // platform, and a wrong column count either wraps or leaves a ragged edge.
  fieldState = { band, pre, charW: 6.6, cols: 20, focus: { x: 0.5, y: 0.5 }, phase: 0, read: null };
  measureField();
  Object.assign(fieldState, {
    read() {
      const d = band.dataset;
      return {
        kind: d.kind, rows: Number(d.rows) || 8, ramp: d.ramp,
        density: Number(d.density) || 0.5, seed: Number(d.seed) || 1,
        speed: Number(d.speed) || 0.4,
        pull: d.pull === undefined ? 1 : Number(d.pull),
      };
    },
  });
  armFieldEvents(band);
}

// Columns follow the band's width and the <pre>'s character width, which a
// mutation of ornamentScale changes, so paint() re-measures as well as resize.
function measureField() {
  if (!fieldState) return;
  const { band, pre } = fieldState;
  const probe = document.createElement('pre');
  // The probe must carry the <pre>'s own font: the band around it is set in the
  // body size, so measuring there overcounted the width by about a third and
  // the field stopped two-thirds of the way across its frame.
  const cs = getComputedStyle(pre);
  probe.style.cssText = 'position:absolute;visibility:hidden;margin:0;white-space:pre';
  probe.style.font = cs.font;
  probe.style.letterSpacing = cs.letterSpacing;
  probe.textContent = 'M'.repeat(100);
  pre.parentElement.append(probe);
  fieldState.charW = probe.getBoundingClientRect().width / 100 || 6.6;
  probe.remove();
  fieldState.cols = Math.max(20, Math.ceil(band.clientWidth / fieldState.charW) + 1);
}

function armFieldEvents(band) {
  band.addEventListener('pointermove', (e) => {
    const r = band.getBoundingClientRect();
    fieldState.focus = {
      x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)),
      y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)),
    };
    if (reduced) drawField();          // still interactive without animation
  }, { passive: true });

  addEventListener('resize', measureField, { passive: true });

  if (reduced) { drawField(); return; }

  let last = performance.now(), acc = 0;
  const tick = (now) => {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    const { speed } = fieldState.read();
    fieldState.phase += dt * (0.15 + speed * 1.6);
    acc += dt;
    // ~24fps is plenty for character animation and leaves the main thread alone.
    if (acc > 0.042) { acc = 0; drawField(); }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

function drawField() {
  if (!fieldState) return;
  const { pre, cols, phase } = fieldState;
  const o = fieldState.read();
  // cursorPull is how far the pattern is allowed to follow the pointer: at 0
  // it ignores the visitor entirely, at 1 it bends all the way to them.
  const k = Math.min(1, Math.max(0, Number.isFinite(o.pull) ? o.pull : 1));
  const focus = {
    x: 0.5 + (fieldState.focus.x - 0.5) * k,
    y: 0.5 + (fieldState.focus.y - 0.5) * k,
  };
  pre.textContent = ornament(o.kind, cols, o.rows, {
    density: o.density, seed: o.seed, ramp: o.ramp, phase, focus,
  }).join('\n');
}

// ---------------------------------------------------------------- scenes ---

// Explainer diagrams are loaded only on the page that shows them, and only
// after the rest of the page is interactive.
async function armScenes() {
  const els = [...document.querySelectorAll('[data-scene]')];
  if (!els.length) return;
  const byProject = new Map();
  for (const el of els) {
    const id = el.dataset.project;
    if (!byProject.has(id)) byProject.set(id, []);
    byProject.get(id).push(el);
  }
  // A scene that fails must say so. Swallowing the error leaves a blank canvas
  // that looks like a design choice, and hides the fault from whoever is
  // looking at the page -- including me.
  const fail = (el, err) => {
    console.warn('[client] scene failed', err);
    const wrap = el.querySelector('.stagewrap');
    if (wrap) wrap.innerHTML =
      `<p class="note" style="margin:18px">This diagram could not start: ${escape_(err?.message || err)}. ` +
      `Everything it shows is described above.</p>`;
  };

  for (const [projectId, sceneEls] of byProject) {
    let mod;
    try {
      mod = await import(`/js/viz-${projectId}.js`);
    } catch (err) {
      for (const el of sceneEls) fail(el, err);
      continue;
    }
    for (const el of sceneEls) {
      try {
        const canvas = el.querySelector('canvas');
        const fn = mod.scenes?.[el.dataset.scene];
        if (!fn) throw new Error(`no scene "${el.dataset.scene}"`);
        if (canvas) fn(el, canvas);
      } catch (err) {
        fail(el, err);
      }
    }
  }
}

// Project lists are numbered by position on screen. The featured project is lifted to the top with CSS order,
// which the browser applies without touching the DOM, so after a mutation the numbers are rewritten in the
// order the reader sees: the featured one first, the rest in source order.
function renumber(g) {
  for (const box of document.querySelectorAll('[data-renumber]')) {
    const items = [...box.children].filter((el) => el.dataset.id);
    items.sort((a, b) => (b.dataset.id === g.featured) - (a.dataset.id === g.featured));
    items.forEach((el, i) => {
      const n = el.querySelector('.num, .jn');
      if (n) n.textContent = String(i + 1).padStart(2, '0');
    });
  }
}

function paintBust(g) {
  const host = $('.plate.heroart');
  if (!host) return;
  const c = carving(g);
  if ($('#bust')?.dataset.bust !== c.key) {
    // A different carving: replace the whole plate, then re-arm relighting.
    host.outerHTML = bustBlock(g);
    field = null;
  }
  const box = $('.bustbox');
  if (box) {
    const rows = c.art.replace(/^\n/, '').split('\n').length;
    box.style.height = `${(rows * 1.34).toFixed(2)}em`;
  }
}

function paintContrast(g) {
  const list = $('#contrast');
  if (!list) return;
  const r = palette(effective(g)).ratios;
  const rows = [
    ['Body text', r.ink, 7, 'AAA needs 7:1'],
    ['Secondary', r.muted, 4.5, 'AA needs 4.5:1'],
    ['Links', r.link, 4.5, 'AA needs 4.5:1'],
    ['Rail text', r.onRail ?? r.onAccent, 4.5, 'on the rail, both ends of its shade, needs 4.5:1'],
    ['Weakest accent', r.accentMin, 3, 'display and non-text, needs 3:1'],
  ];
  list.innerHTML = rows.map(([label, got, need, note]) =>
    `<li><b>${label}</b><span>${got}:1 &mdash; ${note}${got < need ? ' &mdash; FLOOR BREACHED' : ''}</span></li>`
  ).join('');
}

// ------------------------------------------------------------ relighting ---

// The carvings ship as a luminance field as well as glyphs. Taking the gradient
// of that field gives a usable surface normal, so the marble can be re-lit from
// an arbitrary direction in the browser: the light follows the pointer and the
// relief turns with it.
const RAMP = ' ░▒▓█';
let field = null;

function buildField() {
  // A chimera is relit as one surface: the two luminance fields are stitched
  // exactly as the glyphs were, sutures included.
  const raw = shown ? carvingLumens(LUMENS, shown) : null;
  if (!raw) return null;
  const rows = raw.replace(/^\n/, '').split('\n');
  const h = rows.length;
  const w = Math.max(...rows.map((r) => r.length));
  const lum = new Float32Array(w * h);
  const inside = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const ch = rows[y][x];
      const i = ALPHABET.indexOf(ch ?? '.');
      if (ch === undefined || ch === '.' || i < 0) continue;
      inside[y * w + x] = 1;
      lum[y * w + x] = i / (ALPHABET.length - 1);
    }
  }
  return { w, h, lum, inside };
}

function relight(lx, ly) {
  const pre = $('#bust');
  if (!pre) return;
  if (!field) field = buildField();
  if (!field) return;
  const { w, h, lum, inside } = field;

  // Light direction in the plane, plus a fixed elevation. Normalised so the
  // strength of the effect does not depend on how far the pointer travelled.
  const len = Math.hypot(lx, ly) || 1;
  const Lx = lx / len, Ly = ly / len, Lz = 0.72;

  let out = '';
  for (let y = 0; y < h; y++) {
    let row = '';
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (!inside[i]) { row += ' '; continue; }
      const l = lum[i];
      // Central differences, clamped at the silhouette so the rim does not
      // read as a crater.
      const gx = ((inside[i + 1] ? lum[i + 1] : l) - (inside[i - 1] ? lum[i - 1] : l)) * 0.5;
      const gy = ((inside[i + w] ? lum[i + w] : l) - (inside[i - w] ? lum[i - w] : l)) * 0.5;
      // Relief strength: the field is shallow, so the normal is exaggerated.
      const nx = -gx * 5.2, ny = -gy * 5.2, nz = 1;
      const nlen = Math.hypot(nx, ny, nz) || 1;
      const lambert = Math.max(0, (nx * Lx + ny * Ly + nz * Lz) / nlen);
      const v = Math.min(1, Math.max(0, l * 0.58 + lambert * 0.62));
      row += RAMP[1 + Math.round((1 - v) * (RAMP.length - 2))];
    }
    out += (y ? '\n' : '') + row.replace(/\s+$/, '');
  }
  pre.textContent = out;
}

function armRelighting() {
  if (reduced) return;
  const plate = () => $('.plate.heroart');
  let queued = false, px = 0, py = 0;
  addEventListener('pointermove', (e) => {
    const host = plate();
    if (!host) return;
    const r = host.getBoundingClientRect();
    if (!r.width) return;
    // Offset of the pointer from the centre of the carving, in half-widths, so
    // the light swings fully across as the pointer crosses the artwork.
    px = (e.clientX - (r.left + r.width / 2)) / (r.width / 2);
    py = (e.clientY - (r.top + r.height / 2)) / (r.height / 2);
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; relight(px, py); });
  }, { passive: true });
}

// ---------------------------------------------------------------- vitals ---

const ago = (iso) => {
  if (!iso) return 'never';
  const m = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (m < 1) return 'just now';
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  return h < 48 ? `${h}h ago` : `${Math.floor(h / 24)}d ago`;
};

let serverState = null;

function paintVitals() {
  if (!serverState) return;
  const { genome: g, alive, nextAt } = serverState;
  const set = (k, v) => { document.querySelectorAll(`[data-vital="${k}"]`).forEach(el => { if (el.textContent !== String(v)) el.textContent = v; }); };
  set('rev', g.rev);
  set('spark', alive ? 'Reachable' : 'Down');
  set('last', ago(g.at));
  const secs = Math.max(0, Math.round((nextAt - Date.now()) / 1000));
  // Under a minute the countdown becomes the point, so show seconds.
  set('next', secs > 90 ? `${Math.round(secs / 60)}m` : `${secs}s`);
  set('surgeon', g.by);
  const dot = document.querySelector('[data-vital="pulse"]');
  if (dot) dot.classList.toggle('off', !alive);
}
setInterval(paintVitals, 1000);

function paintLog(history) {
  const body = $('#log-body');
  if (!body || !history?.length) return;
  body.innerHTML = history.map((h) => `<tr>
    <td class="rev">${h.rev}</td>
    <td>${ago(h.at)}</td>
    <td><span class="pill${h.by === 'reflex' ? ' reflex' : ''}">${escape_(h.by)}</span></td>
    <td>${h.changed.map((c) => `<span class="pill">${escape_(c)}</span>`).join('') || '<span class="muted">&mdash;</span>'}</td>
    <td class="notecol">${escape_(h.note)}</td>
  </tr>`).join('');
}

// The server already strips anything dangerous from model text, but this
// script writes into innerHTML, so it escapes again rather than trusting that.
const escape_ = (s) => String(s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

// ---------------------------------------------------------------- stream ---

// The URL selects a local type study. All other genes follow the live stream.
function paintEdition() {
  const picker = $('.edition-picker');
  if (!picker) return paint(live);
  const param = new URL(location.href).searchParams.get('edition');
  const choice = SCHEMA.edition.of.includes(param) ? param : '';
  picker.dataset.edition = choice;
  for (const link of picker.querySelectorAll('a')) {
    const key = new URL(link.href).searchParams.get('edition') || '';
    if (choice === key) link.setAttribute('aria-current', 'true');
    else link.removeAttribute('aria-current');
  }
  paint(choice ? applyProposal(live, { edition: choice }).genome : live);
  $('#study-status').textContent = (choice ? 'Preview' : 'Live') + ' · ' + shown.edition;
}

function armEditions() {
  const picker = $('.edition-picker');
  if (!picker) return;
  picker.addEventListener('click', e => {
    const link = e.target.closest('a');
    if (!live || !link || e.button || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
    e.preventDefault();
    if (link.href !== location.href) history.pushState(null, '', link.href);
    paintEdition();
    if (innerWidth <= 700) $('.hero').scrollIntoView({ behavior: reduced ? 'instant' : 'smooth' });
  });
  addEventListener('popstate', () => { if (live) paintEdition(); });
}

function connect() {
  const es = new EventSource('/api/stream');

  es.addEventListener('genome', (e) => {
    const s = JSON.parse(e.data);
    serverState = s;
    live = s.genome;
    if (!previewing) {
      syncControls?.();
      paintEdition();
    }
    paintVitals();
    paintLog(s.history);
    if (s.genome.note) {
      const note = $('#op-note');
      if (note) {
        note.firstChild && (note.firstChild.textContent = s.genome.note + ' ');
        const by = $('#op-by');
        if (by) { by.textContent = s.genome.by; by.classList.toggle('reflex', s.genome.by === 'reflex'); }
      }
    }
    endThinking();
  });

  es.addEventListener('operation:start', () => startThinking());
  es.addEventListener('operation:delta', (e) => {
    const d = JSON.parse(e.data);
    appendThought(d.kind, d.text);
  });

  // EventSource reconnects on its own; nothing to do but stop pretending the
  // Spark is reachable while the page is disconnected.
  es.onerror = () => { if (serverState) serverState.alive = false; paintVitals(); };
}

// -------------------------------------------------------------- thinking ---

const think = () => $('#think');
let thinking = false;

function startThinking() {
  const el = think();
  if (!el) return;
  thinking = true;
  el.textContent = '';
  el.classList.add('open');
  setSummon(false, 'The Spark is thinking…');
}

function appendThought(kind, text) {
  const el = think();
  if (!el || !thinking) return;
  if (kind === 'content') {
    let answer = el.querySelector('.answer');
    if (!answer) { answer = document.createElement('span'); answer.className = 'answer'; el.append(answer); }
    answer.textContent += text;
  } else {
    el.append(document.createTextNode(text));
  }
  el.scrollTop = el.scrollHeight;
}

function endThinking() {
  if (!thinking) return;
  thinking = false;
  setSummon(true, 'Ask the Spark to operate on this page now');
  setTimeout(() => think()?.classList.remove('open'), 4000);
}

function setSummon(enabled, msg) {
  const btn = $('#summon');
  const m = $('#summon-msg');
  if (btn) btn.disabled = !enabled;
  if (m && msg) m.textContent = msg;
}

function armSummon() {
  const box = $('#summon-box');
  const btn = $('#summon');
  if (!box || !btn) return;
  box.hidden = false;                       // only exists for scripted browsers
  btn.addEventListener('click', async (e) => {
    e.preventDefault();
    setSummon(false, 'Asking…');
    try {
      const res = await fetch('/api/summon', { method: 'POST' });
      const body = await res.json().catch(() => ({}));
      if (res.status === 202) return;       // the stream takes it from here
      const wait = body.retryInSec ? ` (${body.retryInSec}s)` : '';
      setSummon(true, (body.why || 'Refused.') + wait);
    } catch {
      setSummon(true, 'Could not reach the server.');
    }
  });
}

// ------------------------------------------------------------ playground ---

let previewing = false;
let syncControls;

function armPlayground() {
  const mount = $('#knobs');
  const section = $('#playground');
  if (!mount || !section || !live) return;
  section.hidden = false;

  const draft = { ...live };
  const controls = [];

  for (const [key, spec] of Object.entries(SCHEMA)) {
    if (spec.kind === 'text') continue;     // prose is the model's to write
    const wrap = document.createElement('div');
    wrap.className = 'knob';
    const label = document.createElement('label');
    const value = document.createElement('b');
    label.textContent = key;
    label.append(value);
    let input;

    if (spec.kind === 'num') {
      input = document.createElement('input');
      input.type = 'range';
      input.min = spec.min; input.max = spec.max;
      input.step = (spec.max - spec.min) > 12 ? 1 : 0.01;
      input.value = draft[key];
    } else if (spec.kind === 'bool') {
      input = document.createElement('input');
      input.type = 'checkbox';
      input.checked = Boolean(draft[key]);
    } else {
      input = document.createElement('select');
      for (const opt of spec.of) {
        const o = document.createElement('option');
        o.value = String(opt); o.textContent = String(opt);
        input.append(o);
      }
      input.value = String(draft[key]);
    }

    const read = () => spec.kind === 'bool' ? input.checked
      : spec.kind === 'num' ? Number(input.value)
      : (spec.of.some((o) => typeof o === 'number') ? Number(input.value) : input.value);

    const sync = () => {
      // Route every change through the real validator rather than assigning it.
      // A control can therefore never put the page into a state the server
      // would have rejected -- and the contrast floor still re-clamps colours.
      const { genome } = applyProposal(draft, { [key]: read() });
      Object.assign(draft, genome);
      value.textContent = spec.kind === 'num' ? Number(draft[key]).toFixed(2) : String(draft[key]);
      previewing = true;
      $('#preview-flag').hidden = false;
      paint(draft);
    };
    input.id = 'gene-' + key;
    label.htmlFor = input.id;
    input.addEventListener('input', sync);
    value.textContent = spec.kind === 'num' ? Number(draft[key]).toFixed(2) : String(draft[key]);

    wrap.append(label, input);
    const primary = ['edition', 'engraving', 'impressions', 'hueA', 'bust'].includes(key);
    (primary ? $('#press-tools') : mount).append(wrap);
    controls.push({ key, spec, input, value });
  }

  $('#show-knobs').addEventListener('click', e => {
    mount.hidden = !mount.hidden;
    e.currentTarget.setAttribute('aria-expanded', String(!mount.hidden));
  });
  syncControls = () => {
    Object.assign(draft, live);
    for (const { key, spec, input, value } of controls) {
      if (spec.kind === 'bool') input.checked = Boolean(live[key]);
      else input.value = String(live[key]);
      value.textContent = spec.kind === 'num' ? Number(live[key]).toFixed(2) : String(live[key]);
    }
  };
  $('#restore')?.addEventListener('click', e => {
    e.preventDefault();
    previewing = false;
    $('#preview-flag').hidden = true;
    syncControls();
    paint(live);
  });
}

// -------------------------------------------------------------- keyboard ---

// Number keys follow the masthead navigation order.
function armKeys() {
  const links = [...document.querySelectorAll('.mast .nav a')];
  addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const t = e.target;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.isContentEditable)) return;
    const n = Number(e.key);
    if (n >= 1 && n <= links.length) { links[n - 1].click(); return; }
    if (e.key === 'g') $('#summon')?.click();
  });
}

// ------------------------------------------------------------------ boot ---

try {
  const seed = $('#genome-json');
  // Recover the current genome without another request: /lab prints it, and
  // every other page can wait the few milliseconds for the stream's first frame.
  if (seed) { live = JSON.parse(seed.textContent); armPlayground(); }
  armRelighting();
  armField();
  armSummon();
  armKeys();
  armEditions();
  armScenes();
  connect();
  // A circadian body changes at dusk and dawn in Los Angeles without an
  // operation, so the page checks once a minute and repaints when it turns.
  let night = isNight(new Date());
  setInterval(() => {
    const now = isNight(new Date());
    if (now !== night && shown && shown.circadian && shown.circadian !== 'off') paint(shown);
    night = now;
  }, 60_000);
  document.documentElement.dataset.live = 'on';
} catch (err) {
  console.warn('[client] interactive layer failed; the page is still fine', err);
}
