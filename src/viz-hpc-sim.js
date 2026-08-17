// FCFS against EASY-backfill, on the same job stream.
//
// Two schedulers run side by side over one arrival sequence, so any difference
// on screen is caused by the policy and nothing else. The point the picture has
// to make is the one that is hard to say in a sentence: backfill does not run
// jobs "out of order" in a way that starves the head of the queue -- it only
// runs a job early when that job provably finishes before the reservation the
// head job is already holding. The reservation is drawn, so you can see the
// promise being kept.

import { readPalette, onRestyle, fitCanvas, loop, rng, reducedMotion, label, controls } from '/js/viz-common.js';

const NODES = 32;          // nodes per cluster
const TICK = 0.6;          // simulated minutes per second of wall clock

function sched(root, canvas) {
  let p = readPalette();
  onRestyle(() => { p = readPalette(); });

  let cfg = { load: 6, width: 6, failures: false };
  let sim = null;

  function makeSim() {
    const rand = rng(20260816);
    const pending = [];       // the shared arrival stream
    let nextId = 1;
    let clock = 0;
    let arriveIn = 0;

    const cluster = (name) => ({
      name,
      free: NODES,
      running: [],            // {job, endsAt, nodes:[i0..]}
      queue: [],
      busy: new Uint8Array(NODES),
      done: 0, waitTotal: 0, backfilled: 0, utilAccum: 0, utilSamples: 0,
      reservation: null,      // {job, at} -- what FCFS promised the head job
      failures: 0,
    });

    return {
      clock: 0, rand, pending, nextId, arriveIn,
      fcfs: cluster('FCFS'), easy: cluster('EASY-backfill'),
    };
  }

  // Place a job on the first contiguous-enough set of free nodes. Real
  // topology-aware packing cares which nodes; this only cares how many.
  function place(c, job, now) {
    if (job.nodes > c.free) return false;
    const idx = [];
    for (let i = 0; i < NODES && idx.length < job.nodes; i++) if (!c.busy[i]) idx.push(i);
    for (const i of idx) c.busy[i] = 1;
    c.free -= job.nodes;
    c.running.push({ job, endsAt: now + job.len, nodes: idx });
    c.waitTotal += now - job.arrived;
    return true;
  }

  function release(c, r) {
    for (const i of r.nodes) c.busy[i] = 0;
    c.free += r.job.nodes;
    c.done++;
  }

  // When the head job cannot start, work out when it will be able to and hold
  // that as a reservation. Any job that finishes before then may run now.
  function reserveTime(c, head, now) {
    const ends = c.running.map((r) => r.endsAt).sort((a, b) => a - b);
    let free = c.free;
    for (const t of ends) {
      free += c.running.find((r) => r.endsAt === t).job.nodes;
      if (free >= head.nodes) return t;
    }
    return now + 999;
  }

  function schedule(c, now, easy) {
    // Always try the head first: both policies are FCFS at heart.
    while (c.queue.length && place(c, c.queue[0], now)) c.queue.shift();
    if (!easy || !c.queue.length) { c.reservation = null; return; }

    const head = c.queue[0];
    const resAt = reserveTime(c, head, now);
    c.reservation = { job: head, at: resAt };

    // Backfill: a later job may start now only if it is finished by the time
    // the head job has been promised its nodes. That is the whole guarantee.
    for (let i = 1; i < c.queue.length; i++) {
      const j = c.queue[i];
      if (j.nodes <= c.free && now + j.len <= resAt) {
        if (place(c, j, now)) { c.queue.splice(i, 1); i--; c.backfilled++; }
      }
    }
  }

  function step(s, dt) {
    const now = (s.clock += dt);

    s.arriveIn -= dt;
    if (s.arriveIn <= 0) {
      s.arriveIn = 2.6 - cfg.load * 0.22;
      const spread = cfg.width / 10;
      const nodes = Math.max(1, Math.round(1 + s.rand() ** (1.7 - spread) * (NODES * 0.55) * (0.3 + spread)));
      const job = { id: s.nextId++, nodes: Math.min(NODES, nodes), len: 4 + s.rand() * 16, arrived: now };
      for (const c of [s.fcfs, s.easy]) c.queue.push({ ...job });
    }

    for (const [c, easy] of [[s.fcfs, false], [s.easy, true]]) {
      for (let i = c.running.length - 1; i >= 0; i--) {
        if (c.running[i].endsAt <= now) { release(c, c.running[i]); c.running.splice(i, 1); }
      }
      // A failure kills one running job; its work is lost back to the queue,
      // which is what a checkpointless restart costs.
      if (cfg.failures && s.rand() < 0.0016 * dt * 60 && c.running.length) {
        const k = Math.floor(s.rand() * c.running.length);
        const r = c.running[k];
        release(c, r); c.running.splice(k, 1); c.done--;
        c.queue.unshift({ ...r.job, arrived: now });
        c.failures++;
      }
      schedule(c, now, easy);
      c.utilAccum += (NODES - c.free) / NODES;
      c.utilSamples++;
    }
  }

  // --------------------------------------------------------------- draw ---

  function drawCluster(ctx, c, x, y, w, h, now) {
    const cols = 8, rows = NODES / cols;
    const pad = 3;
    const cw = (w - pad * (cols - 1)) / cols;
    const ch = Math.min(24, (h - 52 - pad * (rows - 1)) / rows);

    label(ctx, c.name, x, y - 12, p, { size: 9, color: p.accent });

    // Colour each node by the job occupying it, so a wide job reads as a block.
    const jobOf = new Map();
    for (const r of c.running) for (const i of r.nodes) jobOf.set(i, r);

    for (let i = 0; i < NODES; i++) {
      const cx = x + (i % cols) * (cw + pad);
      const cy = y + Math.floor(i / cols) * (ch + pad);
      const r = jobOf.get(i);
      if (r) {
        // Fade a job as it approaches its end so completion is legible.
        const left = Math.max(0, (r.endsAt - now) / r.job.len);
        ctx.globalAlpha = 0.35 + 0.65 * left;
        ctx.fillStyle = p.accent;
        ctx.fillRect(cx, cy, cw, ch);
        ctx.globalAlpha = 1;
      } else {
        ctx.strokeStyle = p.hairline;
        ctx.lineWidth = 1;
        ctx.strokeRect(cx + 0.5, cy + 0.5, cw - 1, ch - 1);
      }
    }

    const gy = y + rows * (ch + pad) + 12;
    label(ctx, `queue ${c.queue.length}`, x, gy, p, { size: 8 });

    // The queue, head first, width proportional to nodes requested.
    let qx = x + 62;
    for (const j of c.queue.slice(0, 14)) {
      const bw = Math.max(3, (j.nodes / NODES) * (w - 70));
      const isHead = j === c.queue[0];
      ctx.fillStyle = isHead ? p.accent : p.hairline;
      ctx.fillRect(qx, gy - 4, Math.min(bw, w - (qx - x) - 4), 8);
      qx += Math.min(bw, w - (qx - x) - 4) + 2;
      if (qx > x + w - 8) break;
    }

    // The reservation: what backfill is not allowed to disturb.
    if (c.reservation) {
      label(ctx, `head reserved in ${Math.max(0, c.reservation.at - now).toFixed(0)}m`,
        x, gy + 14, p, { size: 8, color: p.accent2 });
    }
  }

  function render() {
    const { ctx, w, h } = fitCanvas(canvas, 246);
    ctx.clearRect(0, 0, w, h);
    const now = sim.clock;
    const colW = (w - 3 * 22) / 2;
    drawCluster(ctx, sim.fcfs, 22, 30, colW, h - 34, now);
    drawCluster(ctx, sim.easy, 22 * 2 + colW, 30, colW, h - 34, now);

    ctx.strokeStyle = p.hairline;
    ctx.beginPath();
    ctx.moveTo(22 + colW + 11, 18); ctx.lineTo(22 + colW + 11, h - 12);
    ctx.stroke();
  }

  function readouts() {
    const el = root.querySelector('[data-readouts]');
    if (!el) return;
    const stat = (c) => ({
      util: c.utilSamples ? (100 * c.utilAccum / c.utilSamples) : 0,
      wait: c.done ? c.waitTotal / (c.done + c.running.length) : 0,
    });
    const a = stat(sim.fcfs), b = stat(sim.easy);
    el.innerHTML = `
      <div class="stat"><b>${a.util.toFixed(0)}%</b><span>FCFS utilisation</span></div>
      <div class="stat"><b>${b.util.toFixed(0)}%</b><span>Backfill utilisation</span></div>
      <div class="stat"><b>${a.wait.toFixed(1)}m</b><span>FCFS mean wait</span></div>
      <div class="stat"><b>${b.wait.toFixed(1)}m</b><span>Backfill mean wait</span></div>
      <div class="stat"><b>${sim.easy.backfilled}</b><span>Jobs backfilled</span></div>
      ${cfg.failures ? `<div class="stat bad"><b>${sim.fcfs.failures + sim.easy.failures}</b><span>Failures injected</span></div>` : ''}`;
  }

  sim = makeSim();
  const read = controls(root, (values, key) => {
    cfg = { ...cfg, ...values };
    if (key === 'reset') { sim = makeSim(); render(); readouts(); }
  });
  cfg = { ...cfg, ...read() };

  if (reducedMotion()) {
    // Settle the simulation without animating, then draw the outcome once.
    for (let i = 0; i < 4000; i++) step(sim, 1 / 30);
    render(); readouts();
    return;
  }

  // Warm the queue before the first paint so the opening frame shows a working
  // cluster rather than an empty rack.
  for (let i = 0; i < 900; i++) step(sim, 1 / 30);
  render(); readouts();

  let acc = 0;
  const l = loop(canvas, (dt) => {
    step(sim, dt * TICK * 10);
    render();
    acc += dt;
    if (acc > 0.25) { acc = 0; readouts(); }
  });
  addEventListener('resize', render, { passive: true });
  return l;
}

export const scenes = { sched };
