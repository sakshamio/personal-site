# personal-site

A project showcase and resume for Saksham Gupta, in the shape of a Roman
sculpture gallery — and a Frankenstein experiment. Every hour the site asks a
language model running on a DGX Spark what it should look like next, and then
becomes that.

Live: **https://anotherdns.com**

## The monstrous part

Once an hour the server sends its current *genome* to a Qwen4-35B-A3B running
under SGLang on an NVIDIA DGX Spark, reached over a Cloudflare Tunnel at
`gateway.anotherdns.com`. The model replies with a decision: what it sees in
itself, a JSON patch, and a note, in the first person, about what it just did
to itself. All of it appears on `/lab`.

It also **remembers** ([`src/mind.js`](src/mind.js)). Between operations it
keeps up to six *convictions* about its own appearance, which it adds to,
revises and drops as the evidence turns. It pursues an *arc*: a project worth
2–8 hours with concrete target values for a handful of genes ("stitch Caligula
to Herodotos along a vertical seam, one ink both heads can share"). Each hour
it reads a briefing with the arc's gene-by-gene progress, which genes it has
neglected and which it has overworked, how its past arcs ended, and anything
the guards clamped or refused last time. Arcs are measured against the real
genome, not the model's account of it: an arc declared complete at under 60%
of its targets is recorded as *declared*, not *completed*, and one left running
three hours past its plan lapses on its own. When the Spark is down, reflexes
keep moving toward the current arc.

The model **cannot break the site**, by construction:

1. **It never touches code, copy or routing.** Structure moves only within
   enumerated bounds: the order of the home page's three blocks, which work
   leads, how an index is set. The entire mutable
   surface is `SCHEMA` in [`src/genome.js`](src/genome.js) — a fixed set of
   numbers, booleans, enums and two short strings. Anything else in the
   response is discarded. The mind's strings go through the same sanitiser,
   and arc targets through the same validator, so memory does not widen it.
2. **Everything is clamped.** Numbers are forced into ranges chosen so both
   ends look deliberate; enums must match a known value; strings are stripped
   of anything that could escape a `<pre>` or an attribute, then truncated.
3. **Contrast is enforced, not requested.** Text colours are pushed along the
   lightness axis until they clear a WCAG ratio against the background they
   actually land on — 7:1 for body text, 4.5:1 for secondary and links, 3:1 for
   accents. A generation that asks for white-on-white gets legible text anyway.
   The measured ratios for the current revision are shown on `/lab`.
4. **Failure is a feature.** If the Spark is asleep, saturated, or returns
   nonsense, the site performs a *reflex* mutation locally and labels it as
   such. It never serves a stale hour or an error page.

`node test/fuzz.mjs` proves points 1–3: it throws hostile proposals (white-on-
white, type garbage, enum escapes, XSS payloads, prototype pollution) at the
validator, walks 4,000 consecutive mutations, and asserts the contrast floor
and the schema hold at every step. It also enumerates every tag in the rendered
body and fails if one appears that the templates do not emit. It throws junk
decisions at the mind (oversized arcs, non-gene targets, a seventh conviction)
and checks arcs are judged against the body, checks that every chimera's glyphs
and light map line up cell for cell, and fails if a module served to the
browser touches Node's `process` (one unguarded `process.env` once silently
killed the whole client).

## The living half

The server renders a complete, readable page; `src/client.js` only makes it
move. Without JavaScript nothing below is missed except the motion — the summon
button and the playground stay hidden rather than sitting there dead.

- **It mutates while you watch.** `/api/stream` (SSE) pushes each new genome the
  moment an operation lands. The client swaps the `<style>` wholesale and the
  page dissolves into its new palette, type and carving — no reload, no jump.
- **The model thinks out loud.** A summoned operation is streamed, and SGLang's
  `reasoning_content` deltas are forwarded to the page, so you watch it
  deliberate before it commits.
- **The marbles are lit by the pointer.** Each bust is an engraving, not an
  image. When the pointer moves, the browser fetches the plate's tone and relief
  maps and redraws the same linework with the lamp moved, using the same module
  the server drew the first paint with.
- **`/lab` has a playground.** Live controls for every field in `SCHEMA`, with
  the contrast readout updating as you drag. Every change is routed through the
  *real* `applyProposal`, so a control cannot produce a state the server would
  have rejected.
- **`1`–`4` navigate**, and `g` summons. The rail already printed the numbers.

The client imports the same modules the server renders with (`/js/genome.js`,
`/js/render.js`, …), so the clamps, the enum whitelist and the WCAG floor have
exactly one implementation rather than two that can drift.

**The summon button points a public control at a GPU in a flat**, so it is
throttled on three axes: per visitor, a global floor between jobs, and a hard
hourly ceiling. Every refusal is a normal explained state in the UI.

## The live simulator

`hpc-sim` is not only explained here, it is **deployed and running**:
Redis + the FastAPI gateway + the React/React-Flow UI, with the conductor's own
PDES engine executing scenarios. The project page links straight to it.

`deploy/hpc-sim/` holds the Railway build overlay and `deploy.sh`. It clones
sakshamio/hpc-sim into a temporary directory, copies the overlay on top and runs
`railway up` from there — **nothing is ever committed or pushed to that
repository**. The overlay differs from the repo's own compose setup in two ways
that Railway forces: `VITE_API_URL` becomes a build ARG (Vite inlines env vars
at build time, so a runtime variable arrives far too late), and nginx serves the
SPA only, because the repo's config proxies to an `api` host that exists inside
the compose network and nowhere else.

The Slurm-backed endpoints — the xterm shell, real `sbatch`, engine zooms — need
a Slurm container and do not work in this deployment. Everything else does; the
API only shells out to Slurm at request time, which is why it boots without it.

## The explainers

Each project has an interactive page at `/works/<id>` built around live
simulations rather than diagrams of simulations:

- **hpc-sim** — two scenes on 2026 rack-scale hardware (`src/moe-model.js`, tested
  against the Python model) and four over one genuinely coupled simulator
  (`src/sim-hpc.js`: workload, scheduler, fabric, compute, storage, thermal,
  failure). Backfill against FCFS on an identical seeded stream; locality-blind
  against topology-aware placement, with spine load as the consequence;
  a cooling failure that throttles rather than stops, so utilisation stays high
  while completions collapse; and a checkpoint-interval sweep with an optimum in
  the middle.
- **immortal-daemon** — orders move through the saga while you break things,
  and the invariant oracle re-evaluates live; a passive operator accumulates
  violations a competent one prevents. A second scene forks a snapshot into a
  GRPO group and shows the group-relative advantages.
- **modernbert** — a Matryoshka spectrum against an ordinary one, cut at any
  width, and the real training budget to scale.
- **populace** — the amplification curve `e^(1/(1+A))`, and a live cascade on a
  spatial graph with the ranked channel switchable.

**These are illustrations of mechanisms, not reproductions of results.** Every
*figure* quoted comes from the project it describes; every *simulation* runs in
your browser at a scale that fits there, and is labelled as such. The
distinction matters most on the encoder page, where stage-1 is still training —
so there are deliberately no retrieval scores anywhere on it.

Two notes on the Populace cascade, since a toy contagion is easy to get wrong.
It uses heterogeneous adoption thresholds, because one uniform threshold makes
the transition a knife edge that flips between 0% and 100% on a hair. And the
seeding is independent of the platforms toggle, so switching channels is a
paired comparison from identical initial conditions. It reproduces the
*structure* the project measured — both channels fail below a seed, both
succeed above another, and in the band between them the ranked feed decides it.

## What an operation can change

The mutable surface is **65 fields** in eight groups, not just a palette:

- *colour*: hue, spread, palette mode (duotone / analogous / split), rail style
  and gradient, and `circadian`, which turns the site dark at Los Angeles night
  (or by day) without an operation
- *type*: display and body faces, weight, italic, title scale, numerals,
  justification, drop cap
- *composition*: rail side, width and order, rules, kickers, footer
- *structure*: `homeOrder` (any order of field / placard / collection),
  `featured` (which work leads), `spotlight`, `indexStyle` (ledger / cards /
  columns), `worksLayout`. All of it is CSS grid `order`, so document and tab
  order never change
- *carving*: the sitter, and optionally a donor (`bustB`) stitched on along a
  vertical, horizontal or diagonal seam (`stitch`, `stitchAt`), plus tilt and
  mirror. The browser relights a chimera as one surface
- *ornament*, *motion* (entrance, hover, how far the field band follows the
  pointer) and *words* (the note, and rarely the tagline)

So an hour can move the rail to the other side of the page, put the carving on
the left, drop out of all-caps, slow everything down and re-cut the frieze —
and the result is still a layout somebody could have designed on purpose,
because every range was clamped so that both of its ends are.

`tools/`-free: the prompt is generated from `SCHEMA` itself, so adding a field
teaches the model about it automatically and the validator can never drift out
of sync with what was advertised.

## The ornament is generated

`src/ascii-gen.js` draws none of its patterns by hand. Classical ornament is
algorithmic — a meander is a rectangular spiral, fluting is a sampled cosine, a
rosette is a polar rose — so all six are generated from parameters the genome
owns:

`meander` · `fluting` · `rosette` · `interference` · `veining` · `lattice`

They render at any size, in any of five character ramps, from any seed, and they
take a normalised **focus** — a pointer position. Each generator reads it in the
way natural to its own construction: the rose recentres and neighbouring tiles
twist, the wavefronts gain a source under the cursor, the veining samples from
somewhere else. So the band on the home page is animated *and* reacts to the
mouse, and the same functions produce the static friezes between sections and
the frame-zero render the server sends for visitors without JavaScript.

## The engravings

Not drawn by hand. [`tools/plates.py`](tools/plates.py) cuts real Roman marbles
out of the Metropolitan Museum of Art's open-access photographs (all public
domain, object numbers in `src/carving.js`) and stores two maps per piece: how
light the stone is, and an approximate relief. [`src/engrave.js`](src/engrave.js)
turns those into vector linework the way an engraver would: parallel lines that
bend over the form and swell in the dark, with a second set crossing in the deep
shadows. On a dark page the plate is cut in reverse, so lines swell in the light.

The agent chooses the sitter, an optional donor (the two faces are registered by
eye line and chin, then sutured), the fineness of the cut, and the technique:
`contour`, `crosshatch`, `stipple` or `mosaic`. Plates are served as SVG masks
from `/art/plate.svg`, so a palette change recolours them without a redraw.
The relief map is a drawing aid, not a measurement of the sculpture.

## Running it

```sh
npm start                 # http://localhost:3000
npm run dev               # mutates every 60s instead of every hour
node test/fuzz.mjs        # the safety proof
```

| Variable | Purpose |
|---|---|
| `LLM_GATEWAY_URL` | Gateway base URL. Unset ⇒ reflex mutations only. |
| `LLM_TOKEN` | Bearer token for the gateway. |
| `LLM_MODEL` | Defaults to `/models/Qwen4-35B-A3B-NVFP4`. History labels come from the model the gateway reports. |
| `LLM_MAX_TOKENS` | Default 9000. Must cover *reasoning* + the whole decision — at 900 the model spent its whole budget thinking and returned nothing. |
| `LLM_TIMEOUT_MS` | Scheduled operations. Default 600 s; at 120 s a quarter of operations were cut off when the Spark was busy. |
| `LLM_SUMMON_TIMEOUT_MS` | Summoned (streamed) operations. Default 300 s. |
| `MUTATE_INTERVAL_MS` | Default 3600000. |
| `OPERATE_SECRET` | Enables `GET /api/operate?key=…` to force an operation. |
| `DATA_DIR` | Where the genome is persisted. Defaults to `/data` when writable. |
| `SUMMON_PER_IP_MS` | Per-visitor cooldown for the summon button. Default 8 min. |
| `SUMMON_GLOBAL_MS` | Floor between any two summoned operations. Default 90 s. |
| `SUMMON_HOURLY_MAX` | Hard ceiling on summoned operations per hour. Default 10. |
| `PHONE` | Phone number for the resume. Deliberately not committed — this repo is public. |
| `SHOW_PHONE` | Set to `1` to publish `PHONE` on the resume. Off unless both are set. |

## Routes

| | |
|---|---|
| `/` | Gallery — hero bust, vitals, the collection |
| `/works` | The four projects in full |
| `/dossier` | Resume (`/resume` redirects here) |
| `/works/<id>` | Interactive explainer for one project |
| `/lab` | The operation: contrast audit, the mind (convictions, arc progress, past arcs), surgical record, live genome |
| `/api/genome` | Current genome, history and mind as JSON |
| `/api/stream` | SSE: genome changes, operation start, streamed model deltas |
| `/api/summon` | POST — ask the Spark to operate now (rate limited) |
| `/healthz` | Liveness, current revision, whether the Spark is reachable |

## Layout

```
src/
  server.js    routing, the hourly loop, persistence
  genome.js    the mutable surface: schema, clamps, palette, contrast floor
  monster.js   the gateway client — the only thing that talks to the Spark
  mind.js      convictions, arcs, journal; the briefing the model reads
  render.js    stylesheet + page shell, all of it driven by the genome
  pages.js     the four pages
  content.js   all copy and resume data (the mutator cannot reach this)
  client.js    the interactive layer; served to the browser as a module
  engrave.js   tone + relief -> copperplate linework; grafts two sitters
  carving.js   the cast, and what the genome asks the engraver for
  explainers.js  copy and control definitions for the project pages
  viz-common.js  scene harness: palette, canvas, loop, reduced motion
  viz-*.js       one module per project, exporting named scenes
tools/plates.py photograph -> tone and relief maps (public/art)
test/fuzz.mjs  the safety proof
```

No runtime dependencies.
