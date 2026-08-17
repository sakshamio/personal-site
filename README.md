# personal-site

A project showcase and resume for Saksham Gupta, in the shape of a Roman
sculpture gallery — and a Frankenstein experiment. Every hour the site asks a
language model running on a DGX Spark what it should look like next, and then
becomes that.

Live: **https://anotherdns.com**

## The monstrous part

Once an hour the server sends its current *genome* to a Qwen3.8-27B running
under SGLang on an NVIDIA DGX Spark, reached over a Cloudflare Tunnel at
`gateway.anotherdns.com`. The model replies with a JSON patch and a note, in
the first person, about what it just did to itself. Both appear on `/lab`.

The model **cannot break the site**, by construction:

1. **It never touches code, copy, layout or routing.** The entire mutable
   surface is `SCHEMA` in [`src/genome.js`](src/genome.js) — a fixed set of
   numbers, booleans, enums and two short strings. Anything else in the
   response is discarded.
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
body and fails if one appears that the templates do not emit.

## The busts

Not drawn by hand. [`tools/carve.py`](tools/carve.py) converts open-access
photographs of actual Roman marble portraits from the Metropolitan Museum of
Art (all public domain) into block ASCII. Two details do the work: it corrects
for the monospace cell aspect (a cell is 0.6 as wide as it is tall, and the
`<pre>` is stretched 1.34× vertically), and it flood-fills the museum backdrop
away from a fixed reference rather than thresholding on brightness — marble and
a grey backdrop are the same brightness, so a threshold erases the sitter.

Regenerate with `python3 tools/carve.py`. Images are cached in `tools/.cache`
and are not committed.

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
| `LLM_MODEL` | Defaults to `/models/Qwen3.8-27B-NVFP4`. |
| `LLM_MAX_TOKENS` | Default 4000. Must cover *reasoning* + answer — at 900 the model spent its whole budget thinking and returned nothing. |
| `MUTATE_INTERVAL_MS` | Default 3600000. |
| `OPERATE_SECRET` | Enables `GET /api/operate?key=…` to force an operation. |
| `DATA_DIR` | Where the genome is persisted. Defaults to `/data` when writable. |
| `PHONE` | Phone number for the resume. Deliberately not committed — this repo is public. |
| `SHOW_PHONE` | Set to `1` to publish `PHONE` on the resume. Off unless both are set. |

## Routes

| | |
|---|---|
| `/` | Gallery — hero bust, vitals, the collection |
| `/works` | The four projects in full |
| `/dossier` | Resume (`/resume` redirects here) |
| `/lab` | The operation: contrast audit, surgical record, live genome |
| `/api/genome` | Current genome + history as JSON |
| `/healthz` | Liveness, current revision, whether the Spark is reachable |

## Layout

```
src/
  server.js    routing, the hourly loop, persistence
  genome.js    the mutable surface: schema, clamps, palette, contrast floor
  monster.js   the gateway client — the only thing that talks to the Spark
  render.js    stylesheet + page shell, all of it driven by the genome
  pages.js     the four pages
  content.js   all copy and resume data (the mutator cannot reach this)
  ascii.js     generated — do not edit by hand
tools/carve.py the bust converter
test/fuzz.mjs  the safety proof
```

No runtime dependencies.
