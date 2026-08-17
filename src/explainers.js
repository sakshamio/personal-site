// Copy and control definitions for the four project explainers.
//
// An important line runs through all of this. Every *figure* quoted here comes
// from the project it describes; every *simulation* on the page is a live
// illustration of the mechanism, running in your browser at a scale that fits
// there. The two are labelled differently on the page and must never be
// conflated -- an illustration that reproduced a headline number by construction
// would be a lie about what was measured.

export const EXPLAINERS = {
  'hpc-sim': {
    kicker: 'Explainer 01',
    title: 'Scheduling a cluster',
    lede: `A cluster is never fully busy. Jobs ask for a shape — so many nodes, for so long — and the scheduler has to fit those shapes into a machine that is already half full. The gaps it leaves are the whole problem, and backfill is the classic answer.`,
    scenes: [
      {
        id: 'sched',
        title: 'FCFS against EASY-backfill',
        caption: `Both queues below get the identical job stream. First-come-first-served runs them in order: when the head of the queue is too wide to fit, everything behind it waits and the idle nodes stay idle. EASY-backfill lets a smaller job jump ahead <em>provided it cannot delay the reservation the head job already holds</em> — the guarantee that makes it safe. Watch the holes fill.`,
        controls: [
          { type: 'range', key: 'load', label: 'Arrival rate', min: 1, max: 10, step: 1, value: 6 },
          { type: 'range', key: 'width', label: 'Job width spread', min: 1, max: 10, step: 1, value: 6 },
          { type: 'checkbox', key: 'failures', label: 'Inject failures', value: false },
          { type: 'button', key: 'reset', label: 'Restart' },
        ],
        note: `Utilisation and mean wait are computed over the run you are watching. The real conductor models seven coupled engines — fabric contention, storage bandwidth, rack thermals and an MTBF failure process — and is calibrated against Astra-sim; this is only the scheduling layer.`,
      },
    ],
  },

  'immortal-daemon': {
    kicker: 'Explainer 02',
    title: 'A reward you cannot fake',
    lede: `Most agent benchmarks ask a model to grade the transcript. This one reconstructs the ledger. A checkout saga runs under escalating chaos, and afterwards an oracle asserts properties a payments system may never violate — so an agent that serves fast garbage fails, however plausible it looked.`,
    scenes: [
      {
        id: 'saga',
        title: 'The saga under chaos',
        caption: `Every dot is an order moving through <em>reserve → charge → confirm → fulfil</em>. Break things with the chaos controls and watch the invariant panel: a passive operator lets violations accumulate, while a competent one restarts, drains and compensates. The invariants are checked against reconstructed state, not against what the service claims happened.`,
        controls: [
          { type: 'select', key: 'operator', label: 'Operator', value: 'competent',
            options: [['competent', 'Competent'], ['passive', 'Passive']] },
          { type: 'range', key: 'rate', label: 'Order rate', min: 1, max: 10, step: 1, value: 5 },
          { type: 'button', key: 'kill', label: 'Kill process' },
          { type: 'button', key: 'partition', label: 'Partition network' },
          { type: 'button', key: 'outage', label: 'Payment outage' },
        ],
        note: `The five invariants are the ones the real oracle asserts: no oversell, no double-charge, no lost orders, no money without goods, and fulfilment recovery once the queue drains.`,
      },
      {
        id: 'grpo',
        title: 'Why microVMs make the group cheap',
        caption: `GRPO needs a <em>group</em> of rollouts from one state to compute a relative advantage. Snapshot the running application and its emulated cloud, then fork the snapshot: every branch starts bit-identical, so the spread in returns is caused by the policy rather than by environment variance. Press fork.`,
        controls: [
          { type: 'range', key: 'k', label: 'Group size K', min: 4, max: 16, step: 1, value: 8 },
          { type: 'button', key: 'fork', label: 'Snapshot and fork' },
        ],
        note: `Measured on the GB10: microVM boot ~92 ms, snapshot ~230 ms, and a group of 16 forks in ~470 ms amortised — negligible against a multi-second chaos episode. The timings shown animate those figures.`,
      },
    ],
  },

  modernbert: {
    kicker: 'Explainer 03',
    title: 'Vectors that truncate',
    lede: `A Matryoshka embedding is trained so that its first 64 dimensions are already a usable vector, and its first 128, and its first 256 — each prefix a complete representation rather than a fragment. One model then serves a cheap coarse index and an exact rerank without retraining or distillation.`,
    scenes: [
      {
        id: 'matryoshka',
        title: 'What nesting actually means',
        caption: `On the left, an ordinary embedding: cut it short and you have destroyed it, because no prefix was ever asked to stand alone. On the right, a Matryoshka objective applies the loss at every nested width at once, so information sorts itself coarse-to-fine along the axis. Drag the dimension slider and watch which one survives the cut.`,
        controls: [
          { type: 'range', key: 'dims', label: 'Dimensions kept', min: 16, max: 768, step: 16, value: 768 },
        ],
        note: `A schematic of the training objective, not a measurement. Stage-1 pretraining is still running and the project makes no quality claims yet — so there are deliberately no retrieval scores on this page.`,
      },
      {
        id: 'budget',
        title: 'The training budget, to scale',
        caption: `The numbers this project is actually committed to. 124 GB of deduplicated text becomes 25.79B tokens; training runs 271,000 steps to 71B tokens, which is 2.76 epochs over the corpus and 475 tokens per parameter. Scrub the schedule to see where a given step lands.`,
        controls: [
          { type: 'range', key: 'step', label: 'Step', min: 0, max: 271000, step: 1000, value: 271000 },
        ],
        note: `Figures from the project README: 149.7M parameters at ModernBERT-base geometry from random init, 50,368-token vocabulary, ~28,400 tok/s in bf16 with sparse prediction and full torch.compile.`,
      },
    ],
  },

  populace: {
    kicker: 'Explainer 04',
    title: 'The tipping point',
    lede: `Peer ties and ranked feeds are not the same channel. A chronological feed shows a fair sample of what is circulating; a feed ranked by predicted engagement over-samples the tail. That single difference moves a threshold, and the threshold is where the outcome is decided.`,
    scenes: [
      {
        id: 'amplify',
        title: 'What amplification does to the tail',
        caption: `A story circulating among a fraction <em>e</em> of users occupies a share of feed slots equal to <em>e</em> under a fair feed, and <em>e<sup>1/(1+A)</sup></em> under ranking. The limits are the interesting part: as <em>e</em> → 1 every curve meets, because a feed cannot over-represent something everybody already posts. Amplification helps the obscure, not the universal.`,
        controls: [
          { type: 'range', key: 'amplify', label: 'Amplification A', min: 0, max: 5, step: 0.1, value: 3.4 },
        ],
        note: `At A = 3.4 the exponent is 0.23, so a story circulating among 0.1% of users takes 21% of feed slots — the figure the project quotes.`,
      },
      {
        id: 'cascade',
        title: 'Seed a population and watch',
        caption: `A population on a social graph, seeded at random and left to run, with the ranked-feed channel switchable. Below the new threshold platforms barely matter; above the old one they are irrelevant; in between they decide it. Move the seed slider slowly through the middle and toggle platforms.`,
        controls: [
          { type: 'range', key: 'seed', label: 'Seeded %', min: 0.1, max: 3, step: 0.1, value: 1.2 },
          { type: 'checkbox', key: 'platforms', label: 'Platforms', value: true },
          { type: 'button', key: 'run', label: 'Run again' },
        ],
        note: `A live illustration on a few thousand agents. Measured over 60k personas in the real engine, scattered seeding gave: 0.4% seeded → 0.46% reached without platforms and 0.53% with; 1.2% → 4.12% against 99.91%; 1.6% → 99.76% against 99.94%. Feed confirmations are discounted as 0.9·√shown, capped at 4, because content selected by one ranking function out of one pool is correlated — without that discount every story became a global cascade and the tipping point disappeared.`,
      },
    ],
  },
};

export const explainerFor = (id) => EXPLAINERS[id] || null;
