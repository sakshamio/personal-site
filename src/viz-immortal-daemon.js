// Two scenes for the Immortal Daemon: the saga under chaos, and why forking a
// microVM snapshot is what makes a GRPO group affordable.

import { readPalette, onRestyle, fitCanvas, loop, rng, reducedMotion, label, controls, clamp } from '/js/viz-common.js';

const STAGES = ['reserve', 'charge', 'confirm', 'fulfil'];
const STOCK = 240;

// --------------------------------------------------------------- the saga ---

function saga(root, canvas) {
  let p = readPalette();
  onRestyle(() => { p = readPalette(); });

  let cfg = { operator: 'competent', rate: 5 };
  let s;

  const fresh = () => ({
    rand: rng(4242),
    t: 0,
    spawn: 0,
    orders: [],           // {stage, at, y, charged, key, dead}
    stock: STOCK,
    charges: new Map(),   // idempotency key -> times charged
    confirmed: 0,
    receipts: 0,
    lost: 0,
    // Chaos state, each with a countdown in seconds.
    chaos: { kill: 0, partition: 0, outage: 0 },
    violations: { oversell: false, doubleCharge: false, lost: false, moneyNoGoods: false, fulfil: false },
    nextKey: 1,
  });

  function hit(kind) {
    if (kind === 'kill') {
      s.chaos.kill = 1.2;
      // A process kill drops whatever was in flight. A competent operator has
      // the work journalled and re-drives it; a passive one simply loses it.
      for (const o of s.orders) {
        if (o.stage === 1 || o.stage === 2) {
          if (cfg.operator === 'competent') o.retry = true;
          else { o.dead = true; s.lost++; }
        }
      }
    }
    if (kind === 'partition') s.chaos.partition = 3.2;
    if (kind === 'outage') s.chaos.outage = 3.6;
  }

  function step(dt) {
    s.t += dt;
    for (const k of Object.keys(s.chaos)) s.chaos[k] = Math.max(0, s.chaos[k] - dt);

    // Arrivals
    s.spawn -= dt;
    if (s.spawn <= 0) {
      s.spawn = 0.5 - cfg.rate * 0.035;
      s.orders.push({ stage: 0, at: s.t, y: s.rand(), charged: false, key: s.nextKey++, dead: false, retry: false });
    }

    const partitioned = s.chaos.partition > 0;
    const outage = s.chaos.outage > 0;

    for (const o of s.orders) {
      if (o.dead || o.stage >= STAGES.length) continue;
      // A partition stalls progress for everyone; that alone is not a
      // violation, it is just latency. Violations come from what happens next.
      if (partitioned && o.stage > 0) continue;
      if (s.t - o.at < 0.55) continue;

      if (o.stage === 0) {
        // Reserve inventory. The conditional write is what prevents oversell.
        if (s.stock > 0) { s.stock--; o.stage = 1; o.at = s.t; }
        else { o.dead = true; }
        continue;
      }

      if (o.stage === 1) {
        if (outage) {
          if (cfg.operator === 'passive') {
            // Retrying a charge without an idempotency key is the classic way
            // to bill somebody twice.
            if (s.rand() < 0.35) {
              s.charges.set(o.key, (s.charges.get(o.key) || 0) + 1);
              if (s.charges.get(o.key) > 1) s.violations.doubleCharge = true;
            }
          }
          continue;                       // competent operator waits it out
        }
        const n = (s.charges.get(o.key) || 0) + 1;
        s.charges.set(o.key, n);
        if (n > 1) s.violations.doubleCharge = true;
        o.charged = true; o.stage = 2; o.at = s.t;
        continue;
      }

      if (o.stage === 2) {
        s.confirmed++;
        if (s.confirmed > STOCK) s.violations.oversell = true;
        o.stage = 3; o.at = s.t;
        continue;
      }

      if (o.stage === 3) { s.receipts++; o.stage = 4; }
    }

    // A passive operator lets charged-but-unconfirmed orders rot: money taken,
    // no goods. A competent one compensates them back out.
    for (const o of s.orders) {
      if (o.dead || o.stage !== 2) continue;
      if (s.t - o.at > 6) {
        if (cfg.operator === 'passive') s.violations.moneyNoGoods = true;
        else { o.stage = 1; o.at = s.t; }     // re-drive rather than abandon
      }
    }
    if (s.lost > 0) s.violations.lost = true;
    // Once nothing is in flight, every confirmed order must have a receipt.
    const inFlight = s.orders.some((o) => !o.dead && o.stage > 0 && o.stage < 4);
    if (!inFlight && s.confirmed > 0) s.violations.fulfil = s.receipts < s.confirmed;

    if (s.orders.length > 260) s.orders.splice(0, s.orders.length - 260);
  }

  function render() {
    const { ctx, w, h } = fitCanvas(canvas, 268);
    ctx.clearRect(0, 0, w, h);

    const padL = 20, padR = 210;
    const colW = (w - padL - padR) / STAGES.length;
    const top = 40, botH = h - top - 26;

    for (let i = 0; i < STAGES.length; i++) {
      const x = padL + i * colW;
      ctx.strokeStyle = p.hairline;
      ctx.strokeRect(x + 0.5, top + 0.5, colW - 10, botH);
      label(ctx, STAGES[i], x + 6, top - 12, p, { size: 8, color: p.accent });
    }

    for (const o of s.orders) {
      if (o.stage >= STAGES.length) continue;
      const x = padL + o.stage * colW + 8 + (o.y * (colW - 26));
      const y = top + 12 + o.y * (botH - 24);
      ctx.fillStyle = o.dead ? p.hairline : (o.charged ? p.accent2 : p.accent);
      ctx.globalAlpha = o.dead ? 0.5 : 0.85;
      ctx.beginPath(); ctx.arc(x, y, 2.6, 0, 7); ctx.fill();
      ctx.globalAlpha = 1;
    }

    // Chaos banner
    const active = Object.entries(s.chaos).filter(([, v]) => v > 0).map(([k]) => k);
    if (active.length) {
      label(ctx, `chaos: ${active.join(' + ')}`, padL, 18, p, { size: 9, color: p.accent2 });
    } else {
      label(ctx, `operator: ${cfg.operator}`, padL, 18, p, { size: 9 });
    }

    // The oracle panel: this is the reward, and it is checked, not judged.
    const ox = w - padR + 18;
    label(ctx, 'invariant oracle', ox, 18, p, { size: 9, color: p.accent });
    const rows = [
      ['no oversell', !s.violations.oversell],
      ['no double-charge', !s.violations.doubleCharge],
      ['no lost orders', !s.violations.lost],
      ['money ⇔ goods', !s.violations.moneyNoGoods],
      ['fulfilment', !s.violations.fulfil],
    ];
    rows.forEach(([name, ok], i) => {
      const y = 44 + i * 22;
      ctx.fillStyle = ok ? p.accent : p.accent2;
      ctx.fillRect(ox, y - 4, 8, 8);
      label(ctx, name, ox + 15, y, p, { size: 8.5, color: ok ? p.muted : p.accent2 });
      label(ctx, ok ? 'hold' : 'violated', w - 22, y, p,
        { size: 8.5, align: 'right', color: ok ? p.muted : p.accent2 });
    });
  }

  function readouts() {
    const el = root.querySelector('[data-readouts]');
    if (!el) return;
    const broken = Object.values(s.violations).filter(Boolean).length;
    el.innerHTML = `
      <div class="stat"><b>${s.stock}</b><span>Inventory left</span></div>
      <div class="stat"><b>${s.confirmed}</b><span>Confirmed</span></div>
      <div class="stat"><b>${s.receipts}</b><span>Receipts</span></div>
      <div class="stat${s.lost ? ' bad' : ''}"><b>${s.lost}</b><span>Lost orders</span></div>
      <div class="stat${broken ? ' bad' : ''}"><b>${broken ? `${broken} broken` : 'all hold'}</b><span>Invariants</span></div>`;
  }

  s = fresh();
  const read = controls(root, (values, key) => {
    cfg = { ...cfg, ...values };
    if (['kill', 'partition', 'outage'].includes(key)) hit(key);
  });
  cfg = { ...cfg, ...read() };

  if (reducedMotion()) {
    for (let i = 0; i < 900; i++) step(1 / 30);
    render(); readouts();
    return;
  }

  // Warm the saga so the opening frame shows orders in flight rather than one
  // lonely dot in the reserve column.
  for (let i = 0; i < 420; i++) step(1 / 30);

  let acc = 0;
  loop(canvas, (dt) => {
    step(Math.min(dt, 0.05) * 1.6);
    render();
    acc += dt;
    if (acc > 0.2) { acc = 0; readouts(); }
  });
  addEventListener('resize', render, { passive: true });
}

// ----------------------------------------------------------------- GRPO -----

function grpo(root, canvas) {
  let p = readPalette();
  onRestyle(() => { p = readPalette(); });

  // Figures the project measured on the GB10.
  const BOOT = 92, SNAP = 230, CLONE16 = 470;
  let cfg = { k: 8 };
  let phase = 0;            // 0 idle, 1 booting, 2 snapshotting, 3 forking, 4 done
  let t = 0;
  let branches = [];
  const rand = rng(77);

  function fork() {
    phase = 1; t = 0;
    branches = Array.from({ length: cfg.k }, (_, i) => ({
      i,
      // Returns differ because the policy differs, not the environment: every
      // branch resumed from one snapshot, so variance here is signal.
      ret: 0.15 + rand() * 0.8,
      y: 0,
    }));
  }

  function step(dt) {
    if (!phase) return;
    t += dt * 1000;
    const cloneMs = CLONE16 * (cfg.k / 16);
    if (phase === 1 && t > BOOT) { phase = 2; t = 0; }
    else if (phase === 2 && t > SNAP) { phase = 3; t = 0; }
    else if (phase === 3 && t > cloneMs) { phase = 4; t = 0; }
  }

  function render() {
    const { ctx, w, h } = fitCanvas(canvas, 260);
    ctx.clearRect(0, 0, w, h);
    const cloneMs = Math.round(CLONE16 * (cfg.k / 16));

    // Timeline of the three costs, to scale against each other.
    const total = BOOT + SNAP + cloneMs;
    const barY = 34, barH = 16, x0 = 22, barW = w - 44;
    let x = x0;
    const segs = [['boot', BOOT], ['snapshot', SNAP], [`clone ×${cfg.k}`, cloneMs]];
    segs.forEach(([name, ms], i) => {
      const bw = (ms / total) * barW;
      const done = phase > i + 1 || phase === 4;
      const doing = phase === i + 1;
      ctx.fillStyle = done || doing ? p.accent : p.hairline;
      ctx.globalAlpha = doing ? 0.55 + 0.45 * Math.sin(t / 90) : 1;
      ctx.fillRect(x, barY, Math.max(1, bw - 2), barH);
      ctx.globalAlpha = 1;
      label(ctx, `${name} ${ms}ms`, x, barY + barH + 13, p, { size: 8 });
      x += bw;
    });
    label(ctx, `one group of ${cfg.k} in ${total} ms`, x0, 18, p, { size: 9, color: p.accent });

    // The fan-out: one snapshot becoming K identical universes.
    const originX = x0 + 40, originY = h - 92;
    ctx.fillStyle = p.accent;
    ctx.fillRect(originX - 5, originY - 5, 10, 10);
    label(ctx, 'snapshot', x0, originY + 22, p, { size: 8 });

    if (phase >= 3) {
      const spread = phase === 3 ? Math.min(1, t / (CLONE16 * (cfg.k / 16))) : 1;
      const mean = branches.reduce((a, b) => a + b.ret, 0) / (branches.length || 1);
      branches.forEach((b, i) => {
        const ty = 84 + (i / Math.max(1, cfg.k - 1)) * (h - 150);
        const tx = originX + 150 + b.ret * (w - originX - 260);
        const cx = originX + (tx - originX) * spread;
        const cy = originY + (ty - originY) * spread;
        ctx.strokeStyle = p.hairline;
        ctx.beginPath(); ctx.moveTo(originX, originY);
        ctx.quadraticCurveTo(originX + 60, cy, cx, cy); ctx.stroke();
        // Advantage is relative to the group, which is the whole trick.
        const adv = b.ret - mean;
        ctx.fillStyle = adv >= 0 ? p.accent : p.accent2;
        ctx.beginPath(); ctx.arc(cx, cy, 4, 0, 7); ctx.fill();
        if (spread > 0.98) {
          label(ctx, `${adv >= 0 ? '+' : ''}${adv.toFixed(2)}`, cx + 10, cy, p,
            { size: 8, color: adv >= 0 ? p.accent : p.accent2 });
        }
      });
      if (spread > 0.98) {
        label(ctx, 'group-relative advantage', w - 22, 66, p, { size: 8.5, align: 'right', color: p.accent });
      }
    } else {
      label(ctx, 'press "snapshot and fork"', originX + 60, originY, p, { size: 9 });
    }
  }

  const read = controls(root, (values, key) => {
    cfg = { ...cfg, ...values };
    if (key === 'fork') fork();
    if (key === 'k' && phase === 4) fork();
    render();
  });
  cfg = { ...cfg, ...read() };

  // Open on the completed fan-out rather than an empty stage with a prompt:
  // the still frame has to carry the idea on its own. Pressing the button
  // replays the animation from the boot.
  fork();
  phase = 4;
  if (reducedMotion()) { render(); return; }
  loop(canvas, (dt) => { step(dt); render(); });
  addEventListener('resize', render, { passive: true });
}

export const scenes = { saga, grpo };
