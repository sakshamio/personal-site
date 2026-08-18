// A small but genuinely coupled cluster simulator.
//
// The project this illustrates runs seven engines against each other, and the
// interesting behaviour is entirely in the coupling: a scheduler that ignores
// topology spreads a job across racks, which raises its collective time, which
// keeps nodes busy longer, which raises rack inlet temperature, which throttles
// the clock, which makes the job later still. None of that shows up if you
// model the scheduler alone.
//
// This module is pure -- no DOM, no canvas -- so it can be run headless and
// checked. `step(state, dt)` advances every engine once.

export const POLICIES = ['fcfs', 'easy', 'fairshare', 'topology'];
export const ACCOUNTS = ['physics', 'genomics', 'weather'];

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

export function rng(seed = 1) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const DEFAULTS = {
  racks: 8,
  perRack: 16,
  policy: 'easy',
  load: 6,              // arrival pressure, 1..10
  commFrac: 0.35,       // share of runtime spent in collectives
  ckptInterval: 90,     // seconds of progress between checkpoints; 0 disables
  ckptCost: 14,         // seconds of I/O per checkpoint at full bandwidth
  mtbf: 90000,          // per-node mean time between failures, seconds
  failures: false,
  cracOn: true,
  ambient: 22,
  jobScale: 1,          // multiplies job length; the resilience scene runs long jobs
  seed: 20260817,
};

// ------------------------------------------------------------------ build ---

export function createCluster(cfg = {}) {
  const c = { ...DEFAULTS, ...cfg };
  const n = c.racks * c.perRack;
  const nodes = Array.from({ length: n }, (_, i) => ({
    id: i,
    rack: Math.floor(i / c.perRack),
    job: null,
    temp: c.ambient + 4,
    throttle: 1,
    dead: 0,            // seconds remaining of downtime
    slowNic: false,
  }));
  return {
    cfg: c,
    rand: rng(c.seed),
    clock: 0,
    nextId: 1,
    arriveIn: 0,
    nodes,
    queue: [],
    running: [],
    done: [],
    reservation: null,
    // Fair-share memory: decayed core-seconds consumed per account.
    usage: Object.fromEntries(ACCOUNTS.map((a) => [a, 0])),
    events: [],         // recent notable happenings, newest first
    stats: {
      busyIntegral: 0, timeIntegral: 0,
      waitTotal: 0, waitCount: 0,
      slowdownTotal: 0, slowdownCount: 0,
      lostWork: 0, ckptWork: 0, usefulWork: 0,
      failures: 0, throttledSeconds: 0,
    },
  };
}

function note(s, text) {
  s.events.unshift({ t: s.clock, text });
  if (s.events.length > 6) s.events.pop();
}

// ------------------------------------------------------------- 1. workload --
// Jobs arrive with a shape, a communication intensity and an account. The
// walltime *estimate* is deliberately sloppier than the truth, because backfill
// depends on estimates and users overestimate.

function workload(s, dt) {
  const c = s.cfg;
  s.arriveIn -= dt;
  if (s.arriveIn > 0) return;
  // Chosen so the load slider actually spans the interesting range: at the low
  // end demand sits under capacity and the queue drains (where scheduling
  // barely matters), at the high end it is badly oversubscribed (where it is
  // the only thing that matters). The old spacing was oversubscribed at every
  // setting, so the slider only ever changed how bad it was.
  s.arriveIn = 42 - c.load * 3.4;

  const r = s.rand();
  // A realistic mix: many small jobs, a few very wide ones.
  const wide = r > 0.86;
  const nodes = wide
    ? Math.round(c.perRack * (2 + s.rand() * 3))
    : Math.max(1, Math.round(1 + s.rand() ** 2 * c.perRack * 1.4));

  const work = (60 + s.rand() * 320) * c.jobScale;   // seconds of useful compute
  s.queue.push({
    id: s.nextId++,
    nodes: Math.min(nodes, c.racks * c.perRack),
    work,
    done: 0,
    // Users pad their estimates; EASY backfill has to live with that.
    estimate: work * (1.15 + s.rand() * 0.9),
    commFrac: clamp(c.commFrac * (0.5 + s.rand()), 0, 0.9),
    account: ACCOUNTS[Math.floor(s.rand() * ACCOUNTS.length)],
    arrived: s.clock,
    started: null,
    sinceCkpt: 0,
    ckptRemaining: 0,
    restarts: 0,
    placement: null,
  });
}

// ------------------------------------------------------------ 2. scheduler --

const freeNodes = (s) => s.nodes.filter((n) => !n.job && n.dead <= 0);

// Group free capacity by rack so a topology-aware policy can pack tightly.
function placeNodes(s, job, topoAware) {
  const free = freeNodes(s);
  if (free.length < job.nodes) return null;

  if (!topoAware) {
    // A locality-blind scheduler hands out whatever is free, and what is free
    // after a few hours of churn is scattered. Taking free nodes in id order
    // instead would be accidentally perfect packing -- ids are rack-ordered --
    // and topology-awareness would appear to do nothing at all.
    const byRackRR = new Map();
    for (const n of free) {
      if (!byRackRR.has(n.rack)) byRackRR.set(n.rack, []);
      byRackRR.get(n.rack).push(n);
    }
    const lists = [...byRackRR.values()];
    const out = [];
    for (let i = 0; out.length < job.nodes; i++) {
      const l = lists[i % lists.length];
      if (l.length) out.push(l.shift().id);
      if (lists.every((x) => x.length === 0)) break;
    }
    return out.length >= job.nodes ? out : null;
  }

  const byRack = new Map();
  for (const n of free) {
    if (!byRack.has(n.rack)) byRack.set(n.rack, []);
    byRack.get(n.rack).push(n);
  }
  // Fill the fullest racks first: fewer racks touched means cheaper collectives.
  const racks = [...byRack.entries()].sort((a, b) => b[1].length - a[1].length);
  const out = [];
  for (const [, list] of racks) {
    for (const n of list) {
      if (out.length >= job.nodes) break;
      out.push(n.id);
    }
    if (out.length >= job.nodes) break;
  }
  return out.length >= job.nodes ? out : null;
}

function start(s, job, topoAware) {
  const ids = placeNodes(s, job, topoAware);
  if (!ids) return false;
  for (const id of ids) s.nodes[id].job = job.id;
  job.placement = ids;
  job.started = s.clock;
  s.running.push(job);
  s.stats.waitTotal += s.clock - job.arrived;
  s.stats.waitCount++;
  return true;
}

// When the head job cannot run, find when it could, and hold that instant.
function reservationTime(s, head) {
  const ends = s.running
    .map((j) => ({ n: j.nodes, at: s.clock + Math.max(0, (j.work - j.done)) }))
    .sort((a, b) => a.at - b.at);
  let free = freeNodes(s).length;
  for (const e of ends) {
    free += e.n;
    if (free >= head.nodes) return e.at;
  }
  return s.clock + 1e6;
}

function scheduler(s) {
  const c = s.cfg;
  const topoAware = c.policy === 'topology';

  if (c.policy === 'fairshare') {
    // Sort by how little of the machine each account has used lately. The
    // decay in the compute engine is what keeps this from being "ever used".
    s.queue.sort((a, b) => (s.usage[a.account] - s.usage[b.account]));
  }

  while (s.queue.length && start(s, s.queue[0], topoAware)) s.queue.shift();
  s.reservation = null;
  if (!s.queue.length || c.policy === 'fcfs') return;

  const head = s.queue[0];
  const resAt = reservationTime(s, head);
  s.reservation = { job: head.id, at: resAt, nodes: head.nodes };

  // Backfill, for every policy except plain FCFS. A job may start early only
  // if its *estimate* says it finishes before the reservation -- which is why
  // padded estimates cost utilisation.
  for (let i = 1; i < s.queue.length; i++) {
    const j = s.queue[i];
    if (s.clock + j.estimate > resAt) continue;
    if (start(s, j, topoAware)) { s.queue.splice(i, 1); i--; }
  }
}

// -------------------------------------------------------------- 3. fabric ---
// Collectives cost more the more racks a job is spread across, and more again
// when everybody is crossing the spine at once. This is the engine that makes
// topology-awareness pay.

function fabric(s) {
  const c = s.cfg;
  let spineDemand = 0;
  for (const j of s.running) {
    j.racks = new Set(j.placement.map((id) => s.nodes[id].rack)).size;
    // Only inter-rack traffic touches the spine.
    j.spine = j.racks > 1 ? j.nodes * j.commFrac * (j.racks - 1) / j.racks : 0;
    spineDemand += j.spine;
  }
  const capacity = c.racks * c.perRack * 0.55;
  const oversub = Math.max(1, spineDemand / capacity);
  s.spineLoad = spineDemand / capacity;

  for (const j of s.running) {
    const spread = 1 + 0.16 * (j.racks - 1);        // hops cost latency
    const slowNic = j.placement.some((id) => s.nodes[id].slowNic) ? 1.6 : 1;
    // A collective runs at the speed of its slowest participant, so one bad
    // NIC taxes the whole job -- the classic straggler.
    j.commEff = 1 / (spread * oversub * slowNic);
    j.rate = (1 - j.commFrac) + j.commFrac * j.commEff;
  }
}

// ------------------------------------------------------------- 4. compute ---

function compute(s, dt) {
  const st = s.stats;
  for (const j of s.running) {
    const nodes = j.placement.map((id) => s.nodes[id]);
    // The job runs at the pace of its slowest node.
    const throttle = nodes.reduce((m, n) => Math.min(m, n.throttle), 1);
    j.throttle = throttle;
    if (j.ckptRemaining > 0) continue;             // checkpointing, not computing
    const adv = dt * j.rate * throttle;
    j.done += adv;
    j.sinceCkpt += adv;
    st.usefulWork += adv * j.nodes;
    s.usage[j.account] += adv * j.nodes;
  }
  // Fair-share memory decays, or an account that ran a big job in hour one
  // would be penalised forever.
  for (const a of ACCOUNTS) s.usage[a] *= Math.exp(-dt / 600);
}

// ------------------------------------------------------------- 5. storage ---
// Checkpoints contend for one shared bandwidth pool: the more jobs writing at
// once, the longer each one takes.

function storage(s, dt) {
  const c = s.cfg;
  if (!c.ckptInterval) return;
  const writers = s.running.filter((j) => j.ckptRemaining > 0);
  const share = writers.length ? 1 / writers.length : 1;

  for (const j of s.running) {
    if (j.ckptRemaining > 0) {
      j.ckptRemaining -= dt * share;
      s.stats.ckptWork += dt * j.nodes;
      if (j.ckptRemaining <= 0) { j.ckptRemaining = 0; j.safe = j.done; }
      continue;
    }
    if (j.sinceCkpt >= c.ckptInterval) {
      j.sinceCkpt = 0;
      // Wider jobs write more state.
      j.ckptRemaining = c.ckptCost * (0.5 + j.nodes / (c.racks * c.perRack));
    }
  }
}

// ------------------------------------------------------------- 6. thermal ---

function thermal(s, dt) {
  const c = s.cfg;
  // Per-rack load drives inlet temperature; the CRAC removes heat.
  const rackLoad = new Array(c.racks).fill(0);
  for (const n of s.nodes) if (n.job !== null) rackLoad[n.rack]++;

  const cooling = c.cracOn ? 0.055 : 0.008;
  for (const n of s.nodes) {
    const load = rackLoad[n.rack] / c.perRack;
    const heat = (n.job !== null ? 0.9 : 0.12) + load * 0.55;
    n.temp += (heat * 1.9 - cooling * (n.temp - c.ambient)) * dt;
    n.temp = clamp(n.temp, c.ambient, 120);
    // Silicon throttles above its junction limit rather than failing.
    n.throttle = n.temp > 78 ? clamp(1 - (n.temp - 78) / 42, 0.5, 1) : 1;
    if (n.throttle < 1 && n.job !== null) s.stats.throttledSeconds += dt;
  }
}

// ------------------------------------------------------------- 7. failure ---

function failure(s, dt) {
  const c = s.cfg;
  for (const n of s.nodes) {
    if (n.dead > 0) {
      n.dead -= dt;
      if (n.dead <= 0) { n.dead = 0; n.temp = c.ambient + 4; }
      continue;
    }
    if (!c.failures) continue;

    // Hazard rises steeply with temperature: hot parts die sooner.
    const heatFactor = n.temp > 82 ? 1 + (n.temp - 82) / 12 : 1;
    if (s.rand() < (dt / c.mtbf) * heatFactor) {
      const roll = s.rand();
      if (roll < 0.16) {
        // A slow NIC does not stop anything -- it just taxes every collective
        // the node takes part in, which is far harder to notice.
        n.slowNic = true;
        note(s, `node ${n.id} degraded: slow NIC`);
        continue;
      }
      n.dead = 25 + s.rand() * 45;
      s.stats.failures++;
      const jid = n.job;
      if (jid !== null) {
        const j = s.running.find((x) => x.id === jid);
        if (j) killJob(s, j, 'node failure');
      } else {
        note(s, `node ${n.id} failed while idle`);
      }
    }
  }
}

function killJob(s, j, why) {
  for (const id of j.placement) if (s.nodes[id].job === j.id) s.nodes[id].job = null;
  s.running.splice(s.running.indexOf(j), 1);
  // Work since the last checkpoint is gone. With checkpointing off, that is
  // everything -- which is the entire argument for checkpointing.
  const safe = j.safe ?? 0;
  s.stats.lostWork += (j.done - safe) * j.nodes;
  note(s, `job ${j.id} restarted (${why}), lost ${Math.round(j.done - safe)}s`);
  j.done = safe;
  j.sinceCkpt = 0;
  j.ckptRemaining = 0;
  j.placement = null;
  j.started = null;
  j.restarts++;
  s.queue.unshift(j);
}

// -------------------------------------------------------------- retire -----

function retire(s) {
  for (let i = s.running.length - 1; i >= 0; i--) {
    const j = s.running[i];
    if (j.done < j.work) continue;
    for (const id of j.placement) if (s.nodes[id].job === j.id) s.nodes[id].job = null;
    s.running.splice(i, 1);
    const turnaround = s.clock - j.arrived;
    // BOUNDED slowdown, the standard correction. Plain turnaround/runtime lets
    // very short jobs dominate the mean: a 5s job that waits 30s scores 7, a
    // 500s job that waits 300s scores 1.6. Backfill completes far more short
    // jobs, so it can look *worse* on unbounded slowdown while being better on
    // every measure that matters. Flooring the denominator removes that
    // selection effect.
    const FLOOR = 60;
    s.stats.slowdownTotal += turnaround / Math.max(FLOOR, j.work);
    s.stats.slowdownCount++;
    j.finished = s.clock;
    s.done.push(j);
    if (s.done.length > 240) s.done.shift();
  }
}

// ---------------------------------------------------------------- step -----

export function step(s, dt) {
  s.clock += dt;
  workload(s, dt);
  scheduler(s);
  fabric(s);
  compute(s, dt);
  storage(s, dt);
  thermal(s, dt);
  failure(s, dt);
  retire(s);

  const busy = s.nodes.reduce((a, n) => a + (n.job !== null ? 1 : 0), 0);
  s.stats.busyIntegral += busy * dt;
  s.stats.timeIntegral += s.nodes.length * dt;
  return s;
}

export function metrics(s) {
  const st = s.stats;
  return {
    utilisation: st.timeIntegral ? st.busyIntegral / st.timeIntegral : 0,
    meanWait: st.waitCount ? st.waitTotal / st.waitCount : 0,
    slowdown: st.slowdownCount ? st.slowdownTotal / st.slowdownCount : 0,
    completed: st.slowdownCount,
    failures: st.failures,
    // Fraction of all node-seconds that went to work later thrown away.
    lostFrac: st.usefulWork ? st.lostWork / (st.usefulWork + st.lostWork) : 0,
    ckptFrac: st.usefulWork ? st.ckptWork / (st.usefulWork + st.ckptWork) : 0,
    queued: s.queue.length,
    running: s.running.length,
    spineLoad: s.spineLoad ?? 0,
    meanTemp: s.nodes.reduce((a, n) => a + n.temp, 0) / s.nodes.length,
    hot: s.nodes.filter((n) => n.throttle < 1).length,
    downNodes: s.nodes.filter((n) => n.dead > 0).length,
  };
}
