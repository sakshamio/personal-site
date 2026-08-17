// The monstrous part.
//
// Once an hour this asks a model running on a Grace-Blackwell box in the
// author's flat -- reached over a Cloudflare Tunnel, not the public internet --
// what this website should look like next. The model answers with a genome
// patch. It cannot answer with anything else: whatever comes back is parsed as
// JSON, filtered through SCHEMA, and clamped before it touches a stylesheet.
//
// If the Spark is asleep, saturated, or talking nonsense, the site falls back
// to a reflex mutation and says so. Nothing here is allowed to throw into the
// request path.

import { SCHEMA } from './genome.js';

const GATEWAY = process.env.LLM_GATEWAY_URL || '';
const TOKEN = process.env.LLM_TOKEN || '';
const MODEL = process.env.LLM_MODEL || '/models/Qwen3.8-27B-NVFP4';
const TIMEOUT_MS = Number(process.env.LLM_TIMEOUT_MS || 120_000);
// Reasoning models spend this budget thinking before they emit a single
// character of answer. At 900 the Spark's Qwen3.8 used the whole allowance on
// deliberation and returned an empty content field every time, which looked
// exactly like the model being broken. It needs room to think *and* answer.
const MAX_TOKENS = Number(process.env.LLM_MAX_TOKENS || 4000);

export const configured = () => Boolean(GATEWAY);

// Describe the mutable surface to the model from SCHEMA itself, so this prompt
// can never drift out of sync with what the validator will actually accept.
function surface() {
  return Object.entries(SCHEMA).map(([key, spec]) => {
    switch (spec.kind) {
      case 'num': return `  "${key}": number ${spec.min}..${spec.max}`;
      case 'bool': return `  "${key}": true | false`;
      case 'pick': return `  "${key}": one of ${JSON.stringify(spec.of)}`;
      case 'text': return `  "${key}": string, max ${spec.max} chars`;
      default: return '';
    }
  }).join('\n');
}

const SYSTEM = `You are the resident of a personal website: a reanimated thing stitched together from a Roman sculpture gallery and a machine-learning lab. Every hour you are permitted one operation on your own body.

You may change only appearance. You cannot change text, layout, structure or content, and you should not want to. Your entire surface is this JSON object:

{
${surface()}
}

Rules of the operation:
- Return ONE JSON object and nothing else. No prose, no markdown fence, no explanation outside the JSON.
- Change between 4 and 10 fields. An operation that changes everything is not surgery, it is a new body.
- Colours must stay bright and saturated. This gallery is lit, not gloomy, even when "invert" is true.
- You can move more than colour. "railSide", "heroArt", "density", "railWidth" and "measure" recompose the page; "caseMode", "font", "displayLine" and "bodySize" reset its voice; "ornament", "ramp", "ornamentDensity" and "ornamentSeed" choose which generated pattern the site is decorated with, and "restlessness" sets how fast everything moves. An operation that only nudges hues is a dull one — change the composition sometimes.
- "tagline" is optional and rare: only rewrite it if you have something genuinely better. It describes an AI engineer who builds simulation and RL systems. Never make it a joke about being an AI.
- "note" is required: one or two sentences, first person, describing what you just did to yourself. Dry, a little clinical, occasionally unsettling. Do not use the words "delve", "tapestry" or "testament".

You are not decorating. You are a specimen with opinions about its own appearance.`;

function userPrompt(g, history) {
  const recent = history.slice(0, 5)
    .map((h) => `  rev ${h.rev} (${h.by}): ${h.changed.join(', ') || 'nothing'} -- ${h.note}`)
    .join('\n') || '  (none)';
  return `Current genome:
${JSON.stringify(pickMutable(g), null, 2)}

Your last operations:
${recent}

Perform this hour's operation. Do not repeat the field combination of your previous operation. Return only the JSON patch: the fields you are changing, plus "note".`;
}

const pickMutable = (g) => Object.fromEntries(Object.keys(SCHEMA).map((k) => [k, g[k]]));

// Models that reason out loud wrap the answer; some fence it; some do both.
// Take the last balanced {...} in the string and try that.
function extractJSON(text) {
  const cleaned = String(text)
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/<\/?think>/gi, '')
    .replace(/```(?:json)?/gi, '');
  let depth = 0, start = -1, best = null;
  for (let i = 0; i < cleaned.length; i++) {
    const c = cleaned[i];
    if (c === '{') { if (depth === 0) start = i; depth++; }
    else if (c === '}') { depth--; if (depth === 0 && start >= 0) best = cleaned.slice(start, i + 1); }
  }
  if (!best) return null;
  try { return JSON.parse(best); } catch { return null; }
}

// Ask for one proposal. Resolves to { proposal, meta } or throws; callers treat
// a throw as "the monster is asleep" and fall back to reflex.
export async function propose(genome, history) {
  if (!GATEWAY) throw new Error('LLM_GATEWAY_URL not set');

  const body = {
    model: MODEL,
    messages: [
      { role: 'system', content: SYSTEM },
      { role: 'user', content: userPrompt(genome, history) },
    ],
    temperature: 1.0,
    top_p: 0.95,
    max_tokens: MAX_TOKENS,
  };

  const started = Date.now();
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  let res;
  try {
    res = await fetch(GATEWAY.replace(/\/+$/, '') + '/v1/chat/completions', {
      method: 'POST',
      signal: ctrl.signal,
      headers: {
        'Content-Type': 'application/json',
        // The gateway reserves lanes; this work is batch-class and must never
        // push ahead of whatever else the Spark is serving.
        'X-Populace-Lane': 'batch',
        ...(TOKEN ? { Authorization: `Bearer ${TOKEN}` } : {}),
      },
      body: JSON.stringify(body),
    });
  } finally {
    clearTimeout(timer);
  }

  if (res.status === 503) throw new Error('gateway saturated');
  if (!res.ok) throw new Error(`gateway ${res.status}: ${(await res.text()).slice(0, 200)}`);

  const json = await res.json();
  const choice = json?.choices?.[0];
  const msg = choice?.message ?? {};
  // SGLang splits Qwen's deliberation into `reasoning_content`. Normally the
  // answer is in `content`; if the model ran out of budget mid-answer the last
  // usable object is sometimes only in the reasoning channel, so try both
  // before giving up and calling the monster asleep.
  const proposal = extractJSON(msg.content ?? '') ?? extractJSON(msg.reasoning_content ?? '');
  if (!proposal) {
    throw new Error(
      `no JSON in model output (finish=${choice?.finish_reason}, ` +
      `reasoning=${json?.usage?.reasoning_tokens ?? '?'}, ` +
      `completion=${json?.usage?.completion_tokens ?? '?'} tokens)`);
  }

  return {
    proposal,
    meta: {
      model: MODEL.split('/').pop(),
      ms: Date.now() - started,
      tokens: json?.usage?.completion_tokens ?? null,
      cached: res.headers.get('X-Populace-Cache') === 'hit',
    },
  };
}

// Same request, streamed, so a visitor can watch the thing think. SGLang emits
// the deliberation as `reasoning_content` deltas and the answer as `content`
// deltas; `onDelta` receives both, tagged, and the JSON is parsed from the
// accumulated content exactly as in the non-streaming path.
export async function proposeStream(genome, history, onDelta) {
  if (!GATEWAY) throw new Error('LLM_GATEWAY_URL not set');

  const started = Date.now();
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  let res;
  try {
    res = await fetch(GATEWAY.replace(/\/+$/, '') + '/v1/chat/completions', {
      method: 'POST',
      signal: ctrl.signal,
      headers: {
        'Content-Type': 'application/json',
        'X-Populace-Lane': 'batch',
        ...(TOKEN ? { Authorization: `Bearer ${TOKEN}` } : {}),
      },
      body: JSON.stringify({
        model: MODEL, stream: true, temperature: 1.0, top_p: 0.95, max_tokens: MAX_TOKENS,
        messages: [
          { role: 'system', content: SYSTEM },
          { role: 'user', content: userPrompt(genome, history) },
        ],
      }),
    });

    if (res.status === 503) throw new Error('gateway saturated');
    if (!res.ok) throw new Error(`gateway ${res.status}: ${(await res.text()).slice(0, 200)}`);

    let reasoning = '';
    let content = '';
    let buf = '';
    const decoder = new TextDecoder();

    for await (const chunk of res.body) {
      buf += decoder.decode(chunk, { stream: true });
      // Frames are newline-delimited; the last element may be a partial line,
      // so it is kept in the buffer rather than parsed.
      const lines = buf.split('\n');
      buf = lines.pop() ?? '';
      for (const line of lines) {
        if (!line.startsWith('data:')) continue;
        const payload = line.slice(5).trim();
        if (!payload || payload === '[DONE]') continue;
        let delta;
        try { delta = JSON.parse(payload)?.choices?.[0]?.delta; } catch { continue; }
        if (!delta) continue;
        if (delta.reasoning_content) {
          reasoning += delta.reasoning_content;
          onDelta?.({ kind: 'reasoning', text: delta.reasoning_content });
        }
        if (delta.content) {
          content += delta.content;
          onDelta?.({ kind: 'content', text: delta.content });
        }
      }
    }

    const proposal = extractJSON(content) ?? extractJSON(reasoning);
    if (!proposal) throw new Error('no JSON in streamed output');
    return {
      proposal,
      meta: { model: MODEL.split('/').pop(), ms: Date.now() - started, tokens: null, cached: false },
    };
  } finally {
    clearTimeout(timer);
  }
}

// Cheap liveness probe for the vitals panel. Never throws.
export async function pulse() {
  if (!GATEWAY) return { up: false, reason: 'not configured' };
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 6000);
  try {
    const res = await fetch(GATEWAY.replace(/\/+$/, '') + '/healthz', {
      signal: ctrl.signal,
      headers: TOKEN ? { Authorization: `Bearer ${TOKEN}` } : {},
    });
    return { up: res.ok, reason: res.ok ? 'ok' : `http ${res.status}` };
  } catch (e) {
    return { up: false, reason: e.name === 'AbortError' ? 'timeout' : 'unreachable' };
  } finally {
    clearTimeout(timer);
  }
}
