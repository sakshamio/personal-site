// Shared harness for the project visualisations.
//
// Three things every scene needs and none of them should reimplement:
//
// 1. Colours that follow the genome. The page restyles itself every hour, so a
//    canvas that hard-codes ink would drift out of the palette within the day.
//    `readPalette` pulls the live custom properties; `onRestyle` re-reads them
//    when the client announces a mutation.
// 2. A correctly scaled canvas. Device pixel ratio handled once.
// 3. An honest still frame. Under prefers-reduced-motion a scene must render
//    its final state rather than animate to it -- never just freeze at frame 0.

export const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

export function readPalette(el = document.body) {
  const cs = getComputedStyle(el);
  const v = (n, fallback) => (cs.getPropertyValue(n) || '').trim() || fallback;
  return {
    accent: v('--accent', '#2b2bff'),
    accent2: v('--accent2', '#2b2bff'),
    ink: v('--ink', '#111'),
    muted: v('--muted', '#666'),
    paper: v('--paper', '#fff'),
    hairline: v('--hairline', 'rgba(0,0,0,.25)'),
    display: v('--display', 'Georgia, serif'),
  };
}

// The client dispatches this after applying a new genome.
export function onRestyle(fn) {
  addEventListener('genome:applied', fn);
}

export function fitCanvas(canvas, height) {
  const dpr = Math.min(3, devicePixelRatio || 1);
  const w = canvas.clientWidth || canvas.parentElement.clientWidth || 640;
  const h = height ?? Math.round(w * 0.52);
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  canvas.style.height = `${h}px`;
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, w, h };
}

// A loop that stops when the scene scrolls out of view, so four canvases on
// four pages never compete for the main thread when nobody is looking.
export function loop(canvas, frame) {
  let raf = 0;
  let running = false;
  let last = performance.now();

  const tick = (now) => {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    frame(dt);
    if (running) raf = requestAnimationFrame(tick);
  };
  const start = () => {
    if (running) return;
    running = true;
    last = performance.now();
    raf = requestAnimationFrame(tick);
  };
  const stop = () => { running = false; cancelAnimationFrame(raf); };

  // Draw one frame immediately. Waiting for the observer leaves the canvas
  // blank until it scrolls into view -- and blank forever anywhere rAF does not
  // run, such as a headless screenshot or a printed page.
  frame(0);

  new IntersectionObserver((entries) => {
    for (const e of entries) e.isIntersecting ? start() : stop();
  }, { threshold: 0.05 }).observe(canvas);

  return { start, stop, step: () => frame(1 / 60) };
}

// Deterministic noise so a scene looks the same on every visit and can be
// reasoned about when it misbehaves.
export function rng(seed = 1) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
export const lerp = (a, b, t) => a + (b - a) * t;

// Small uniform label used across scenes.
export function label(ctx, text, x, y, p, { size = 9, align = 'left', color } = {}) {
  ctx.save();
  ctx.font = `${size}px ui-monospace, SFMono-Regular, Menlo, monospace`;
  ctx.fillStyle = color || p.muted;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.letterSpacing = '1.4px';
  ctx.fillText(text.toUpperCase(), x, y);
  ctx.restore();
}

// Wire a set of <input> controls to a callback, returning current values.
export function controls(root, onChange) {
  const all = [...root.querySelectorAll('[data-control]')];
  // Buttons are commands, not state: they fire `click`, carry no value, and
  // must not appear in the values object or they would overwrite a real key.
  const buttons = all.filter((i) => i.tagName === 'BUTTON');
  const inputs = all.filter((i) => i.tagName !== 'BUTTON');

  const valueOf = (i) => i.type === 'checkbox' ? i.checked
    : (i.type === 'range' ? Number(i.value) : i.value);
  const read = () => Object.fromEntries(inputs.map((i) => [i.dataset.control, valueOf(i)]));

  const paintReadout = (i) => {
    const out = i.closest('.control')?.querySelector('[data-readout]');
    if (out) out.textContent = i.type === 'checkbox' ? (i.checked ? 'on' : 'off') : i.value;
  };

  for (const i of inputs) {
    i.addEventListener('input', () => { paintReadout(i); onChange(read(), i.dataset.control); });
    paintReadout(i);
  }
  for (const b of buttons) {
    b.addEventListener('click', (e) => { e.preventDefault(); onChange(read(), b.dataset.control); });
  }
  return read;
}
