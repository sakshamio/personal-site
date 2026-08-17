// Two scenes for Populace: the amplification curve, and a live cascade.
//
// The cascade runs a few thousand agents in a browser tab. The project's own
// numbers come from 60k personas in the Go engine and are quoted in the caption
// rather than reproduced here -- a toy that happened to print 99.91% would be
// claiming a measurement it never made. What this shows is the mechanism: that
// a ranked channel moves a threshold, and that there is a band in the middle
// where it decides the outcome.

import { readPalette, onRestyle, fitCanvas, loop, rng, reducedMotion, label, controls, clamp } from '/js/viz-common.js';

// ------------------------------------------------------------ amplify -------

function amplify(root, canvas) {
  let p = readPalette();
  onRestyle(() => { p = readPalette(); });

  let cfg = { amplify: 3.4 };
  let shown = 3.4;

  function render() {
    const { ctx, w, h } = fitCanvas(canvas, 260);
    ctx.clearRect(0, 0, w, h);
    const A = shown;
    const x0 = 54, y0 = h - 40, plotW = w - x0 - 30, plotH = h - 78;

    // log10 x from 1e-4 to 1
    const px = (e) => x0 + (Math.log10(e) + 4) / 4 * plotW;
    const py = (v) => y0 - v * plotH;

    ctx.strokeStyle = p.hairline;
    ctx.beginPath(); ctx.moveTo(x0, y0 - plotH); ctx.lineTo(x0, y0); ctx.lineTo(x0 + plotW, y0); ctx.stroke();
    for (const e of [1e-4, 1e-3, 1e-2, 1e-1, 1]) {
      label(ctx, e === 1 ? '100%' : `${(e * 100).toFixed(e < 0.01 ? 2 : 0)}%`, px(e), y0 + 14, p,
        { size: 8, align: 'center' });
    }
    label(ctx, 'share of feed slots', 8, y0 - plotH - 12, p, { size: 8, color: p.accent });
    label(ctx, 'how widely the story is already circulating (e)', x0, h - 8, p, { size: 8 });

    // Fair feed: share == e.
    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = p.muted;
    ctx.beginPath();
    for (let i = 0; i <= 200; i++) {
      const e = 10 ** (-4 + (i / 200) * 4);
      i ? ctx.lineTo(px(e), py(e)) : ctx.moveTo(px(e), py(e));
    }
    ctx.stroke();
    ctx.setLineDash([]);
    label(ctx, 'chronological', px(0.3), py(0.3) - 12, p, { size: 8 });

    // Ranked feed: share == e^(1/(1+A)).
    ctx.strokeStyle = p.accent;
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let i = 0; i <= 200; i++) {
      const e = 10 ** (-4 + (i / 200) * 4);
      const v = e ** (1 / (1 + A));
      i ? ctx.lineTo(px(e), py(v)) : ctx.moveTo(px(e), py(v));
    }
    ctx.stroke();
    ctx.lineWidth = 1;

    // The quoted case: e = 0.1%.
    const e0 = 0.001, v0 = e0 ** (1 / (1 + A));
    ctx.fillStyle = p.accent2;
    ctx.beginPath(); ctx.arc(px(e0), py(v0), 4.5, 0, 7); ctx.fill();
    label(ctx, `0.1% circulating → ${(v0 * 100).toFixed(0)}% of slots`, px(e0) + 12, py(v0) - 10, p,
      { size: 8.5, color: p.accent2 });
    label(ctx, `A = ${A.toFixed(1)} · exponent ${(1 / (1 + A)).toFixed(2)}`, x0 + plotW, y0 - plotH - 12, p,
      { size: 9, align: 'right', color: p.accent });
  }

  const read = controls(root, (values) => { cfg = { ...cfg, ...values }; });
  cfg = { ...cfg, ...read() };
  shown = cfg.amplify;

  if (reducedMotion()) { render(); return; }
  loop(canvas, () => { shown += (cfg.amplify - shown) * 0.2; render(); });
  addEventListener('resize', render, { passive: true });
}

// ------------------------------------------------------------ cascade -------

function cascade(root, canvas) {
  let p = readPalette();
  onRestyle(() => { p = readPalette(); });

  const N = 2600;
  const AMPLIFY = 3.4;
  const K = 8;              // local ties per agent
  let cfg = { seed: 1.2, platforms: true };
  let agents = [], ties = [], thresh = null;
  let adopted, t = 0, running = false;

  function build() {
    const rand = rng(31337);
    // A jittered grid rather than uniform random points: even density, so a
    // cascade reads as something spreading instead of a scatter of luck.
    const side = Math.ceil(Math.sqrt(N));
    agents = [];
    for (let i = 0; i < N; i++) {
      const gx = i % side, gy = Math.floor(i / side);
      agents.push({
        x: (gx + 0.5 + (rand() - 0.5) * 0.9) / side,
        y: (gy + 0.5 + (rand() - 0.5) * 0.9) / side,
      });
    }

    // K nearest neighbours plus one long-range tie. An earlier version drew
    // random pairs and kept the close ones, which produced a mean degree of 1.9
    // -- far too sparse for a 3-neighbour threshold to ever be met, so nothing
    // ever spread and the scene demonstrated nothing.
    ties = agents.map(() => []);
    const add = (i, j) => { if (i !== j && !ties[i].includes(j)) { ties[i].push(j); ties[j].push(i); } };
    for (let i = 0; i < N; i++) {
      const gx = i % side, gy = Math.floor(i / side);
      const cand = [];
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = gx + dx, ny = gy + dy;
        if (nx < 0 || ny < 0 || nx >= side || ny >= side) continue;
        const j = ny * side + nx;
        if (j < N && j !== i) cand.push(j);
      }
      cand.sort((a, b) =>
        Math.hypot(agents[i].x - agents[a].x, agents[i].y - agents[a].y) -
        Math.hypot(agents[i].x - agents[b].x, agents[i].y - agents[b].y));
      for (const j of cand.slice(0, K)) add(i, j);
      add(i, Math.floor(rand() * N));
    }

    // Heterogeneous thresholds. One uniform threshold makes the transition a
    // knife edge that flips between 0% and 100% on a hair, which is neither
    // realistic nor legible while dragging a slider.
    thresh = agents.map(() => { const r = rand(); return r < 0.25 ? 2 : (r < 0.78 ? 3 : 4); });
    reset();
  }

  function reset() {
    // Seeding must NOT depend on the platforms toggle: comparing the two
    // channels is only meaningful from identical initial conditions.
    const rand = rng(1234 + Math.floor(cfg.seed * 1000));
    adopted = new Uint8Array(N);
    const k = Math.max(1, Math.round(N * cfg.seed / 100));
    // Stratified: one seed per stratum, still scattered but without the
    // run-to-run luck of whether seeds happened to land beside each other.
    for (let i = 0; i < k; i++) {
      const lo = Math.floor(i * N / k), hi = Math.floor((i + 1) * N / k);
      adopted[lo + Math.floor(rand() * Math.max(1, hi - lo))] = 1;
    }
    t = 0; running = true;
  }

  function step() {
    if (!running) return;
    t++;
    const reached = adopted.reduce((a, b) => a + b, 0);
    const e = reached / N;
    // Ranked feeds over-sample the tail: share of slots is e^(1/(1+A)).
    const share = cfg.platforms ? e ** (1 / (1 + AMPLIFY)) : 0;
    const next = adopted.slice();
    for (let i = 0; i < N; i++) {
      if (adopted[i]) continue;
      let ev = 0;
      for (const j of ties[i]) if (adopted[j]) ev += 1;
      if (cfg.platforms) {
        // Feed confirmations are correlated -- one ranking function, one pool --
        // so they are discounted to 0.9*sqrt(shown), capped at 4. Without this
        // the tipping point vanishes and everything cascades.
        const shown = share * 4;
        ev += Math.min(4, 0.9 * Math.sqrt(shown));
      }
      if (ev >= thresh[i]) next[i] = 1;
    }
    const before = reached;
    adopted = next;
    const after = adopted.reduce((a, b) => a + b, 0);
    if (after === before || t > 220) running = false;
  }

  function render() {
    const { ctx, w, h } = fitCanvas(canvas, 300);
    ctx.clearRect(0, 0, w, h);
    const pad = 26, pw = w - pad * 2, ph = h - pad * 2 - 20;
    for (let i = 0; i < N; i++) {
      const a = agents[i];
      ctx.fillStyle = adopted[i] ? p.accent : p.hairline;
      ctx.globalAlpha = adopted[i] ? 0.9 : 0.45;
      ctx.fillRect(pad + a.x * pw, pad + 14 + a.y * ph, 2.4, 2.4);
    }
    ctx.globalAlpha = 1;
    const reached = adopted.reduce((a, b) => a + b, 0);
    label(ctx, `${cfg.platforms ? 'platforms on' : 'platforms off'} · tick ${t}${running ? '' : ' · settled'}`,
      pad, 14, p, { size: 9, color: p.accent });
    label(ctx, `${(100 * reached / N).toFixed(2)}% reached`, w - pad, 14, p,
      { size: 9, align: 'right', color: p.accent2 });
  }

  function readouts() {
    const el = root.querySelector('[data-readouts]');
    if (!el) return;
    const reached = adopted.reduce((a, b) => a + b, 0);
    el.innerHTML = `
      <div class="stat"><b>${cfg.seed.toFixed(1)}%</b><span>Seeded</span></div>
      <div class="stat"><b>${(100 * reached / N).toFixed(2)}%</b><span>Reached</span></div>
      <div class="stat"><b>${cfg.platforms ? 'on' : 'off'}</b><span>Ranked feeds</span></div>
      <div class="stat"><b>${running ? 'running' : 'settled'}</b><span>State</span></div>`;
  }

  build();
  const read = controls(root, (values, key) => {
    cfg = { ...cfg, ...values };
    if (key === 'run' || key === 'seed' || key === 'platforms') { reset(); render(); readouts(); }
  });
  cfg = { ...cfg, ...read() };
  reset();

  if (reducedMotion()) {
    while (running) step();
    render(); readouts();
    return;
  }
  // Render every frame; only the simulation is rate-limited. Gating the draw
  // on the accumulator meant the very first frame (dt = 0) painted nothing, so
  // the canvas sat empty until the first tick -- and stayed empty anywhere
  // requestAnimationFrame never runs.
  let acc = 0;
  loop(canvas, (dt) => {
    acc += dt;
    if (acc > 0.05) { acc = 0; step(); readouts(); }
    render();
  });
  addEventListener('resize', render, { passive: true });
}

export const scenes = { amplify, cascade };
