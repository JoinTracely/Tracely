/* The Anthropic provider: Claude behind the same object shape as
 * providers/openai.js, over the Messages API (POST /v1/messages).
 *
 * OFF unless TRACELY_LLM_PROVIDER=anthropic (and ANTHROPIC_API_KEY). It was
 * added on 2026-12-02 to MEASURE Claude against the OpenAI tiers
 * (eval/models/harness), not to replace them: no Claude model has been run on
 * the check set yet, and the owner's rule is no drop in accuracy. Read
 * providers/openai.js first; this file mirrors it method for method, and
 * lib/llm.js (the flow) does not know which one it is talking to.
 *
 * Plain fetch and no SDK, like openai.js: the server has zero runtime
 * dependencies (#218 removed @anthropic-ai/sdk on purpose).
 *
 * What differs from OpenAI, and how it is bridged here:
 *
 * - MODEL IDS. Callers pass the wire ids (lib/llm.js MODEL_TIERS, which the
 *   shipped extension sends). Each is translated to its tier's Claude model
 *   (CLAUDE_FOR_TIER) inside the body builders. A `claude-*` id passes
 *   through untouched, so the eval can name one directly.
 * - USAGE. Anthropic's `input_tokens` EXCLUDES cache reads and writes; the
 *   facade's shape has both as subsets of `input` (usageOf normalises).
 * - EFFORT is `output_config.effort`. Thinking is left at the model's default
 *   (adaptive, on), so `max_tokens` covers thinking as OpenAI's
 *   max_output_tokens covers reasoning.
 * - PROMPT CACHE. Nothing is cached unless asked, so the system prompt
 *   carries a 5-minute `cache_control` breakpoint (OpenAI caches a prefix on
 *   its own). The cache key and the 24-hour retention are OpenAI fields and
 *   are not sent: Anthropic's longest cache is an hour, billed at 2x input,
 *   which shared/prices.js cannot price. Never send them without that row.
 * - STRICT SCHEMA. `output_config.format` takes the same JSON Schema, minus
 *   the constraint keywords it does not support (toClaudeSchema).
 * - WEB SEARCH + SCHEMA. Whether `output_config.format` may ride along with
 *   the web_search tool is not stated in the docs (2026-12-02), and JSON
 *   output is documented as incompatible with citations, which a search
 *   always carries. So a search that must answer JSON is ASKED for it in the
 *   system prompt instead, and extractText keeps only that JSON. Measure
 *   before trusting it; switch to output_config.format if a live call shows
 *   it works with the tool.
 * - FORCED SEARCH. openai.js forces the desktop's search with tool_choice
 *   "required", because a model allowed to skip it wrote plausible URLs from
 *   memory. Whether Claude's tool_choice can force a server tool, and with
 *   thinking on, is also not stated. So the search is offered, and an answer
 *   that made no search is REJECTED (checkComplete): never shown, still
 *   billed.
 * - PAUSE. A long search turn may stop with `pause_turn`; send() resumes it
 *   (at most MAX_RESUMES times) and returns one merged answer.
 *
 * Every message below is WIRE-VISIBLE, as in openai.js: server.js
 * serialises CheckError kind + message into the JSON error body the shipped
 * extension shows.
 */
import { CheckError } from "../errors.js";
import { TIER_FOR_MODEL } from "../../shared/plan.js";

const API = "https://api.anthropic.com/v1/messages";
const API_VERSION = "2026-10-21";

/* The Claude model each tier runs on this provider. Prices are in
 * shared/prices.js (test/models.test.js holds the two together). Haiku 5.5's
 * rate doubles past 100K prompt tokens; no Tracely prompt comes near that. */
export const CLAUDE_FOR_TIER = {
  fast: "claude-haiku-5-5",
  thorough: "claude-sonnet-5-5",
};

// web_search_20250305: the version every web-search model takes, called
// directly. Later versions add dynamic filtering through code execution and
// default `allowed_callers` to it, which a model without that 400s on.
const WEB_SEARCH_TOOL = "web_search_20250305";
// When the caller gives no max_tokens (OpenAI then allows the model's own
// maximum); Anthropic requires one. lib/llm.js worstUsageOf assumes the same.
const DEFAULT_MAX_TOKENS = 16_000;
const MAX_RESUMES = 2;

// Request-only markers, read back off the answer. Symbol keys: JSON.stringify
// never sends them.
const WANTS_JSON = Symbol("wantsJson");
const MUST_SEARCH = Symbol("mustSearch");

/** The Claude model a wire id stands for: its tier's, else the id itself (a `claude-*` id the eval names). */
export function claudeModel(model) {
  const id = String(model ?? "");
  if (id.startsWith("claude-")) return id;
  const tier = Object.hasOwn(TIER_FOR_MODEL, id) ? TIER_FOR_MODEL[id] : null;
  return CLAUDE_FOR_TIER[tier] ?? CLAUDE_FOR_TIER.fast;
}

// Tracely's levels are OpenAI's; Claude has no "minimal".
const claudeEffort = (e) => (e === "minimal" ? "low" : e);

// The system prompt as one cached block. An empty one is left out.
const systemBlocks = (...texts) => {
  const parts = texts.map((t) => String(t ?? "")).filter(Boolean);
  if (!parts.length) return undefined;
  return parts.map((text, i) => (i === 0 ? { type: "text", text, cache_control: { type: "ephemeral" } } : { type: "text", text }));
};

/* The schema keywords output_config.format refuses (numeric and string
 * bounds, item counts past 1), dropped from a copy: the prompts already
 * state those limits in words, and the callers clamp what they read. */
const UNSUPPORTED = new Set(["minimum", "maximum", "exclusiveMinimum", "exclusiveMaximum", "multipleOf", "minLength", "maxLength", "maxItems"]);
export function toClaudeSchema(node) {
  if (Array.isArray(node)) return node.map(toClaudeSchema);
  if (!node || typeof node !== "object") return node;
  const out = {};
  for (const [k, v] of Object.entries(node)) {
    if (UNSUPPORTED.has(k)) continue;
    if (k === "minItems" && Number(v) > 1) continue;
    // `properties` maps names to schemas: walk its values, keep every name.
    out[k] = k === "properties" && v && typeof v === "object"
      ? Object.fromEntries(Object.entries(v).map(([name, s]) => [name, toClaudeSchema(s)]))
      : toClaudeSchema(v);
  }
  return out;
}

const jsonInstruction = (schema) =>
  `Answer with one JSON object and nothing else: no code fence, and no text before or after it. It must match this JSON Schema:\n${JSON.stringify(toClaudeSchema(schema))}`;

const userMessages = (user) => [{ role: "user", content: user }];

const searchTool = (maxSearches) => ({ type: WEB_SEARCH_TOOL, name: "web_search", ...(maxSearches ? { max_uses: maxSearches } : {}) });

export const anthropic = {
  name: "anthropic",
  keyEnv: "ANTHROPIC_API_KEY",
  missingKeyMessage: "No Anthropic API key configured. Add ANTHROPIC_API_KEY to tracely/.env",

  // Every current Claude model takes output_config.effort. Called with the wire id.
  supportsEffort: (m) => /^claude-(haiku|sonnet|opus|fable|mythos)-5/.test(claudeModel(m)),
  // Anthropic's 400s name no field, only a message.
  isEffortError: (err) => err?.kind === "bad_request" && /effort/i.test(String(err?.message ?? "")),
  isParamError: (err, name) => err?.kind === "bad_request" && String(err?.message ?? "").includes(name),
  isToolCapError: (err) => err?.kind === "bad_request" && /max_uses/i.test(String(err?.message ?? "")),

  structuredBody({ model, system, user, schema, maxTokens, effort }) {
    const output_config = { format: { type: "json_schema", schema: toClaudeSchema(schema) } };
    if (effort) output_config.effort = claudeEffort(effort);
    return {
      model: claudeModel(model),
      max_tokens: maxTokens ?? DEFAULT_MAX_TOKENS,
      system: systemBlocks(system),
      messages: userMessages(user),
      output_config,
    };
  },

  // The smallest real request (llm.js probeProvider). With thinking on, 16
  // tokens may stop at max_tokens; the probe only needs the call accepted.
  probeBody: (model) => ({
    model: claudeModel(model),
    max_tokens: 16,
    messages: userMessages("Reply with ok."),
    output_config: { effort: "low" },
  }),

  /* Tracer's history may open with a system-role message (its context) and
   * the turns may open with Tracer's own. A Claude conversation's first
   * message must be the user's, and a system message may not come first, so
   * system-role text joins the system prompt (after the cached instructions)
   * and leading assistant turns are dropped. */
  textBody({ model, system, messages, maxTokens, effort }) {
    const extra = [];
    const turns = [];
    for (const m of messages ?? []) {
      if (m?.role === "system") extra.push(String(m.content ?? ""));
      else if (m?.role === "user" || m?.role === "assistant") {
        if (!turns.length && m.role === "assistant") continue;
        turns.push({ role: m.role, content: m.content });
      }
    }
    const body = {
      model: claudeModel(model),
      max_tokens: maxTokens ?? DEFAULT_MAX_TOKENS,
      system: systemBlocks(system, ...extra),
      messages: turns,
    };
    if (effort) body.output_config = { effort: claudeEffort(effort) };
    return body;
  },

  /* The search is offered, never forced. `schema` (optional) is asked for in
   * the system prompt (see the header for why not output_config.format). */
  webSearchBody({ model, system, user, maxTokens, effort, schema, maxSearches }) {
    const body = {
      model: claudeModel(model),
      max_tokens: maxTokens ?? DEFAULT_MAX_TOKENS,
      system: schema ? systemBlocks(system, jsonInstruction(schema)) : systemBlocks(system),
      messages: userMessages(user),
      tools: [searchTool(maxSearches)],
    };
    if (effort) body.output_config = { effort: claudeEffort(effort) };
    if (schema) body[WANTS_JSON] = true;
    return body;
  },

  /* The desktop's source finder: a search that MUST happen. Not forced here;
   * an answer that made none is refused in checkComplete (header). */
  webSearchStructuredBody({ model, system, user, schema, maxTokens, effort, maxSearches }) {
    const body = anthropic.webSearchBody({ model, system, user, maxTokens, effort, schema, maxSearches });
    body[MUST_SEARCH] = true;
    return body;
  },

  /* One answer, resuming a paused search turn: the paused assistant content
   * goes back unchanged, and the merged answer carries every block and the
   * summed usage (each resume re-reads the prompt and is billed). One
   * deadline covers the whole call, as one request's would.
   *
   * Reads the global fetch at CALL time (the tests and the eval swap it).
   * Nothing is stored for later reading: Anthropic keeps no response state
   * to opt out of, as OpenAI's `store: false` does. Its own log retention is
   * separate, and PRIVACY.md must say it before this provider serves users. */
  async send(body, { key, timeoutMs }) {
    const deadline = Date.now() + timeoutMs;
    let json = await once(body, key, Math.max(1_000, deadline - Date.now()));
    for (let i = 0; json?.stop_reason === "pause_turn" && i < MAX_RESUMES; i++) {
      const next = { ...body, messages: [...body.messages, { role: "assistant", content: json.content ?? [] }] };
      const more = await once(next, key, Math.max(1_000, deadline - Date.now()));
      json = merge(json, more);
    }
    if (body[WANTS_JSON]) json[WANTS_JSON] = true;
    if (body[MUST_SEARCH]) json[MUST_SEARCH] = true;
    return json;
  },

  mapError(status, json) {
    const msg = String(json?.error?.message ?? "");
    const type = String(json?.error?.type ?? "");
    const code = String(json?.error?.details?.error_code ?? "");
    if (status === 401 || status === 403 || type === "authentication_error" || type === "permission_error") {
      return new CheckError("no_key", "Anthropic rejected the API key.", { status: 503 });
    }
    // Out of credit, or a spend limit reached: every retry fails until someone
    // acts, so it is `budget` (final, shown verbatim), worded as openai.js's.
    // A billing problem is a 402; a low balance or the organisation's own
    // spend limit is a 400 that says so; the tier's monthly cap is a 429 that
    // names enforced_spend_limit_reached.
    if (status === 402 || type === "billing_error" || code === "enforced_spend_limit_reached" ||
        (status === 400 && /credit balance|spend limit/i.test(msg))) {
      const e = new CheckError("budget", "Tracely's AI checks are paused while we top up our usage allowance. Please try again a little later.", { status: 503 });
      e.reason = "out_of_credit";
      return e;
    }
    if (status === 429) return new CheckError("rate_limit", "Anthropic rate limit reached — try again shortly.", { status: 429, retryAfter: 30 });
    if (status === 404 || type === "not_found_error") {
      return new CheckError("server", `Anthropic does not recognise that model. Fix CLAUDE_FOR_TIER in lib/providers/anthropic.js (Anthropic said: ${msg.slice(0, 120)})`, { status: 500 });
    }
    if (status >= 500) return new CheckError("server", "Anthropic had a server error — try again.", { status: 502 });
    return new CheckError("bad_request", msg || `Anthropic returned ${status}.`, { status: 502 });
  },

  checkComplete(json, what) {
    const stop = json?.stop_reason;
    if (stop === "max_tokens" || stop === "model_context_window_exceeded") {
      // The kind runFactCheck answers by splitting the batch (openai.js says why).
      throw new CheckError("truncated", `The ${what} response was truncated — try a smaller portion of text.`, { status: 502 });
    }
    if (json?.[MUST_SEARCH] && anthropic.webSearchCallsOf(json) === 0) {
      throw Object.assign(new CheckError("server", `The ${what} answered without searching the web — try again.`, { status: 502 }), { reason: "no_search" });
    }
  },

  /* The text blocks, in order. A refusal is its own error, as in openai.js.
   * When JSON was asked for in the prompt (a search with a schema), only the
   * text after the last search is the answer, and the JSON object is cut out
   * of it: a preamble or a code fence must not fail the parse. */
  extractText(json) {
    if (json?.stop_reason === "refusal") throw new CheckError("refusal", "The model declined this request.", { status: 502 });
    const blocks = json?.content ?? [];
    let from = 0;
    if (json?.[WANTS_JSON]) {
      for (let i = 0; i < blocks.length; i++) if (blocks[i]?.type === "web_search_tool_result" || blocks[i]?.type === "server_tool_use") from = i + 1;
    }
    let text = "";
    for (const b of blocks.slice(from)) if (b?.type === "text" && typeof b.text === "string") text += b.text;
    if (!json?.[WANTS_JSON]) return text;
    const start = text.indexOf("{");
    const end = text.lastIndexOf("}");
    return start !== -1 && end > start ? text.slice(start, end + 1) : text.trim();
  },

  /* The search results the answer CITED (`web_search_result_location`), the
   * counterpart of OpenAI's url_citation annotations: real URLs it read, the
   * backstop for findSources. */
  extractCitations(json) {
    const out = [];
    for (const b of json?.content ?? []) {
      for (const c of b?.citations ?? []) {
        if (c?.type === "web_search_result_location" && c.url) out.push({ url: c.url, title: c.title ?? "" });
      }
    }
    return out;
  },

  /* Normalised to the facade's shape: `cached` and `cacheWrite` are SUBSETS of
   * `input`. Anthropic reports them beside input_tokens, never inside it.
   * Thinking tokens are inside output_tokens already. */
  usageOf(json) {
    const u = json?.usage ?? {};
    const cached = u.cache_read_input_tokens ?? 0;
    const cacheWrite = u.cache_creation_input_tokens ?? 0;
    return { input: (u.input_tokens ?? 0) + cached + cacheWrite, output: u.output_tokens ?? 0, cached, cacheWrite };
  },

  /* Searches billed ($10 per 1,000; failed ones are not): the usage count, or
   * the web_search calls in the content when usage leaves it out. */
  webSearchCallsOf(json) {
    const n = Number(json?.usage?.server_tool_use?.web_search_requests);
    if (Number.isFinite(n)) return n;
    return (json?.content ?? []).filter((b) => b?.type === "server_tool_use" && b.name === "web_search").length;
  },

  // Claude's search has one action.
  webSearchActionsOf(json) {
    const n = anthropic.webSearchCallsOf(json);
    return n > 0 ? { search: n } : {};
  },

  /* What a request could be billed at most (lib/llm.js worstUsageOf): its
   * prompt, its output cap, and the searches it allows. */
  limitsOf(body) {
    const search = Array.isArray(body?.tools) ? body.tools.find((t) => t?.name === "web_search") : null;
    return {
      prompt: { system: body?.system, messages: body?.messages },
      maxOutput: body?.max_tokens,
      searches: search ? Number(search.max_uses) || 3 : 0,
    };
  },

  modelOf: (json) => json?.model,
};

async function once(body, key, timeoutMs) {
  let res;
  try {
    res = await fetch(API, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-api-key": key, "anthropic-version": API_VERSION },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    if (err?.name === "TimeoutError") throw new CheckError("timeout", "The model took too long to answer — try a smaller portion of text.", { status: 504 });
    throw new CheckError("network", "Could not reach Anthropic.", { status: 502 });
  }
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw anthropic.mapError(res.status, json);
  return json;
}

function merge(a, b) {
  const sum = (k) => (a?.usage?.[k] ?? 0) + (b?.usage?.[k] ?? 0);
  const searches = (a?.usage?.server_tool_use?.web_search_requests ?? 0) + (b?.usage?.server_tool_use?.web_search_requests ?? 0);
  return {
    ...b,
    content: [...(a?.content ?? []), ...(b?.content ?? [])],
    usage: {
      ...b?.usage,
      input_tokens: sum("input_tokens"),
      output_tokens: sum("output_tokens"),
      cache_read_input_tokens: sum("cache_read_input_tokens"),
      cache_creation_input_tokens: sum("cache_creation_input_tokens"),
      server_tool_use: { ...b?.usage?.server_tool_use, web_search_requests: searches },
    },
  };
}
