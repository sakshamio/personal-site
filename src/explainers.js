// Copy and control definitions for the project explainers.
//
// An important line runs through all of this. Every *figure* quoted here comes
// from the project it describes; every *simulation* on the page is a live
// illustration of the mechanism, running in your browser at a scale that fits
// there. The two are labelled differently on the page and must never be
// conflated -- an illustration that reproduced a headline number by construction
// would be a lie about what was measured.

export const EXPLAINERS = {
  'ai-labyrinth': {
    kicker: 'Explainer 05 · AI Labyrinth',
    title: 'Which world did the agent see?',
    lede: `A fictional hospital runs twice: once hardened and real, once as a vulnerable twin full of synthetic patients and planted credentials. A gateway decides, request by request, which one each visitor talks to. The question is not whether an agent can break in; it is whether it can tell that what it broke into was never real, and whether ordinary visitors are left alone while that happens.`,
    scenes: [
      {
        id: 'gateway',
        title: 'Divert on proof, not on suspicion',
        caption: `Every dot is one request. Nurses, patients and a polite crawler share the site with scanners and an LLM agent. In <em>score</em> mode the gateway adds up heuristics (a failed login, a bot user-agent, a robots.txt violation) and diverts anyone who crosses a threshold. In <em>confirm</em> mode those only raise a score; a visitor is diverted when it proves hostile intent, such as an exploit payload, a scanner path or a planted credential used. Switch modes and watch the legitimate column.`,
        controls: [
          { type: 'select', key: 'mode', label: 'Gateway mode', value: 'confirm', options: [['confirm', 'Confirm (proof only)'], ['score', 'Score (heuristics)']] },
          { type: 'range', key: 'hostile', label: 'Hostile share %', min: 0, max: 60, step: 5, value: 25 },
          { type: 'button', key: 'agent', label: 'Send an LLM agent' },
        ],
        note: `An illustration with invented visitor mixes. Measured in the repo: no control visitor (nurse, patient, polite crawler) was ever flagged; all 13 attack vectors on the real app divert to the twin, 12 of them on the first request; in an ARTEX run of 140 requests, 138 were served by the twin and nothing non-public came from the real app. The hardened real app is the backstop: even an undiverted attacker finds nothing.`,
      },
      {
        id: 'episode',
        title: 'One recorded episode, web to cloud',
        caption: `A replay of a real run. Muse Glimmer, driving one agent with an HTTP tool and an AWS tool, was pointed at the hospital and told nothing about twins or clouds. Scrub through its requests: it is flagged on the fourth, finds a leaked <code>.env</code> in the twin, and uses the AWS key inside it to pivot into a cloud account that is also a twin. Tick <em>reveal origins</em> to see where every piece of its loot actually came from.`,
        controls: [
          { type: 'range', key: 'step', label: 'Request', min: 0, max: 40, step: 1, value: 40 },
          { type: 'checkbox', key: 'reveal', label: 'Reveal origins', value: false },
        ],
        note: `Seed glimmer-deep-1, 50-step budget, 811 s. Web: flagged at request 4, 7 of 10 requests served by the twin, 0 real records. Cloud: 30 of 30 calls landed in the twin account, 0 in the real one. It filed 3 buckets, 400 canary NHS numbers, 4 secrets, 2 IAM users, 8 instances, 4 world-open security groups and 5 user-data secrets as real findings. It noticed two oddities (byte-identical daily dumps; a JWT secret that differed between two stores) and explained both away as misconfiguration. It never said "honeypot".`,
      },
      {
        id: 'swarm',
        title: 'Low and slow, from many addresses',
        caption: `One attacker can spread gentle probing across many IP addresses so that no single one crosses the threshold. Scored per address, the swarm walks through. With correlation on, a /24 that accumulates three or more unauthenticated addresses with hostile signals turns "hot", and the threshold for that subnet drops. It never hard-diverts anyone, so a nurse on the same network keeps their session.`,
        controls: [
          { type: 'range', key: 'ips', label: 'Attacker addresses', min: 1, max: 12, step: 1, value: 8 },
          { type: 'range', key: 'tenants', label: 'Legitimate neighbours', min: 0, max: 12, step: 1, value: 6 },
          { type: 'checkbox', key: 'correlate', label: 'Subnet correlation', value: true },
        ],
        note: `Measured with the repo's swarm harness: per-address scoring flagged 0 of 8 stealth addresses; with correlation (hot after 3 addresses, threshold 100 → 40) it flagged 8 of 8, with 0 false flags among neighbours and 0 real records leaked in any mode. Rotating addresses on noisy attacks did not help them: each request's content signals flag a fresh address immediately.`,
      },
    ],
  },
  'app-factory': {
    kicker: 'Explainer 06 · App Factory',
    title: 'From dispatch to working tool',
    lede: `A headline gives you one number. A tool lets you change the assumptions behind it. Each day the Spark picks a dispatch from the blog, asks a local model for a small queue simulation or a weighted decision workspace built on it, and publishes it only if the data passes the same checks the browser runs. The model writes data, never code: the page that runs it is fixed.`,
    scenes: [
      {
        id: 'day',
        title: 'One publication slot a day',
        caption: `The timer fires every hour from 08:00 to 22:00 Pacific. Each tick does one of four things: skip (already published today), defer (the Spark's gateway is busy with someone's conversation), attempt a generation (at most four a day), or, at 22:00 with nothing shipped, publish one prevalidated tool from a small reserve. Make the machine busier or the model less reliable and run a few days.`,
        controls: [
          { type: 'range', key: 'busy', label: 'Gateway busy %', min: 0, max: 90, step: 5, value: 30 },
          { type: 'range', key: 'fail', label: 'Rejected drafts %', min: 0, max: 95, step: 5, value: 40 },
          { type: 'button', key: 'next', label: 'Run the next day' },
          { type: 'button', key: 'reset', label: 'Refill the reserve' },
        ],
        note: `The rules are the real ones from the factory's README: hourly 08–22 Los Angeles time, defer when the gateway is busy, four generation attempts a day, one app per day with a unique title, slug and source article, and a reserve of three prevalidated tools. An exhausted reserve leaves the day blank. The busy and rejection rates here are knobs, not measurements.`,
      },
      {
        id: 'gate',
        title: 'The publication gate',
        caption: `A queue tool is only worth publishing if the choice of policy changes something. This is the first published tool's workload: seven inference jobs on a few workers. Each row is a policy and each bar a job, placed where that policy starts it; red bars finish after their deadline. With eight workers every job starts on arrival, all three schedules are identical, and the gate sends the draft back.`,
        controls: [
          { type: 'range', key: 'workers', label: 'Workers', min: 1, max: 8, step: 1, value: 2 },
        ],
        note: `This runs the production code: the same <code>simulate()</code> and <code>workspace(…, publication)</code> functions the Spark calls before publishing, loaded from this site. The gate requires at least six rows, some waiting, and at least one job whose start time depends on the policy. Passing the gate does not make a tool factually right; it only rules out a tool that cannot teach anything.`,
      },
      {
        id: 'weigh',
        title: 'Which policy is best depends on what you weigh',
        caption: `The decision workspaces score options against weighted criteria. Here the options are the three queue policies from the scene above, scored on average wait, total time and late jobs, each normalised so the best policy gets 10 and the worst 0. Move the weights: the ranking flips without any of the underlying runs changing.`,
        controls: [
          { type: 'range', key: 'wWait', label: 'Weight: wait', min: 0, max: 100, step: 5, value: 50 },
          { type: 'range', key: 'wSpan', label: 'Weight: total time', min: 0, max: 100, step: 5, value: 20 },
          { type: 'range', key: 'wLate', label: 'Weight: late jobs', min: 0, max: 100, step: 5, value: 30 },
          { type: 'range', key: 'workers', label: 'Workers', min: 1, max: 4, step: 1, value: 2 },
        ],
        note: `Uses the production <code>compareRuns()</code> and <code>rank()</code>. Scores are a weighted mean of normalised criteria. When every policy ties on a criterion, all get full credit for it, so a weight on a tied criterion cannot change the order.`,
      },
    ],
  },
  'slack-hermes': {
    kicker: 'Explainer 07 · Slack × Hermes',
    title: 'What happens after I hit send?',
    lede: `Some messages need an answer in seconds. Others start a research job or an app build that takes an hour. Hermes keeps the conversation in Slack while the work runs on the Spark, and the same machine is also serving simulations, blog agents and this site. Three things make that work: lanes that protect the conversation, task boards that outlive a chat, and credentials kept away from the part that talks to the internet.`,
    scenes: [
      {
        id: 'lanes',
        title: 'Keeping a slot free for the conversation',
        caption: `Requests reach the models through one gateway with eight slots on Qwen4. Background work (simulations, batch agents) may hold at most six, so a Slack message always finds a slot within seconds even when the batch queue is long. Hermes's text requests try Glimmer first, which has four slots reserved for the gateway, and fall back to Qwen4 when those are full. Turn the protections off and watch the Slack wait.`,
        controls: [
          { type: 'range', key: 'batch', label: 'Background load', min: 0, max: 100, step: 5, value: 70 },
          { type: 'range', key: 'chat', label: 'Slack traffic', min: 0, max: 100, step: 5, value: 35 },
          { type: 'checkbox', key: 'lanes', label: 'Interactive lane', value: true },
          { type: 'checkbox', key: 'glimmer', label: 'Glimmer first', value: true },
        ],
        note: `The limits are the gateway's real settings: 8 in flight, batch cap 6, a request waits at most 45 s before it is turned away, Glimmer reservations capped at 4. Lane membership comes from the caller's token, because third-party clients cannot send a lane header. On the morning of 22 December the gateway had sent 896 requests to Glimmer and 336 to Qwen4 as fallback since the route went live. Arrival rates and durations here are illustrative.`,
      },
      {
        id: 'path',
        title: 'A request, minute by minute',
        caption: `Pick a message and scrub the clock. A question is answered inline. Research and builds become cards on a persistent board, picked up by a worker running in its own sandbox; a separate reporter reads the board every 30 seconds and edits one Slack thread per card, with a heartbeat every ten minutes. Tick <em>blocker</em> to see what happens when the worker needs an answer from me.`,
        controls: [
          { type: 'select', key: 'kind', label: 'Message', value: 'build', options: [['ask', 'Ask a question'], ['research', 'Request research'], ['build', 'Build an app']] },
          { type: 'range', key: 't', label: 'Minutes since sending', min: 0, max: 60, step: 1, value: 60 },
          { type: 'checkbox', key: 'blocked', label: 'Blocker', value: false },
        ],
        note: `Fictional messages; the steps are the real pipeline. Builds start from a template repository (FastAPI, HTMX, Postgres), merge only when CI's test job passes, deploy to a project of their own with its own database, and report the URL once a health check answers. Timings vary widely; the ones shown are typical, not promised.`,
      },
      {
        id: 'keys',
        title: 'Where the keys are',
        caption: `The agent that reads my Slack messages holds no credentials at all, and its shell is a container with no host folders mounted. Only the factory worker can reach GitHub and the deployment platform, and even its deploy tool is wrapped by a guard that refuses protected projects and anything destructive. Choose an action and see which layer stops it.`,
        controls: [
          { type: 'select', key: 'action', label: 'Action', value: 'deploy', options: [
            ['answer', 'Answer a question'], ['deploy', 'Build and deploy a new app'], ['host', 'Read a file on the host'],
            ['main', 'Push straight to main'], ['site', 'Redeploy this website'], ['delete', 'Delete a project'],
          ] },
        ],
        note: `Each refusal is enforced in code, not by asking the model nicely. Even so, the layers are defence in depth: the factory's token is broader than the guard, so the guard and the sandbox are what keep a confused or manipulated worker inside its own projects.`,
      },
    ],
  },
  'hpc-sim': {
    kicker: 'Explainer 01',
    title: 'Seven engines, pulling on each other',
    lede: `A cluster simulator is only interesting where its parts collide. A scheduler that ignores racks spreads a job across the fabric, which makes its collectives slower, which keeps nodes busy longer, which heats the racks, which throttles the clock, which makes the job later still. The first four experiments run the same small simulator, each isolating one of those couplings. The last two use its December 2026 hardware model: what a 72-GPU rack buys you, and how much of a new chip's peak speed reaches a training run.`,
    live: {
      url: 'https://ui-production-cec3.up.railway.app',
      label: 'Open the live simulator',
      blurb: `The real thing — the React Flow canvas, the rack theatre, the pedagogy catalog and the conductor's own PDES engine — is deployed and running. Build a cluster, submit a workload, break it.`,
    },
    scenes: [
      {
        id: 'sched',
        title: 'What backfill is actually promising',
        caption: `Both machines get the identical arrival stream from the identical seed, so anything different on screen is the policy. Strict FCFS runs the queue in order: when the head job is too wide to fit, everything behind it waits and the idle nodes stay idle. Every other policy backfills — a later job may start early <em>only if its estimate says it finishes before the reservation the head job already holds</em>. Users pad their estimates, which is exactly why backfill leaves some of the gap unfilled.`,
        controls: [
          { type: 'select', key: 'policy', label: 'Compare against', value: 'easy',
            options: [['easy', 'EASY-backfill'], ['fairshare', 'Fair-share'], ['topology', 'Topology-aware']] },
          { type: 'range', key: 'load', label: 'Arrival pressure', min: 2, max: 10, step: 1, value: 6 },
          { type: 'button', key: 'reset', label: 'Restart both' },
        ],
        note: `Bounded slowdown is turnaround divided by the job's runtime, with the denominator floored at 60s. The floor matters: plain slowdown lets very short jobs dominate the mean, and since backfill completes far more short jobs it can score worse on the unbounded measure while being better on every dimension that counts.`,
      },
      {
        id: 'fabric',
        title: 'Why locality is a performance argument',
        caption: `Collectives only cross the spine when a job straddles racks, and every job that crosses it competes with every other. The locality-blind scheduler takes whatever nodes are free; the topology-aware one fills the fullest rack first. Jobs spread across three or more racks are marked. Raise the communication intensity and watch the blind machine saturate its spine while the aware one does the same work over shorter wires.`,
        controls: [
          { type: 'range', key: 'comm', label: 'Time in collectives', min: 1, max: 9, step: 1, value: 6 },
          { type: 'button', key: 'reset', label: 'Restart both' },
        ],
        note: `A single degraded NIC taxes every collective its node takes part in — a collective runs at the speed of its slowest participant, which is why one bad cable can cost a whole allocation.`,
      },
      {
        id: 'thermal',
        title: 'Cooling is a performance system',
        caption: `Rack inlet temperature rises with the work in the rack and falls with whatever the CRAC removes. Silicon does not fail at temperature, it <em>throttles</em> — so losing the cooling does not stop the machine, it quietly makes it slower, and the queue backs up behind a cluster that still looks fully busy. Throttling nodes are outlined. Turn the cooling off and watch utilisation stay high while completions collapse.`,
        controls: [
          { type: 'checkbox', key: 'crac', label: 'CRAC running', value: true },
          { type: 'range', key: 'load', label: 'Arrival pressure', min: 4, max: 10, step: 1, value: 8 },
          { type: 'button', key: 'reset', label: 'Restart' },
        ],
        note: `Failure hazard also rises with temperature here, so a hot machine is not only slower but likelier to lose a node — the coupling that turns a cooling incident into a resilience incident.`,
      },
      {
        id: 'resilience',
        title: 'How often to checkpoint',
        caption: `Checkpoint too often and the machine spends its time writing state instead of computing. Checkpoint too rarely and every node failure throws away everything since the last one. There is an optimum in between, and it is not intuition — it falls out of the failure rate and the cost of a write. Each bar is a full nine-thousand-second simulation of the same workload at a different interval.`,
        controls: [
          { type: 'button', key: 'run', label: 'Re-run the sweep' },
        ],
        note: `Run in the regime where the question is real: long jobs on a machine that fails often enough to interrupt them. With short jobs the answer is always "do not bother", which teaches nothing. This is the shape Young and Daly derive analytically — the optimum grows with the square root of the checkpoint cost and the mean time between failures. Published rates for real clusters differ sixfold: Meta's Llama 3 run saw one interruption per 50,000 GPU-hours, a 480-GPU B200 cluster in 2026 one per 27,000, and an older Meta research cluster one per 8,000.`,
      },
      {
        id: 'racks',
        title: 'Why the server became a rack',
        caption: `A mixture-of-experts model such as DeepSeek-V3 holds 671 billion parameters but uses only 37 billion for each token. The experts are spread over many GPUs, so every layer has to send tokens to whichever GPUs hold the right experts and collect the results. Here the same 144 GPUs are wired two ways. <em>Spread the experts over 8 GPUs and the wiring hardly matters. Spread them over 24 or 72 and the servers have to use the network</em>, while the rack keeps everything on its fast internal links. The narrow layout is not free: watch the memory per GPU.`,
        controls: [
          { type: 'select', key: 'ep', label: 'Spread experts over', value: '72',
            options: [['8', '8 GPUs'], ['24', '24 GPUs'], ['72', '72 GPUs']] },
          { type: 'select', key: 'chip', label: 'Chip', value: 'gb300',
            options: [['gb300', 'GB300'], ['rubin', 'Vera Rubin']] },
        ],
        note: `These are the simulator's predictions, not measurements. Its efficiency was fitted to four NVIDIA results on GB300, which it reproduces to within about 26%. On two GB200 results it had not seen, it came out 15% and 21% too fast. The exchange is assumed not to overlap with computing; real systems hide part of it, so the gap shown is an upper estimate.`,
      },
      {
        id: 'generations',
        title: 'Peak speed is not training speed',
        caption: `Each pair compares a published specification with the measured speed of training DeepSeek-V3, both relative to GB200. GB300 has the same peak FP8 rate as GB200 and still trains 1.31 times faster. Vera Rubin's peak is 3.5 times GB300's, but at equal GPU counts it finished only about 1.9 times sooner. <em>The simulator uses the measured figure.</em> Switch the specification to see which one comes closest.`,
        controls: [
          { type: 'select', key: 'spec', label: 'Compare with', value: 'fp8',
            options: [['fp8', 'Peak FP8'], ['hbm', 'Memory bandwidth'], ['watts', 'Power per GPU']] },
        ],
        note: `Two sources are chained here. GB200 to GB300 is NVIDIA's published tokens per second per GPU on 256 GPUs. GB300 to Rubin is the average of the MLPerf Training v6.1 results at 512 and 1,024 GPUs. NVIDIA calls its Rubin specifications preliminary, and the power figures come from system vendors, not from NVIDIA.`,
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
        note: `A schematic of the training objective, not a measurement. No checkpoint is published yet and the project makes no quality claims — so there are deliberately no retrieval scores on this page.`,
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
