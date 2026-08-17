// Two scenes for the encoder project.
//
// Neither one reports a result. Stage-1 pretraining is still running and the
// project makes no quality claims, so showing a retrieval curve here would be
// inventing evidence. What can be shown honestly is the SHAPE of the training
// objective, and the budget the run is actually committed to -- every number in
// the second scene comes from the project README.

import { readPalette, onRestyle, fitCanvas, loop, rng, reducedMotion, label, controls, clamp } from '/js/viz-common.js';

const DIMS = 768;

// ----------------------------------------------------------- matryoshka -----

function matryoshka(root, canvas) {
  let p = readPalette();
  onRestyle(() => { p = readPalette(); });

  const rand = rng(9091);
  // Two idealised spectra. An ordinary embedding has no reason to order its
  // axes, so importance is scattered; a Matryoshka objective trains every
  // nested prefix, which forces importance to decay along the axis.
  const flat = Array.from({ length: DIMS }, () => 0.25 + rand() * 0.75);
  const nested = Array.from({ length: DIMS }, (_, i) => {
    const decay = Math.exp(-i / 190);
    return 0.06 + decay * (0.55 + rand() * 0.45);
  });
  const sum = (a, n) => a.slice(0, n).reduce((x, y) => x + y, 0);
  const flatAll = sum(flat, DIMS), nestedAll = sum(nested, DIMS);

  let cfg = { dims: DIMS };
  let shown = DIMS;

  function render() {
    const { ctx, w, h } = fitCanvas(canvas, 250);
    ctx.clearRect(0, 0, w, h);
    const keep = Math.round(shown);

    const panelW = (w - 66) / 2;
    const draw = (arr, x, title, retained) => {
      label(ctx, title, x, 18, p, { size: 9, color: p.accent });
      const top = 40, bh = h - top - 54;
      const bw = panelW / DIMS;
      for (let i = 0; i < DIMS; i++) {
        const kept = i < keep;
        const v = arr[i];
        ctx.fillStyle = kept ? p.accent : p.hairline;
        ctx.globalAlpha = kept ? 0.85 : 0.5;
        const bhh = v * bh;
        ctx.fillRect(x + i * bw, top + bh - bhh, Math.max(0.6, bw), bhh);
      }
      ctx.globalAlpha = 1;
      // The cut line
      const cx = x + keep * bw;
      ctx.strokeStyle = p.accent2;
      ctx.setLineDash([3, 3]);
      ctx.beginPath(); ctx.moveTo(cx, top - 6); ctx.lineTo(cx, top + bh + 6); ctx.stroke();
      ctx.setLineDash([]);
      label(ctx, `${Math.round(retained * 100)}% of the signal kept`, x, h - 22, p,
        { size: 9, color: retained > 0.75 ? p.accent : p.accent2 });
    };

    draw(flat, 22, 'ordinary embedding', sum(flat, keep) / flatAll);
    draw(nested, 44 + panelW, 'matryoshka objective', sum(nested, keep) / nestedAll);

    label(ctx, `${keep} of ${DIMS} dimensions`, w / 2, h - 6, p, { size: 8.5, align: 'center' });
  }

  const read = controls(root, (values) => { cfg = { ...cfg, ...values }; });
  cfg = { ...cfg, ...read() };
  shown = cfg.dims;

  if (reducedMotion()) { shown = cfg.dims; render(); return; }
  loop(canvas, () => {
    shown += (cfg.dims - shown) * 0.18;      // ease toward the slider
    render();
  });
  addEventListener('resize', render, { passive: true });
}

// --------------------------------------------------------------- budget -----

function budget(root, canvas) {
  let p = readPalette();
  onRestyle(() => { p = readPalette(); });

  // All from the project README.
  const STEPS = 271000, TOKENS = 71e9, CORPUS = 25.79e9, PARAMS = 149.7e6, TPS = 28400;
  let cfg = { step: STEPS };
  let shown = STEPS;

  function render() {
    const { ctx, w, h } = fitCanvas(canvas, 220);
    ctx.clearRect(0, 0, w, h);
    const frac = clamp(shown / STEPS, 0, 1);
    const tokens = TOKENS * frac;

    const x0 = 22, barW = w - 44;

    // Schedule
    label(ctx, 'training schedule', x0, 18, p, { size: 9, color: p.accent });
    ctx.fillStyle = p.hairline;
    ctx.fillRect(x0, 34, barW, 14);
    ctx.fillStyle = p.accent;
    ctx.fillRect(x0, 34, barW * frac, 14);
    label(ctx, `step ${Math.round(shown).toLocaleString()} of ${STEPS.toLocaleString()}`, x0, 62, p, { size: 8.5 });

    // Epochs over the corpus: the bar repeats every time it laps 25.79B tokens.
    const epochs = tokens / CORPUS;
    label(ctx, 'passes over the corpus', x0, 92, p, { size: 9, color: p.accent });
    const lanes = 3;
    for (let i = 0; i < lanes; i++) {
      const y = 106 + i * 12;
      const full = clamp(epochs - i, 0, 1);
      ctx.fillStyle = p.hairline;
      ctx.fillRect(x0, y, barW, 7);
      ctx.fillStyle = p.accent;
      ctx.fillRect(x0, y, barW * full, 7);
    }
    label(ctx, `${epochs.toFixed(2)} epochs · 2.76 planned`, x0, 154, p, { size: 8.5 });

    // Corpus composition, fixed.
    const cy = 178;
    label(ctx, 'corpus mix', x0, cy - 12, p, { size: 9, color: p.accent });
    ctx.fillStyle = p.accent;
    ctx.fillRect(x0, cy, barW * 0.8, 9);
    ctx.fillStyle = p.accent2;
    ctx.globalAlpha = 0.55;
    ctx.fillRect(x0 + barW * 0.8, cy, barW * 0.2, 9);
    ctx.globalAlpha = 1;
    label(ctx, '80% legal + financial', x0, cy + 22, p, { size: 8 });
    label(ctx, '20% fineweb-edu', x0 + barW, cy + 22, p, { size: 8, align: 'right' });
  }

  function readouts() {
    const el = root.querySelector('[data-readouts]');
    if (!el) return;
    const frac = clamp(shown / STEPS, 0, 1);
    const tokens = TOKENS * frac;
    const hours = tokens / TPS / 3600;
    el.innerHTML = `
      <div class="stat"><b>${(tokens / 1e9).toFixed(1)}B</b><span>Tokens seen</span></div>
      <div class="stat"><b>${(tokens / PARAMS).toFixed(0)}</b><span>Tokens per parameter</span></div>
      <div class="stat"><b>${(tokens / CORPUS).toFixed(2)}</b><span>Epochs</span></div>
      <div class="stat"><b>${hours < 48 ? `${hours.toFixed(0)}h` : `${(hours / 24).toFixed(1)}d`}</b><span>At 28,400 tok/s</span></div>`;
  }

  const read = controls(root, (values) => { cfg = { ...cfg, ...values }; });
  cfg = { ...cfg, ...read() };
  shown = cfg.step;

  if (reducedMotion()) { render(); readouts(); return; }
  let acc = 0;
  loop(canvas, (dt) => {
    shown += (cfg.step - shown) * 0.15;
    render();
    acc += dt;
    if (acc > 0.15) { acc = 0; readouts(); }
  });
  addEventListener('resize', render, { passive: true });
}

export const scenes = { matryoshka, budget };
