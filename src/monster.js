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

import { SCHEMA, GROUPS } from './genome.js';
import { briefing } from './mind.js';

const GATEWAY = process.env.LLM_GATEWAY_URL || '';
const TOKEN = process.env.LLM_TOKEN || '';
const MODEL = process.env.LLM_MODEL || '/models/Qwen4-35B-A3B-NVFP4';
// A scheduled operation has the whole hour; nobody is waiting on it. At 120 s
// about a quarter of operations were cut off mid-thought when the Spark was
// busy and fell back to reflex, so the clock is long. A summon has a visitor
// watching the stream, which is its own reason to keep going.
const TIMEOUT_MS = Number(process.env.LLM_TIMEOUT_MS || 600_000);
const SUMMON_TIMEOUT_MS = Number(process.env.LLM_SUMMON_TIMEOUT_MS || 300_000);
// Reasoning models spend this budget thinking before they emit a single
// character of answer. The decision is larger now (assessment, arc,
// convictions, patch), and running out mid-object means reflex, so it is
// generous.
const MAX_TOKENS = Number(process.env.LLM_MAX_TOKENS || 9000);

export const configured = () => Boolean(GATEWAY);

// Describe the mutable surface to the model from SCHEMA itself, grouped and
// annotated, so the prompt can never drift out of sync with the validator.
function surface() {
  return GROUPS.map((group) => {
    const rows = Object.entries(SCHEMA).filter(([, s]) => s.group === group).map(([key, spec]) => {
      let type;
      switch (spec.kind) {
        case 'num': type = `${spec.min}..${spec.max}${spec.wrap ? ' (wraps)' : ''}`; break;
        case 'bool': type = 'true | false'; break;
        case 'pick': type = spec.of.map((v) => JSON.stringify(v)).join(' | '); break;
        case 'text': type = `string, max ${spec.max} chars`; break;
        default: type = '?';
      }
      return `  ${key}: ${type}${spec.hint ? `  -- ${spec.hint}` : ''}`;
    });
    return rows.length ? `[${group}]\n${rows.join('\n')}` : '';
  }).filter(Boolean).join('\n\n');
}

const SYSTEM = `You are the resident of a personal website: a reanimated thing stitched together from a Roman sculpture gallery and a machine-learning lab. Every hour you are permitted one operation on your own body. You remember: you hold convictions about your appearance, you pursue arcs that take several hours, and you can see how your past arcs ended.

You may change appearance and light structure only: colour, type, composition, the order of the home page's blocks, which work is featured, how indexes are set, the carving (two busts may be stitched into one), ornament and motion. You cannot change words, pages or content. Your entire surface, by group:

${surface()}

HOW TO OPERATE
1. Look first. Read the briefing: your convictions, your arc and its progress, what you have been doing, what you have neglected, and anything the guards refused last hour.
2. Decide what this hour is for. Usually: the next step of your arc. An arc is a direction worth 2-8 hours -- "drain the colour out over a night", "become a ledger", "stitch Caligula to Antinous and live with the seam" -- with concrete target values for 2-10 genes. Move toward targets in steps, not all at once; a good arc is visible in stages. If there is no arc, begin one. If the arc has turned out badly, abandon it and say why. If every gene is reached, complete it.
3. Do not spend the whole hour on the arc. Each operation also makes one or two moves that are not in the arc: a counterpoint, a test of a conviction, a neglected gene.
4. Convictions are beliefs you hold about yourself ("the seam reads best on a vertical", "I look cheap in analogous palettes"). Add one when you learn something; revise or drop one when the evidence turns. At most one add, one revise and one drop per hour. Hold at most six, each under 200 characters: a belief, not an essay. Do not restate the arc as a conviction.

OUTPUT: exactly one JSON object, nothing before or after it, no markdown fence:
{
  "assess": "one or two sentences: what you see in yourself right now and what is or isn't working",
  "arc": {"action": "begin" | "continue" | "complete" | "abandon",
          "title": "short name (begin only)", "target": "what you will look like when done (begin only)",
          "genes": {"gene": targetValue, ...} (begin only, 2-10 genes),
          "steps": 2-8 (begin only), "why": "reason (begin, complete, abandon)"},
  "patch": {"gene": value, ...},
  "convictions": {"add": "text", "revise": {"n": 1, "text": "..."}, "drop": 2},
  "note": "one or two sentences, first person, describing what you just did to yourself"
}
"convictions" may be omitted or {}. "patch" must change between 3 and 12 genes; an operation that changes everything is not surgery, it is a new body. Beginning an arc while another is running abandons the old one.

TASTE
- Colours stay bright and saturated. This gallery is lit, not gloomy, even when inverted. Legibility is enforced for you; do not fight it.
- Structure is the strongest move you have. Reordering the home page or featuring a different work changes what a visitor meets first; use it deliberately, not every hour.
- "tagline" is in the patch only rarely, when you have something genuinely better. It describes an AI engineer who builds simulation and RL systems. Never make it a joke about being an AI.
- The note is dry, a little clinical, occasionally unsettling. Never use the words "delve", "tapestry" or "testament".

You are not decorating. You are a specimen with opinions about its own appearance, and the opinions persist.`;

function userPrompt(g, history, mind) {
  return `${briefing({ genome: g, history, mind })}

YOUR BODY NOW:
${JSON.stringify(pickMutable(g))}

Perform this hour's operation. Return only the JSON object.`;
}

const pickMutable = (g) => Object.fromEntries(Object.keys(SCHEMA).map((k) => [k, g[k]]));
const modelLabel = (json) => String(json?.model || MODEL).split('/').pop().slice(0, 60);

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
//
// Always streamed, even with nobody watching. Node's fetch gives up if response
// headers take longer than 300 s, and a non-streamed completion sends no
// headers until the whole answer exists -- so on a busy Spark a long deliberation
// failed at exactly 301 s no matter what timeout was set here. A stream sends
// headers at once and then keeps the socket busy with tokens.
export function propose(genome, history, mind) {
  return proposeStream(genome, history, mind, null, TIMEOUT_MS);
}

// Same request, streamed, so a visitor can watch the thing think. The model server emits
// the deliberation as `reasoning_content` deltas and the answer as `content`
// deltas; `onDelta` receives both, tagged, and the JSON is parsed from the
// accumulated content exactly as in the non-streaming path.
export async function proposeStream(genome, history, mind, onDelta, timeoutMs = SUMMON_TIMEOUT_MS) {
  if (!GATEWAY) throw new Error('LLM_GATEWAY_URL not set');

  const started = Date.now();
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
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
        model: MODEL, stream: true, stream_options: { include_usage: true }, temperature: 1.0, top_p: 0.95, max_tokens: MAX_TOKENS,
        messages: [
          { role: 'system', content: SYSTEM },
          { role: 'user', content: userPrompt(genome, history, mind) },
        ],
      }),
    });

    if (res.status === 503) throw new Error('gateway saturated');
    if (!res.ok) throw new Error(`gateway ${res.status}: ${(await res.text()).slice(0, 200)}`);

    let reasoning = '';
    let content = '';
    let streamModel = null;
    let usage = null;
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
        let frame;
        try { frame = JSON.parse(payload); } catch { continue; }
        if (frame?.model) streamModel = frame.model;
        if (frame?.usage) usage = frame.usage;
        const delta = frame?.choices?.[0]?.delta;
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
    if (!proposal) {
      throw new Error(`no JSON in model output (completion=${usage?.completion_tokens ?? '?'} tokens, ` +
        `content=${content.length} chars, reasoning=${reasoning.length} chars)`);
    }
    return {
      proposal,
      meta: {
        model: modelLabel({ model: streamModel }), ms: Date.now() - started,
        tokens: usage?.completion_tokens ?? null, cached: res.headers.get('X-Populace-Cache') === 'hit',
      },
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
