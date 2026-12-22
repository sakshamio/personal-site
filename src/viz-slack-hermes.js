// Three scenes for the Slack agent.
//
// The gateway limits in the first scene are the production settings (8 slots,
// batch cap 6, 45 s wait, 4 Glimmer reservations); the traffic is invented.
// The second scene's steps are the real pipeline with typical timings. The
// third encodes which layer refuses which action, as configured.

import { readPalette, onRestyle, fitCanvas, loop, rng, reducedMotion, label, controls, lerp } from '/js/viz-common.js';

function readouts(root, id, items) {
  const el = root.querySelector(`[data-readouts="${id}"]`);
  if (el) el.innerHTML = items.map(([v, k]) => `<div class="stat"><b>${v}</b><span>${k}</span></div>`).join('');
}

// ----------------------------------------------------------------- lanes ----

const SLOTS = 8, BATCH_CAP = 6, GLIMMER = 4, MAX_WAIT = 45;

function lanes(root, canvas) {
  let p = readPalette();
  onRestyle(() => { p = readPalette(); });
  let cfg = { batch: 70, chat: 35, lanes: true, glimmer: true };
  const rand = rng(808);
  let now = 0, queue = [], basalt = [], glim = [], done = [], shed = { chat: 0, batch: 0 };

  function reset() { now = 0; queue = []; basalt = []; glim = []; done = []; shed = { chat: 0, batch: 0 }; }

  function arrive(dt) {
    // Rates in requests per simulated second. Batch jobs run long; chat turns are short.
    if (rand() < dt * cfg.batch / 100 * 0.5) queue.push({ kind: 'batch', t0: now, dur: 25 + rand() * 50 });
    if (rand() < dt * cfg.chat / 100 * 0.6) queue.push({ kind: 'chat', t0: now, dur: 4 + rand() * 12 });
  }

  function admit() {
    for (let i = 0; i < queue.length; i++) {
      const r = queue[i];
      let where = null;
      if (r.kind === 'chat' && cfg.glimmer && glim.length < GLIMMER) where = 'glimmer';
      else if (basalt.length < SLOTS) {
        const batchHeld = basalt.filter((x) => x.kind === 'batch').length;
        if (r.kind === 'chat' || !cfg.lanes || batchHeld < BATCH_CAP) where = 'basalt';
      }
      // Without lanes the queue is strictly first come, first served.
      if (!where && !cfg.lanes) break;
      if (!where) continue;
      queue.splice(i--, 1);
      const job = { ...r, start: now, end: now + r.dur * (where === 'glimmer' ? 1.3 : 1) };
      (where === 'glimmer' ? glim : basalt).push(job);
      done.push({ kind: r.kind, wait: now - r.t0, where });
      if (done.length > 300) done.shift();
    }
    queue = queue.filter((r) => {
      if (now - r.t0 > MAX_WAIT) { shed[r.kind]++; return false; }
      return true;
    });
  }

  function step(dt) {
    const sdt = dt * 8;             // eight simulated seconds per real second
    now += sdt;
    arrive(sdt);
    basalt = basalt.filter((j) => j.end > now);
    glim = glim.filter((j) => j.end > now);
    admit();
  }

  function render() {
    const { ctx, w, h } = fitCanvas(canvas, 250);
    ctx.clearRect(0, 0, w, h);
    const slot = (x, y, job, i, title) => {
      ctx.strokeStyle = p.hairline; ctx.strokeRect(x + 0.5, y + 0.5, 34, 26);
      if (job) {
        const frac = Math.min(1, (now - job.start) / (job.end - job.start));
        ctx.fillStyle = job.kind === 'chat' ? p.accent : p.ink;
        ctx.globalAlpha = job.kind === 'chat' ? 0.9 : 0.35;
        ctx.fillRect(x + 2, y + 2, 31 * (1 - frac), 23);
        ctx.globalAlpha = 1;
      }
      if (i === 0) label(ctx, title, x, y - 9, p, { size: 8.5, color: p.accent });
    };
    const qx = 14;
    label(ctx, `waiting · ${queue.length}`, qx, 22, p, { size: 8.5, color: p.accent });
    queue.slice(0, 40).forEach((r, i) => {
      ctx.fillStyle = r.kind === 'chat' ? p.accent : p.ink;
      ctx.globalAlpha = r.kind === 'chat' ? 0.95 : 0.4;
      const x = qx + (i % 8) * 12, y = 36 + Math.floor(i / 8) * 12;
      ctx.fillRect(x, y, 9, 9);
    });
    ctx.globalAlpha = 1;
    const bx = Math.max(130, w * 0.36);
    for (let i = 0; i < SLOTS; i++) slot(bx + (i % 4) * 40, 36 + Math.floor(i / 4) * 34, basalt[i], i, cfg.lanes ? `qwen4 · 8 slots · batch ≤ ${BATCH_CAP}` : 'qwen4 · 8 slots · shared');
    if (cfg.glimmer) for (let i = 0; i < GLIMMER; i++) slot(bx + i * 40, 150, glim[i], i, 'glimmer · 4 reserved');
    else label(ctx, 'glimmer route off', bx, 150, p, { size: 8.5 });
    // Wait histogram for chat
    const chats = done.filter((d) => d.kind === 'chat').slice(-60);
    const hx = bx + 180;
    if (w - hx > 90) {
      label(ctx, 'slack waits · last 60', hx, 22, p, { size: 8.5, color: p.accent });
      chats.forEach((d, i) => {
        const bh = Math.min(120, d.wait * 3);
        ctx.fillStyle = d.wait > 10 ? p.accent2 : p.accent;
        ctx.fillRect(hx + i * Math.max(1, (w - hx - 14) / 60), 170 - bh, Math.max(1, (w - hx - 14) / 60 - 1), Math.max(1, bh));
      });
      label(ctx, '0 s', hx, 180, p, { size: 7.5 });
    }
    label(ctx, '■ slack message   ■ background job', 14, h - 12, p, { size: 8 });
  }

  function paint() {
    const chats = done.filter((d) => d.kind === 'chat').slice(-60);
    const batch = done.filter((d) => d.kind === 'batch').slice(-60);
    const mean = (a) => (a.length ? a.reduce((s, d) => s + d.wait, 0) / a.length : 0);
    const viaG = chats.filter((d) => d.where === 'glimmer').length;
    readouts(root, 'lanes', [
      [`${mean(chats).toFixed(1)} s`, 'Mean Slack wait'],
      [`${mean(batch).toFixed(1)} s`, 'Mean background wait'],
      [`${chats.length ? Math.round(100 * viaG / chats.length) : 0}%`, 'Slack turns on Glimmer'],
      [`${shed.chat} · ${shed.batch}`, 'Turned away (Slack · background)'],
    ]);
  }

  const read = controls(root, (values, key) => {
    const structural = (key === 'lanes' || key === 'glimmer');
    cfg = { ...cfg, ...values };
    if (structural) reset();
  });
  cfg = { ...cfg, ...read() };
  if (reducedMotion()) { for (let i = 0; i < 900; i++) step(1 / 30); render(); paint(); return; }
  for (let i = 0; i < 200; i++) step(1 / 30);
  let acc = 0;
  loop(canvas, (dt) => { step(dt); render(); acc += dt; if (acc > 0.3) { acc = 0; paint(); } });
  addEventListener('resize', render, { passive: true });
}

// ------------------------------------------------------------------ path ----

const LANES = ['slack thread', 'hermes', 'task board', 'worker', 'pulse'];

function timeline(kind, blocked) {
  const ev = [];
  const at = (t, lane, text, thread) => ev.push({ t, lane, text, thread });
  if (kind === 'ask') {
    at(0, 0, 'message', 'You: What does queue time mean?');
    at(0.1, 1, 'answers inline (glimmer)');
    if (blocked) { at(0.4, 0, 'asks back', 'Hermes: Which queue: the gateway or the factory board?'); at(4, 0, 'you reply', 'You: The gateway.'); at(4.3, 0, 'answer', 'Hermes: The time a request waits for one of the eight model slots.'); }
    else at(0.4, 0, 'answer', 'Hermes: The time a job waits for a worker before it starts.');
    return ev;
  }
  const research = kind === 'research';
  at(0, 0, 'message', research ? 'You: Compare three scheduling policies for a small cluster.' : 'You: Build a shared shift planner for our studio.');
  at(0.3, 1, 'writes a card');
  at(0.4, 2, research ? 'card · research' : 'card · factory · spec');
  at(0.5, 0, 'card link', `Hermes: On it. Card opened on the ${research ? 'research' : 'factory'} board.`);
  at(1, 3, 'claims card');
  at(1.5, 4, 'opens thread', 'Pulse: Started. Following the card here.');
  let t = 1;
  const steps = research
    ? [[4, 'fans out sub-questions'], [14, 'reads sources'], [26, 'cross-checks claims'], [38, 'writes report']]
    : [[3, 'repo from template'], [12, 'writes code + tests'], [24, 'CI: test job'], [30, 'merges on green'], [36, 'deploys own project'], [40, 'health check']];
  let shift = 0;
  for (const [st, text] of steps) {
    if (blocked && !shift && st > 10) {
      at(10, 3, 'needs an answer');
      at(10.2, 2, 'card · blocked');
      at(10.5, 4, 'question', research ? 'Pulse: Blocked. Which cluster size should the comparison use?' : 'Pulse: Blocked. Should everyone edit shifts, or only the organiser?');
      at(17, 0, 'you reply', research ? 'You: Eight nodes.' : 'You: Only the organiser.');
      at(17.5, 2, 'card · unblocked');
      shift = 8;
    }
    at(st + shift, 3, text);
    t = st + shift;
  }
  for (let hb = 10; hb < t; hb += 10) at(hb + 0.2, 4, 'heartbeat', `Pulse: Still working (${hb} min).`);
  at(t + 1, 2, 'card · done');
  at(t + 1.5, 4, 'final report', research ? 'Pulse: Done. Report attached, with assumptions and sources.' : 'Pulse: Done. Tests passed; the planner is live at its own URL.');
  return ev.sort((a, b) => a.t - b.t);
}

function path(root, canvas) {
  let p = readPalette();
  onRestyle(() => { p = readPalette(); });
  let cfg = { kind: 'build', t: 60, blocked: false };
  let shown = 60;

  function render() {
    const ev = timeline(cfg.kind, cfg.blocked);
    const { ctx, w, h } = fitCanvas(canvas, 230);
    ctx.clearRect(0, 0, w, h);
    const x0 = 96, span = w - x0 - 14, maxT = 60;
    const X = (t) => x0 + (t / maxT) * span;
    LANES.forEach((name, i) => {
      const y = 26 + i * 36;
      label(ctx, name, 8, y, p, { size: 8.5, color: i === 0 ? p.accent : p.ink });
      ctx.strokeStyle = p.hairline; ctx.beginPath(); ctx.moveTo(x0, y); ctx.lineTo(x0 + span, y); ctx.stroke();
    });
    let lastByLane = {};
    for (const e of ev) {
      if (e.t > shown) break;
      const y = 26 + e.lane * 36, x = X(e.t);
      const warn = /block|needs|question|asks/.test(e.text);
      ctx.fillStyle = warn ? p.accent2 : e.lane === 0 ? p.accent : p.ink;
      ctx.beginPath(); ctx.arc(x, y, e.lane === 0 ? 4 : 3, 0, Math.PI * 2); ctx.fill();
      lastByLane[e.lane] = e;
    }
    for (const [lane, e] of Object.entries(lastByLane)) {
      const y = 26 + Number(lane) * 36;
      const x = Math.min(X(e.t) + 6, w - 120);
      label(ctx, e.text, x, y - 11, p, { size: 7.5, color: p.muted });
    }
    // now line
    ctx.strokeStyle = p.accent; ctx.setLineDash([2, 3]);
    ctx.beginPath(); ctx.moveTo(X(shown), 12); ctx.lineTo(X(shown), h - 24); ctx.stroke(); ctx.setLineDash([]);
    label(ctx, `${Math.round(shown)} min`, Math.min(X(shown), w - 30), h - 12, p, { size: 8, align: 'center', color: p.accent });
  }

  function paint() {
    const ev = timeline(cfg.kind, cfg.blocked).filter((e) => e.thread && e.t <= cfg.t);
    const el = root.querySelector('[data-readouts="path"]');
    if (el) el.innerHTML = `<ol class="thread-study">${ev.map((e) => {
      const [who, ...rest] = e.thread.split(': ');
      return `<li><span>${who}</span>${rest.join(': ').replace(/[<>&]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' })[c])}</li>`;
    }).join('')}</ol>`;
  }

  const read = controls(root, (values) => { cfg = { ...cfg, ...values }; paint(); if (reducedMotion()) { shown = cfg.t; render(); } });
  cfg = { ...cfg, ...read() };
  shown = cfg.t;
  paint();
  if (reducedMotion()) { render(); return; }
  loop(canvas, () => { shown = lerp(shown, cfg.t, 0.2); render(); });
  addEventListener('resize', render, { passive: true });
}

// ------------------------------------------------------------------ keys ----

const LAYERS = [
  ['slack agent', 'no credentials · answers, writes cards'],
  ['agent sandbox', 'container · no host folders mounted'],
  ['task board', 'card for the factory worker'],
  ['factory sandbox', 'holds GitHub + deploy tokens'],
  ['run policy', 'unattended runs: no push to main'],
  ['deploy guard', 'refuses protected projects, deletes'],
  ['platform', 'a new project of its own'],
];
const ACTIONS = {
  answer: { stop: 0, done: true, why: 'Handled in the conversation. Nothing else is involved.' },
  deploy: { stop: 6, done: true, why: 'Passes every layer: a new repository, CI, a merge on green, and a deploy into a project created for this app.' },
  host: { stop: 1, why: 'The agent\'s shell runs in a container with no host folders mounted, so the file is not there to read.' },
  main: { stop: 4, why: 'The factory worker\'s unattended-run policy refuses pushes to main; changes arrive as a pull request.' },
  site: { stop: 5, why: 'The deploy tool is a wrapper that refuses this site\'s project and the other protected ones, even with a valid token.' },
  delete: { stop: 5, why: 'The wrapper refuses delete and teardown commands outright.' },
};

function keys(root, canvas) {
  let p = readPalette();
  onRestyle(() => { p = readPalette(); });
  let cfg = { action: 'deploy' };
  let shown = 0;

  function render() {
    const a = ACTIONS[cfg.action] || ACTIONS.deploy;
    const { ctx, w, h } = fitCanvas(canvas, 250);
    ctx.clearRect(0, 0, w, h);
    const rowH = (h - 30) / LAYERS.length;
    LAYERS.forEach(([name, what], i) => {
      const y = 12 + i * rowH;
      const reached = i <= shown;
      const stopHere = i === a.stop && !a.done;
      const ok = i <= a.stop && !stopHere;
      ctx.fillStyle = stopHere ? p.accent2 : p.accent;
      ctx.globalAlpha = reached ? (stopHere ? 0.25 : ok ? 0.12 : 0) : 0;
      ctx.fillRect(14, y, w - 28, rowH - 4);
      ctx.globalAlpha = 1;
      ctx.strokeStyle = stopHere && reached ? p.accent2 : p.hairline;
      ctx.strokeRect(14.5, y + 0.5, w - 29, rowH - 5);
      label(ctx, name, 24, y + rowH / 2 - 2, p, { size: 8.5, color: reached && i <= a.stop ? p.ink : p.muted });
      label(ctx, what, Math.min(200, w * 0.38), y + rowH / 2 - 2, p, { size: 7.5 });
      if (reached && stopHere) label(ctx, 'refused', w - 24, y + rowH / 2 - 2, p, { size: 8.5, align: 'right', color: p.accent2 });
      if (reached && a.done && i === a.stop) label(ctx, 'done', w - 24, y + rowH / 2 - 2, p, { size: 8.5, align: 'right', color: p.accent });
    });
  }

  function paint() {
    const a = ACTIONS[cfg.action] || ACTIONS.deploy;
    const el = root.querySelector('[data-readouts="keys"]');
    if (el) el.innerHTML = `<div class="stat${a.done ? '' : ' bad'}"><b>${a.done ? 'Allowed' : 'Refused'}</b></div><p class="note" style="margin:0;flex:1 1 320px">${a.why}</p>`;
  }

  const read = controls(root, (values) => { cfg = { ...cfg, ...values }; shown = 0; paint(); if (reducedMotion()) { shown = LAYERS.length; render(); } });
  cfg = { ...cfg, ...read() };
  paint();
  if (reducedMotion()) { shown = LAYERS.length; render(); return; }
  loop(canvas, (dt) => {
    const a = ACTIONS[cfg.action] || ACTIONS.deploy;
    shown = Math.min(a.stop, shown + dt * 3);
    render();
  });
  addEventListener('resize', render, { passive: true });
}

export const scenes = { lanes, path, keys };
