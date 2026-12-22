// Three scenes for App Factory.
//
// The first follows the daily timer's real rules with invented busy and
// rejection rates. The second and third import the production scheduling and
// ranking code (studio.js), the same functions the Spark runs before it
// publishes a tool, so what you see is what the gate would decide.

import { readPalette, onRestyle, fitCanvas, loop, rng, reducedMotion, label, controls } from '/js/viz-common.js';
import { inference, policies, simulate, workspace, compareRuns } from '/js/studio.js';

function readouts(root, id, items) {
  const el = root.querySelector(`[data-readouts="${id}"]`);
  if (el) el.innerHTML = items.map(([v, k]) => `<div class="stat"><b>${v}</b><span>${k}</span></div>`).join('');
}

// ------------------------------------------------------------------- day ----

const HOURS = Array.from({ length: 15 }, (_, i) => 8 + i);   // 08:00 .. 22:00
const MAX_ATTEMPTS = 4, RESERVE = 3;

function runDay(seed, busy, fail, reserve) {
  const rand = rng(seed);
  let attempts = 0, shipped = null;
  const ticks = HOURS.map((hour) => {
    if (shipped) return { hour, what: 'skip' };
    if (rand() * 100 < busy) return { hour, what: 'defer' };
    if (attempts >= MAX_ATTEMPTS) return { hour, what: hour === 22 ? 'reserve?' : 'spent' };
    attempts++;
    if (rand() * 100 >= fail) { shipped = { hour, from: 'generated' }; return { hour, what: 'ship' }; }
    return { hour, what: 'reject' };
  });
  // 22:00 with nothing shipped: one prevalidated tool from the reserve, if any is left.
  let used = false;
  if (!shipped) {
    const last = ticks[ticks.length - 1];
    if (reserve > 0) { last.what = 'reserve'; shipped = { hour: 22, from: 'reserve' }; used = true; }
    else last.what = 'blank';
  }
  return { ticks, attempts, shipped, used };
}

function day(root, canvas) {
  let p = readPalette();
  onRestyle(() => { p = readPalette(); });
  let cfg = { busy: 30, fail: 40 };
  let seed = 1, reserve = RESERVE, history = [];
  let result = null, reveal = 0;

  function simulateDay() {
    result = runDay(seed, cfg.busy, cfg.fail, reserve);
    reveal = reducedMotion() ? HOURS.length : 0;
  }
  function commit() {
    if (result.used) reserve--;
    history.push(result.shipped ? result.shipped.from : 'blank');
    if (history.length > 14) history.shift();
    seed++;
    simulateDay();
  }

  const COLORS = () => ({ skip: p.hairline, defer: p.muted, reject: p.accent2, ship: p.accent, spent: p.hairline, reserve: p.accent, blank: p.accent2, 'reserve?': p.hairline });
  const WORDS = { skip: 'done', defer: 'busy', reject: 'rejected', ship: 'published', spent: 'no tries left', reserve: 'from reserve', blank: 'blank day', 'reserve?': '' };

  function render() {
    const { ctx, w, h } = fitCanvas(canvas, 230);
    ctx.clearRect(0, 0, w, h);
    const c = COLORS();
    const x0 = 14, span = w - 28, step = span / HOURS.length;
    label(ctx, 'today · pacific time', x0, 14, p, { size: 9, color: p.accent });
    result.ticks.forEach((tk, i) => {
      const x = x0 + i * step;
      const on = i < reveal;
      ctx.fillStyle = on ? c[tk.what] : p.hairline;
      ctx.globalAlpha = on ? (tk.what === 'skip' || tk.what === 'spent' ? 0.35 : 0.9) : 0.25;
      ctx.fillRect(x + 2, 34, step - 4, 46);
      ctx.globalAlpha = 1;
      label(ctx, String(tk.hour).padStart(2, '0'), x + step / 2, 92, p, { size: 8, align: 'center' });
      if (on && WORDS[tk.what] && (tk.what !== 'skip' || i === result.ticks.findIndex((t) => t.what === 'skip'))) {
        ctx.save();
        ctx.translate(x + step / 2, 112);
        ctx.rotate(Math.PI / 5);
        label(ctx, WORDS[tk.what], 0, 0, p, { size: 7.5, color: c[tk.what] === p.hairline ? p.muted : c[tk.what] });
        ctx.restore();
      }
    });
    // Recent days
    label(ctx, 'recent days', x0, 168, p, { size: 9, color: p.accent });
    history.forEach((d, i) => {
      ctx.fillStyle = d === 'generated' ? p.accent : d === 'reserve' ? p.ink : p.accent2;
      ctx.globalAlpha = d === 'blank' ? 0.35 : 0.85;
      ctx.fillRect(x0 + i * 22, 182, 16, 16);
      ctx.globalAlpha = 1;
    });
    label(ctx, '■ generated   ■ reserve   ■ blank', x0, h - 12, p, { size: 8 });
    // reserve stock
    label(ctx, `reserve ${reserve}/${RESERVE}`, w - 14, 168, p, { size: 9, align: 'right', color: reserve ? p.ink : p.accent2 });
  }

  function paint() {
    const s = result.shipped;
    readouts(root, 'day', [
      [reveal >= HOURS.length ? (s ? `${String(s.hour).padStart(2, '0')}:00` : '—') : '…', s?.from === 'reserve' ? 'Published from reserve' : 'Published at'],
      [`${result.attempts} / ${MAX_ATTEMPTS}`, 'Generation attempts used'],
      [`${result.ticks.filter((t) => t.what === 'defer').length}`, 'Hours deferred for a busy Spark'],
      [`${reserve}`, 'Reserve tools left'],
    ]);
  }

  const read = controls(root, (values, key) => {
    cfg = { ...cfg, ...values };
    if (key === 'next') { commit(); }
    else if (key === 'reset') { reserve = RESERVE; history = []; simulateDay(); }
    else simulateDay();
    paint();
    if (reducedMotion()) render();
  });
  cfg = { ...cfg, ...read() };
  simulateDay();
  paint();
  if (reducedMotion()) { render(); return; }
  let acc = 0;
  loop(canvas, (dt) => {
    acc += dt;
    if (reveal < HOURS.length && acc > 0.12) { acc = 0; reveal++; paint(); }
    render();
  });
  addEventListener('resize', render, { passive: true });
}

// ------------------------------------------------------------------ gate ----

function gate(root, canvas) {
  let p = readPalette();
  onRestyle(() => { p = readPalette(); });
  let cfg = { workers: 2 };

  function state() {
    const scenario = { ...inference, workers: cfg.workers };
    const runs = policies.map((pol) => simulate(scenario, pol));
    let verdict = 'Pass', why = '';
    try { workspace(scenario, true); } catch (e) { verdict = 'Revise'; why = e.message; }
    return { runs, verdict, why };
  }

  function render() {
    const { runs, verdict } = state();
    const lanes = runs.map((r) => Math.max(...r.jobs.map((j) => j.worker)) + 1);
    const height = 50 + runs.reduce((s, _, i) => s + 22 + lanes[i] * 13, 0);
    const { ctx, w } = fitCanvas(canvas, Math.max(220, height));
    ctx.clearRect(0, 0, w, canvas.height);
    const maxT = Math.max(...runs.map((r) => r.span), 1);
    const x0 = 150, span = w - x0 - 16;
    const X = (t) => x0 + (t / maxT) * span;
    label(ctx, `${cfg.workers} worker${cfg.workers > 1 ? 's' : ''} · seconds`, x0, 14, p, { size: 8.5 });
    label(ctx, verdict === 'Pass' ? 'gate: pass' : 'gate: revise', w - 16, 14, p, { size: 9, align: 'right', color: verdict === 'Pass' ? p.accent : p.accent2 });
    let y = 34;
    runs.forEach((r, ri) => {
      label(ctx, r.policy, 10, y + 6, p, { size: 8, color: p.ink });
      for (const j of r.jobs) {
        const jy = y + j.worker * 13;
        ctx.fillStyle = p.hairline;
        ctx.fillRect(X(j.arrival), jy + 5, Math.max(1, X(j.start) - X(j.arrival)), 1);   // waiting
        ctx.fillStyle = j.late ? p.accent2 : p.accent;
        ctx.globalAlpha = j.id % 2 ? 0.6 : 0.9;      // alternate so back-to-back jobs stay distinct
        ctx.fillRect(X(j.start) + 1, jy, Math.max(2, X(j.end) - X(j.start) - 2), 10);
        ctx.globalAlpha = 1;
      }
      y += 22 + lanes[ri] * 13;
    });
    // axis
    ctx.strokeStyle = p.hairline;
    ctx.beginPath(); ctx.moveTo(x0, y - 8); ctx.lineTo(x0 + span, y - 8); ctx.stroke();
    for (let t = 0; t <= maxT; t += maxT > 200 ? 50 : 25) label(ctx, String(t), X(t), y + 2, p, { size: 7.5, align: 'center' });
  }

  function paint() {
    const { runs, verdict, why } = state();
    const el = root.querySelector('[data-readouts="gate"]');
    if (!el) return;
    el.innerHTML = runs.map((r) => `<div class="stat"><b>${r.wait.toFixed(1)} s</b><span>${r.policy}: mean wait · ${r.late} late · ${r.busy.toFixed(0)}% busy</span></div>`).join('')
      + `<div class="stat"><b>${verdict}</b><span>${verdict === 'Pass' ? 'Policies schedule differently' : why}</span></div>`;
  }

  const read = controls(root, (values) => { cfg = { ...cfg, ...values }; render(); paint(); });
  cfg = { ...cfg, ...read() };
  render(); paint();
  onRestyle(render);
  addEventListener('resize', render, { passive: true });
}

// ----------------------------------------------------------------- weigh ----

function weigh(root, canvas) {
  let p = readPalette();
  onRestyle(() => { p = readPalette(); });
  let cfg = { wWait: 50, wSpan: 20, wLate: 30, workers: 2 };
  let shown = null;

  function target() {
    const scenario = { ...inference, workers: cfg.workers };
    const runs = policies.map((pol) => simulate(scenario, pol));
    return { runs, ranked: compareRuns(runs, [cfg.wWait, cfg.wSpan, cfg.wLate]) };
  }

  function render() {
    const { ranked } = target();
    const { ctx, w, h } = fitCanvas(canvas, 210);
    ctx.clearRect(0, 0, w, h);
    const total = cfg.wWait + cfg.wSpan + cfg.wLate;
    const x0 = 160, span = w - x0 - 60;
    const names = ['wait', 'total time', 'late'];
    const shades = [p.accent, p.ink, p.accent2];
    if (!shown) shown = Object.fromEntries(ranked.map((r) => [r.name, r.score]));
    ranked.forEach((r, i) => {
      shown[r.name] += (r.score - shown[r.name]) * (reducedMotion() ? 1 : 0.2);
      const y = 30 + i * 46;
      label(ctx, `${i + 1}. ${r.name}`, 10, y + 9, p, { size: 8.5, color: i === 0 ? p.accent : p.ink });
      let x = x0;
      const scale = shown[r.name] / Math.max(1e-9, r.score || 1e-9);
      r.parts.forEach((part, k) => {
        const pw = (part / 10) * span * (r.score ? scale : 0);
        ctx.fillStyle = shades[k]; ctx.globalAlpha = 0.8;
        ctx.fillRect(x, y, Math.max(0, pw), 18);
        x += Math.max(0, pw);
      });
      ctx.globalAlpha = 1;
      ctx.strokeStyle = p.hairline; ctx.strokeRect(x0 + 0.5, y + 0.5, span, 18);
      label(ctx, shown[r.name].toFixed(1), x0 + span + 8, y + 9, p, { size: 9, color: p.ink });
    });
    if (!total) label(ctx, 'every weight is zero', x0, h - 30, p, { size: 8.5, color: p.accent2 });
    names.forEach((n, k) => {
      const lx = x0 + k * 110;
      ctx.fillStyle = shades[k]; ctx.globalAlpha = 0.8; ctx.fillRect(lx, h - 17, 9, 9); ctx.globalAlpha = 1;
      label(ctx, n, lx + 14, h - 12, p, { size: 8 });
    });
  }

  function paint() {
    const { runs, ranked } = target();
    readouts(root, 'weigh', [
      [ranked[0].name, 'Best under these weights'],
      ...runs.map((r) => [`${r.wait.toFixed(1)} s · ${r.span.toFixed(0)} s · ${r.late}`, `${r.policy}: wait · total · late`]),
    ]);
  }

  const read = controls(root, (values) => { cfg = { ...cfg, ...values }; paint(); if (reducedMotion()) render(); });
  cfg = { ...cfg, ...read() };
  paint();
  if (reducedMotion()) { render(); return; }
  loop(canvas, render);
  addEventListener('resize', render, { passive: true });
}

export const scenes = { day, gate, weigh };
