// Four scenes over one coupled cluster simulator (src/sim-hpc.js).
//
// Each scene runs the same seven engines and isolates one coupling, because a
// coupling is the thing that is hard to believe from prose: that a scheduler
// which ignores racks makes collectives slower, that losing the cooling makes
// the machine slower rather than merely hotter, that checkpointing more often
// can finish fewer jobs.

import { readPalette, onRestyle, fitCanvas, loop, reducedMotion, label, controls, clamp } from '/js/viz-common.js';
import { createCluster, step, metrics, POLICIES } from '/js/sim-hpc.js';

const DT = 0.5;              // simulated seconds per engine tick
const SPEED = 26;            // simulated seconds per wall-clock second

// Shared: draw the machine as racks of nodes, coloured by whatever matters.
function drawMachine(ctx, s, p, x, y, w, h, colour) {
  const { racks, perRack } = s.cfg;
  const gap = 8;
  const rackW = (w - gap * (racks - 1)) / racks;
  const cell = Math.min(13, (h - 16) / perRack);

  for (let r = 0; r < racks; r++) {
    const rx = x + r * (rackW + gap);
    for (let i = 0; i < perRack; i++) {
      const n = s.nodes[r * perRack + i];
      const ny = y + i * cell;
      const c = colour(n, s);
      ctx.fillStyle = c.fill;
      ctx.globalAlpha = c.alpha;
      ctx.fillRect(rx, ny, rackW, Math.max(2, cell - 2));
      ctx.globalAlpha = 1;
      if (c.stroke) {
        ctx.strokeStyle = c.stroke;
        ctx.lineWidth = 1;
        ctx.strokeRect(rx + 0.5, ny + 0.5, rackW - 1, Math.max(2, cell - 2) - 1);
      }
    }
    label(ctx, `r${r}`, rx + rackW / 2, y + perRack * cell + 9, p, { size: 7.5, align: 'center' });
  }
}

const stat = (v, l, bad = false) =>
  `<div class="stat${bad ? ' bad' : ''}"><b>${v}</b><span>${l}</span></div>`;

// ------------------------------------------------------- 1. the scheduler ---
// Two policies, one arrival stream, side by side.

function sched(root, canvas) {
  let p = readPalette();
  onRestyle(() => { p = readPalette(); });
  let cfg = { policy: 'easy', load: 6 };
  let left, right;

  function build() {
    // Same seed both sides: any difference on screen is the policy.
    left = createCluster({ policy: 'fcfs', load: cfg.load, seed: 424242 });
    right = createCluster({ policy: cfg.policy, load: cfg.load, seed: 424242 });
  }

  const colour = (n) => n.dead > 0
    ? { fill: p.accent2, alpha: 0.7 }
    : n.job !== null
      ? { fill: p.accent, alpha: 0.9 }
      : { fill: 'transparent', alpha: 1, stroke: p.hairline };

  function render() {
    const { ctx, w, h } = fitCanvas(canvas, 300);
    ctx.clearRect(0, 0, w, h);
    const colW = (w - 66) / 2;
    label(ctx, 'fcfs — strict order', 22, 16, p, { size: 9, color: p.accent });
    label(ctx, `${cfg.policy} — with backfill`, 44 + colW, 16, p, { size: 9, color: p.accent });
    drawMachine(ctx, left, p, 22, 30, colW, h - 76, colour);
    drawMachine(ctx, right, p, 44 + colW, 30, colW, h - 76, colour);

    const a = metrics(left), b = metrics(right);
    label(ctx, `queue ${a.queued}  ·  util ${(a.utilisation * 100).toFixed(0)}%`, 22, h - 14, p, { size: 8.5 });
    label(ctx, `queue ${b.queued}  ·  util ${(b.utilisation * 100).toFixed(0)}%`, 44 + colW, h - 14, p, { size: 8.5 });
  }

  function readouts() {
    const el = root.querySelector('[data-readouts]');
    if (!el) return;
    const a = metrics(left), b = metrics(right);
    el.innerHTML =
      stat(`${(a.utilisation * 100).toFixed(0)}%`, 'FCFS utilisation') +
      stat(`${(b.utilisation * 100).toFixed(0)}%`, `${cfg.policy} utilisation`) +
      stat(`${a.meanWait.toFixed(0)}s`, 'FCFS mean wait') +
      stat(`${b.meanWait.toFixed(0)}s`, `${cfg.policy} mean wait`) +
      stat(a.slowdown.toFixed(1), 'FCFS bounded slowdown') +
      stat(b.slowdown.toFixed(1), `${cfg.policy} bounded slowdown`) +
      stat(a.completed, 'FCFS completed') +
      stat(b.completed, `${cfg.policy} completed`);
  }

  build();
  const read = controls(root, (v, key) => {
    cfg = { ...cfg, ...v };
    if (key === 'reset' || key === 'load' || key === 'policy') { build(); warm(); render(); readouts(); }
  });
  cfg = { ...cfg, ...read() };
  build();

  // Open on a machine that is already working, not an empty rack.
  // 700s in, the two policies are still identical -- the machine has not yet
  // reached the state where a wide head job blocks the queue. Warm past that,
  // or the scene opens on two pictures that disagree about nothing.
  function warm() { for (let i = 0; i < 6000; i++) { step(left, DT); step(right, DT); } }
  warm();
  render();
  readouts();

  if (reducedMotion()) { for (let i = 0; i < 3000; i++) { step(left, DT); step(right, DT); } render(); readouts(); return; }
  let acc = 0;
  loop(canvas, (dt) => {
    const n = Math.min(60, Math.round((dt * SPEED) / DT));
    for (let i = 0; i < n; i++) { step(left, DT); step(right, DT); }
    render();
    acc += dt;
    if (acc > 0.25) { acc = 0; readouts(); }
  });
  addEventListener('resize', render, { passive: true });
}

// ------------------------------------------------------ 2. topology/fabric --
// The same job stream placed two ways. Collectives cross the spine only when a
// job straddles racks, so locality shows up as a slower machine, not a
// different picture.

function fabricScene(root, canvas) {
  let p = readPalette();
  onRestyle(() => { p = readPalette(); });
  let cfg = { comm: 6 };
  let blind, aware;

  function build() {
    const commFrac = clamp(cfg.comm / 10, 0.05, 0.9);
    blind = createCluster({ policy: 'easy', load: 7, commFrac, seed: 8181 });
    aware = createCluster({ policy: 'topology', load: 7, commFrac, seed: 8181 });
  }

  // Colour by how far the occupying job is spread: tight jobs are cheap.
  function colour(n, s) {
    if (n.dead > 0) return { fill: p.accent2, alpha: 0.7 };
    if (n.job === null) return { fill: 'transparent', alpha: 1, stroke: p.hairline };
    const j = s.running.find((x) => x.id === n.job);
    const spread = j ? (j.racks ?? 1) : 1;
    return { fill: spread > 2 ? p.accent2 : p.accent, alpha: spread > 2 ? 0.85 : 0.55 };
  }

  function render() {
    const { ctx, w, h } = fitCanvas(canvas, 300);
    ctx.clearRect(0, 0, w, h);
    const colW = (w - 66) / 2;
    label(ctx, 'locality-blind placement', 22, 16, p, { size: 9, color: p.accent });
    label(ctx, 'topology-aware placement', 44 + colW, 16, p, { size: 9, color: p.accent });
    drawMachine(ctx, blind, p, 22, 30, colW, h - 76, colour);
    drawMachine(ctx, aware, p, 44 + colW, 30, colW, h - 76, colour);

    const a = metrics(blind), b = metrics(aware);
    const bar = (x, load) => {
      const bw = colW * Math.min(1, load);
      ctx.fillStyle = p.hairline; ctx.fillRect(x, h - 26, colW, 6);
      ctx.fillStyle = load > 0.85 ? p.accent2 : p.accent; ctx.fillRect(x, h - 26, bw, 6);
    };
    bar(22, a.spineLoad); bar(44 + colW, b.spineLoad);
    label(ctx, `spine ${(a.spineLoad * 100).toFixed(0)}%`, 22, h - 10, p, { size: 8.5 });
    label(ctx, `spine ${(b.spineLoad * 100).toFixed(0)}%`, 44 + colW, h - 10, p, { size: 8.5 });
    label(ctx, 'jobs spanning 3+ racks are marked', w - 22, 16, p, { size: 8, align: 'right' });
  }

  function readouts() {
    const el = root.querySelector('[data-readouts]');
    if (!el) return;
    const a = metrics(blind), b = metrics(aware);
    el.innerHTML =
      stat(`${(a.spineLoad * 100).toFixed(0)}%`, 'Blind spine load', a.spineLoad > 0.85) +
      stat(`${(b.spineLoad * 100).toFixed(0)}%`, 'Aware spine load') +
      stat(a.completed, 'Blind completed') +
      stat(b.completed, 'Aware completed') +
      stat(`${(100 * (b.completed / Math.max(1, a.completed) - 1)).toFixed(0)}%`, 'Throughput gain');
  }

  build();
  const read = controls(root, (v, key) => {
    cfg = { ...cfg, ...v };
    if (key === 'comm' || key === 'reset') { build(); warm(); render(); readouts(); }
  });
  cfg = { ...cfg, ...read() };
  build();
  function warm() { for (let i = 0; i < 6000; i++) { step(blind, DT); step(aware, DT); } }
  warm();
  render();
  readouts();

  if (reducedMotion()) { for (let i = 0; i < 3000; i++) { step(blind, DT); step(aware, DT); } render(); readouts(); return; }
  let acc = 0;
  loop(canvas, (dt) => {
    const n = Math.min(60, Math.round((dt * SPEED) / DT));
    for (let i = 0; i < n; i++) { step(blind, DT); step(aware, DT); }
    render();
    acc += dt;
    if (acc > 0.25) { acc = 0; readouts(); }
  });
  addEventListener('resize', render, { passive: true });
}

// ----------------------------------------------------------- 3. thermal ----

function thermalScene(root, canvas) {
  let p = readPalette();
  onRestyle(() => { p = readPalette(); });
  let cfg = { load: 8, crac: true };
  let s;

  const build = () => { s = createCluster({ policy: 'easy', load: cfg.load, cracOn: cfg.crac, seed: 9090 }); };

  function colour(n) {
    if (n.dead > 0) return { fill: p.accent2, alpha: 0.9 };
    // Temperature drives the fill; throttled nodes are outlined so the moment
    // heat starts costing performance is visible, not merely implied.
    const t = clamp((n.temp - 40) / 70, 0, 1);
    return {
      fill: n.throttle < 1 ? p.accent2 : p.accent,
      alpha: 0.16 + t * 0.84,
      stroke: n.throttle < 1 ? p.accent2 : null,
    };
  }

  function render() {
    const { ctx, w, h } = fitCanvas(canvas, 290);
    ctx.clearRect(0, 0, w, h);
    s.cfg.cracOn = cfg.crac;
    drawMachine(ctx, s, p, 22, 34, w - 44, h - 84, colour);
    const m = metrics(s);
    label(ctx, cfg.crac ? 'cooling nominal' : 'CRAC failed — heat is not leaving the room',
      22, 16, p, { size: 9, color: cfg.crac ? p.accent : p.accent2 });
    label(ctx, `mean ${m.meanTemp.toFixed(0)}°C  ·  ${m.hot} nodes throttling`, w - 22, 16, p,
      { size: 9, align: 'right', color: m.hot ? p.accent2 : p.muted });
  }

  function readouts() {
    const el = root.querySelector('[data-readouts]');
    if (!el) return;
    const m = metrics(s);
    el.innerHTML =
      stat(`${m.meanTemp.toFixed(0)}°C`, 'Mean node temp', m.meanTemp > 80) +
      stat(m.hot, 'Throttling', m.hot > 0) +
      stat(`${(m.utilisation * 100).toFixed(0)}%`, 'Nodes busy') +
      stat(m.completed, 'Jobs completed') +
      stat(m.slowdown.toFixed(1), 'Mean slowdown', m.slowdown > 8);
  }

  build();
  const read = controls(root, (v, key) => {
    cfg = { ...cfg, ...v };
    if (key === 'reset' || key === 'load') { build(); warm(); }
    render(); readouts();
  });
  cfg = { ...cfg, ...read() };
  build();
  function warm() { for (let i = 0; i < 2400; i++) step(s, DT); }
  warm();
  render();
  readouts();

  if (reducedMotion()) { for (let i = 0; i < 3000; i++) step(s, DT); render(); readouts(); return; }
  let acc = 0;
  loop(canvas, (dt) => {
    const n = Math.min(60, Math.round((dt * SPEED) / DT));
    for (let i = 0; i < n; i++) step(s, DT);
    render();
    acc += dt;
    if (acc > 0.2) { acc = 0; readouts(); }
  });
  addEventListener('resize', render, { passive: true });
}

// --------------------------------------------------------- 4. resilience ---
// Sweep the checkpoint interval and plot completed jobs. Both ends of the
// sweep are bad for opposite reasons, which is the whole point.

function resilience(root, canvas) {
  let p = readPalette();
  onRestyle(() => { p = readPalette(); });
  let cfg = { interval: 200 };
  let curve = [];
  let busy = false;

  const INTERVALS = [0, 60, 120, 200, 300, 450, 700, 1200];
  const BASE = {
    policy: 'easy', load: 8, failures: true, mtbf: 2600,
    jobScale: 6, ckptCost: 20, seed: 5150,
  };

  // Long jobs against a machine that fails often enough to interrupt them:
  // the only regime where the checkpoint interval is a real decision. With
  // short jobs the answer is always "do not bother", which teaches nothing.
  function sweep() {
    busy = true;
    curve = INTERVALS.map((ckptInterval) => {
      const s = createCluster({ ...BASE, ckptInterval });
      for (let i = 0; i < 9000 / DT; i++) step(s, DT);
      const m = metrics(s);
      return { interval: ckptInterval, completed: m.completed, lost: m.lostFrac, ckpt: m.ckptFrac };
    });
    busy = false;
  }

  function render() {
    const { ctx, w, h } = fitCanvas(canvas, 300);
    ctx.clearRect(0, 0, w, h);
    if (!curve.length) { label(ctx, busy ? 'sweeping…' : 'press run', 22, 20, p, { size: 10, color: p.accent }); return; }

    const x0 = 54, y0 = h - 46, plotW = w - x0 - 34, plotH = h - 92;
    const best = curve.reduce((a, b) => (b.completed > a.completed ? b : a));
    const maxC = best.completed || 1;

    ctx.strokeStyle = p.hairline;
    ctx.beginPath(); ctx.moveTo(x0, y0 - plotH); ctx.lineTo(x0, y0); ctx.lineTo(x0 + plotW, y0); ctx.stroke();
    label(ctx, 'jobs completed', 8, y0 - plotH - 14, p, { size: 8, color: p.accent });
    label(ctx, 'checkpoint interval', x0, h - 8, p, { size: 8 });

    const bw = plotW / curve.length;
    curve.forEach((c, i) => {
      const bh = (c.completed / maxC) * plotH;
      const bx = x0 + i * bw + bw * 0.18;
      const isBest = c === best;
      ctx.fillStyle = isBest ? p.accent : p.hairline;
      ctx.fillRect(bx, y0 - bh, bw * 0.64, bh);
      label(ctx, c.interval === 0 ? 'none' : `${c.interval}s`, bx + bw * 0.32, y0 + 13, p,
        { size: 7.5, align: 'center', color: isBest ? p.accent : p.muted });
      if (isBest) {
        label(ctx, `${c.completed} jobs`, bx + bw * 0.32, y0 - bh - 12, p,
          { size: 8.5, align: 'center', color: p.accent });
      }
    });

    label(ctx, 'too often: all I/O    ·    too rarely: lost work', x0 + plotW, y0 - plotH - 14, p,
      { size: 8, align: 'right' });
  }

  function readouts() {
    const el = root.querySelector('[data-readouts]');
    if (!el || !curve.length) return;
    const best = curve.reduce((a, b) => (b.completed > a.completed ? b : a));
    const none = curve[0];
    const most = curve[1];
    el.innerHTML =
      stat(best.interval === 0 ? 'none' : `${best.interval}s`, 'Best interval') +
      stat(best.completed, 'Jobs at the optimum') +
      stat(none.completed, 'With no checkpoints') +
      stat(`${(most.ckpt * 100).toFixed(0)}%`, 'I/O share at 60s', true) +
      stat(`${(none.lost * 100).toFixed(0)}%`, 'Work lost with none', true);
  }

  const read = controls(root, (v, key) => {
    cfg = { ...cfg, ...v };
    if (key === 'run') { sweep(); render(); readouts(); }
  });
  cfg = { ...cfg, ...read() };

  // The sweep is eight full simulations; run it once up front so the scene is
  // never an empty frame, then let the button re-run it.
  sweep();
  render();
  readouts();
  addEventListener('resize', render, { passive: true });
}

export const scenes = { sched, fabric: fabricScene, thermal: thermalScene, resilience };
