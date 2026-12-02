/**
 * The Anthropic provider (lib/providers/anthropic.js) through the facade,
 * with the vendor stubbed. It serves nothing unless
 * TRACELY_LLM_PROVIDER=anthropic, so these pin what a measurement or a later
 * switch would send and read: the Messages API body, the model each wire id
 * becomes, usage normalised to the facade's shape (cache counts inside
 * `input`), the error kinds the extension shows, and the two places Claude
 * is bridged rather than mapped (a search that must answer JSON, a search
 * that must happen).
 */
import test from "node:test";
import assert from "node:assert/strict";
import { CLAUDE_FOR_TIER, claudeModel, toClaudeSchema } from "../lib/providers/anthropic.js";
import { MODEL_TIERS } from "../lib/llm.js";

let n = 0;
const fresh = () => import(`../lib/llm.js?anthropic=${n++}`); // effort state is per module instance
const ok = (json) => ({ ok: true, status: 200, json: async () => json });
const bad = (status, json) => ({ ok: false, status, json: async () => json });
const SCHEMA = { type: "object", properties: { a: { type: "string" } }, required: ["a"], additionalProperties: false };

function stub(...replies) {
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url, headers: init.headers, body: JSON.parse(init.body) });
    const r = replies.shift();
    if (r instanceof Error) throw r;
    return r;
  };
  return calls;
}
const kindOf = async (p) => p.then(() => null, (e) => ({ kind: e.kind, status: e.status, message: e.message, retryAfter: e.retryAfter, reason: e.reason, llm: e.llm }));
const answer = (content, extra = {}) => ({ model: "claude-haiku-5-5", stop_reason: "end_turn", content, usage: { input_tokens: 10, output_tokens: 5 }, ...extra });
const text = (t, citations) => ({ type: "text", text: t, ...(citations ? { citations } : {}) });

test.beforeEach(() => {
  process.env.TRACELY_LLM_PROVIDER = "anthropic";
  process.env.ANTHROPIC_API_KEY = "sk-ant-test";
  delete process.env.TRACELY_PROMPT_CACHE_RETENTION;
});
test.after(() => {
  delete process.env.TRACELY_LLM_PROVIDER;
  delete process.env.ANTHROPIC_API_KEY;
});

test("each wire id becomes its tier's Claude model; a claude-* id passes through", () => {
  assert.equal(claudeModel(MODEL_TIERS.fast), CLAUDE_FOR_TIER.fast);
  assert.equal(claudeModel(MODEL_TIERS.thorough), CLAUDE_FOR_TIER.thorough);
  assert.equal(claudeModel("gpt-5.6-terra"), CLAUDE_FOR_TIER.fast, "a retired id reads as fast, as LEGACY_MODEL_TIER says");
  assert.equal(claudeModel("claude-opus-5-5"), "claude-opus-5-5");
});

test("structuredCall sends a Messages API body: cached system, json_schema format, Claude's effort", async () => {
  process.env.TRACELY_PROMPT_CACHE_RETENTION = "24h";
  const llm = await fresh();
  const calls = stub(ok(answer([{ type: "thinking", thinking: "" }, text('{"a":"x"}')])));
  const out = await llm.structuredCall({ model: MODEL_TIERS.fast, system: "SYS", user: "U", schema: SCHEMA, maxTokens: 99, what: "w", effort: "minimal", cacheKey: "k" });
  assert.deepEqual(out.parsed, { a: "x" });
  assert.equal(out.model, "claude-haiku-5-5");
  const { url, headers, body } = calls[0];
  assert.equal(url, "https://api.anthropic.com/v1/messages");
  assert.equal(headers["x-api-key"], "sk-ant-test");
  assert.equal(headers["anthropic-version"], "2026-10-21");
  assert.deepEqual(body, {
    model: "claude-haiku-5-5",
    max_tokens: 99,
    system: [{ type: "text", text: "SYS", cache_control: { type: "ephemeral" } }],
    messages: [{ role: "user", content: "U" }],
    output_config: { format: { type: "json_schema", schema: SCHEMA }, effort: "low" },
  }, "minimal becomes low; the OpenAI cache key and retention are never sent");
});

test("the thorough wire id runs on Sonnet", async () => {
  const llm = await fresh();
  const calls = stub(ok(answer([text('{"a":"x"}')], { model: "claude-sonnet-5-5" })));
  await llm.structuredCall({ model: MODEL_TIERS.thorough, system: "S", user: "U", schema: SCHEMA, what: "w" });
  assert.equal(calls[0].body.model, "claude-sonnet-5-5");
  assert.equal(calls[0].body.max_tokens, 16_000, "no maxTokens: Anthropic requires one");
});

test("schema keywords Claude refuses are dropped from a copy; property names are kept", () => {
  const schema = {
    type: "object",
    properties: {
      items: { type: "array", minItems: 1, maxItems: 6, items: { type: "string", maxLength: 9 } },
      many: { type: "array", minItems: 2, items: { type: "integer", minimum: 0, maximum: 5 } },
      maxItems: { type: "string" },
    },
    required: ["items", "many", "maxItems"],
    additionalProperties: false,
  };
  const out = toClaudeSchema(schema);
  assert.deepEqual(out.properties.items, { type: "array", minItems: 1, items: { type: "string" } });
  assert.deepEqual(out.properties.many, { type: "array", items: { type: "integer" } });
  assert.deepEqual(out.properties.maxItems, { type: "string" }, "a property NAMED like a keyword stays");
  assert.equal(schema.properties.items.maxItems, 6, "the caller's schema is not changed");
});

test("usage puts cache reads and writes inside input, as the facade expects, and prices at Claude's rates", async () => {
  const llm = await fresh();
  stub(ok(answer([text('{"a":"x"}')], { usage: { input_tokens: 100, cache_read_input_tokens: 1500, cache_creation_input_tokens: 400, output_tokens: 50 } })));
  const out = await llm.structuredCall({ schema: SCHEMA, what: "w" });
  assert.deepEqual(out.usage, { input: 2000, output: 50, cached: 1500, cacheWrite: 400 });
  // 100 fresh at $0.10, 1,500 reads at $0.01, 400 writes at $0.125, 50 out at $0.50 (per 1M).
  const dollars = (100 * 0.10 + 1500 * 0.01 + 400 * 0.125 + 50 * 0.50) / 1e6;
  assert.equal(llm.costMicroCents(out.model, out.usage), Math.round(dollars * 100 * 1e6));
});

test("textCall moves system-role history into the system prompt and drops leading assistant turns", async () => {
  const llm = await fresh();
  const calls = stub(ok(answer([text("  hi  ")])));
  const out = await llm.textCall({
    system: "TRACER", what: "tracer", maxTokens: 50,
    messages: [{ role: "system", content: "CTX" }, { role: "assistant", content: "hello" }, { role: "user", content: "q1" }, { role: "assistant", content: "a1" }, { role: "user", content: "q2" }],
  });
  assert.equal(out.text, "hi");
  const { body } = calls[0];
  assert.deepEqual(body.system, [{ type: "text", text: "TRACER", cache_control: { type: "ephemeral" } }, { type: "text", text: "CTX" }]);
  assert.deepEqual(body.messages.map((m) => m.role), ["user", "assistant", "user"]);
  assert.equal(body.output_config.effort, "low");
});

const searchAnswer = (searches, blocks, extra = {}) => answer([
  { type: "server_tool_use", id: "srvtoolu_1", name: "web_search", input: { query: "q" } },
  { type: "web_search_tool_result", tool_use_id: "srvtoolu_1", content: [{ type: "web_search_result", url: "https://a.org/x", title: "A" }] },
  ...blocks,
], { usage: { input_tokens: 10, output_tokens: 5, server_tool_use: { web_search_requests: searches } }, ...extra });

test("a web search with a schema asks for JSON in the prompt, never output_config.format, and returns only the JSON", async () => {
  const llm = await fresh();
  const cite = [{ type: "web_search_result_location", url: "https://a.org/x", title: "A", cited_text: "q" }];
  const calls = stub(ok(answer([
    text("Let me search."),
    { type: "server_tool_use", id: "srvtoolu_1", name: "web_search", input: { query: "q" } },
    { type: "web_search_tool_result", tool_use_id: "srvtoolu_1", content: [] },
    text('```json\n{"sources":['),
    text('{"url":"https://a.org/x"}', cite),
    text("]}\n```"),
  ], { usage: { input_tokens: 10, output_tokens: 5, server_tool_use: { web_search_requests: 1 } } })));
  const out = await llm.webSearchCall({ system: "S", user: "U", maxTokens: 10, what: "source search", schema: SCHEMA, maxSearches: 3 });
  assert.equal(out.text, '{"sources":[{"url":"https://a.org/x"}]}', "the preamble and the code fence are cut away");
  assert.deepEqual(out.citations, [{ url: "https://a.org/x", title: "A" }]);
  assert.equal(out.webSearchCalls, 1);
  assert.deepEqual(out.webSearchActions, { search: 1 });
  const { body } = calls[0];
  assert.deepEqual(body.tools, [{ type: "web_search_20250305", name: "web_search", max_uses: 3 }]);
  assert.equal(body.output_config, undefined, "no effort was asked for, and no format rides along with the tool");
  assert.equal(body.system.length, 2);
  assert.match(body.system[1].text, /^Answer with one JSON object and nothing else/);
  assert.ok(body.system[1].text.endsWith(JSON.stringify(SCHEMA)));
});

test("a web search without a schema returns every text block as it came", async () => {
  const llm = await fresh();
  stub(ok(searchAnswer(1, [text("plain "), text("answer")], {})));
  const out = await llm.webSearchCall({ system: "S", user: "U", what: "w" });
  assert.equal(out.text, "plain answer");
});

test("the desktop's search must happen: an answer that made none is refused, and still billed", async () => {
  const llm = await fresh();
  stub(ok(answer([text('{"a":"x"}')])));
  const e = await kindOf(llm.webSearchStructuredCall({ system: "S", user: "U", schema: SCHEMA, what: "find sources", maxSearches: 4 }));
  assert.equal(e.kind, "server");
  assert.equal(e.reason, "no_search");
  assert.deepEqual(e.llm.usage, { input: 10, output: 5, cached: 0, cacheWrite: 0 });
  stub(ok(searchAnswer(2, [text('{"a":"y"}')])));
  const out = await llm.webSearchStructuredCall({ system: "S", user: "U", schema: SCHEMA, what: "find sources" });
  assert.deepEqual(out.parsed, { a: "y" });
  assert.equal(out.webSearchCalls, 2);
});

test("a paused search turn is resumed with its content, and the answer merges content, usage and searches", async () => {
  const llm = await fresh();
  const calls = stub(
    ok(searchAnswer(1, [], { stop_reason: "pause_turn" })),
    ok(answer([text('{"a":"z"}')], { usage: { input_tokens: 30, output_tokens: 7, cache_read_input_tokens: 4, server_tool_use: { web_search_requests: 1 } } })),
  );
  const out = await llm.webSearchStructuredCall({ system: "S", user: "U", schema: SCHEMA, what: "find sources" });
  assert.deepEqual(out.parsed, { a: "z" });
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[1].body.messages.map((m) => m.role), ["user", "assistant"]);
  assert.equal(calls[1].body.messages[1].content[0].type, "server_tool_use");
  assert.equal(out.webSearchCalls, 2);
  assert.deepEqual(out.usage, { input: 44, output: 12, cached: 4, cacheWrite: 0 });
});

test("every HTTP failure maps to a kind the extension already handles", async () => {
  const llm = await fresh();
  const cases = [
    [bad(401, { type: "error", error: { type: "authentication_error", message: "invalid x-api-key" } }), { kind: "no_key", status: 503 }],
    [bad(402, { type: "error", error: { type: "billing_error", message: "billing" } }), { kind: "budget", status: 503, reason: "out_of_credit" }],
    [bad(400, { type: "error", error: { type: "invalid_request_error", message: "Your credit balance is too low to access the Anthropic API." } }), { kind: "budget", status: 503, reason: "out_of_credit" }],
    [bad(429, { type: "error", error: { type: "rate_limit_error", message: "cap", details: { error_code: "enforced_spend_limit_reached" } } }), { kind: "budget", status: 503, reason: "out_of_credit" }],
    [bad(429, { type: "error", error: { type: "rate_limit_error", message: "slow down" } }), { kind: "rate_limit", status: 429, retryAfter: 30 }],
    [bad(404, { type: "error", error: { type: "not_found_error", message: "model: claude-x" } }), { kind: "server", status: 500 }],
    [bad(529, { type: "error", error: { type: "overloaded_error", message: "Overloaded" } }), { kind: "server", status: 502 }],
    [bad(400, { type: "error", error: { type: "invalid_request_error", message: "messages: bad" } }), { kind: "bad_request", status: 502 }],
  ];
  for (const [reply, want] of cases) {
    stub(reply);
    const e = await kindOf(llm.structuredCall({ schema: SCHEMA, what: "w", effort: "low" }));
    for (const [k, v] of Object.entries(want)) assert.equal(e[k], v, `${reply.status} ${k}`);
  }
  stub(bad(404, { type: "error", error: { type: "not_found_error", message: "model: claude-x" } }));
  assert.match((await kindOf(llm.structuredCall({ schema: SCHEMA, what: "w" }))).message, /Fix CLAUDE_FOR_TIER in lib\/providers\/anthropic\.js/);
  stub(new TypeError("fetch failed"));
  assert.deepEqual(await kindOf(llm.structuredCall({ schema: SCHEMA, what: "w" })).then(({ kind, message }) => ({ kind, message })), { kind: "network", message: "Could not reach Anthropic." });
});

test("truncation and refusal are their own kinds", async () => {
  const llm = await fresh();
  stub(ok(answer([text('{"a"')], { stop_reason: "max_tokens" })));
  assert.equal((await kindOf(llm.structuredCall({ schema: SCHEMA, what: "fact check" }))).kind, "truncated");
  stub(ok(answer([], { stop_reason: "refusal", stop_details: { type: "refusal", category: null } })));
  assert.equal((await kindOf(llm.structuredCall({ schema: SCHEMA, what: "fact check" }))).kind, "refusal");
});

test("a 400 that blames effort retries once without it", async () => {
  const llm = await fresh();
  const calls = stub(
    bad(400, { type: "error", error: { type: "invalid_request_error", message: "output_config.effort: not supported" } }),
    ok(answer([text('{"a":"x"}')])),
  );
  const out = await llm.structuredCall({ schema: SCHEMA, what: "w", effort: "medium" });
  assert.deepEqual(out.parsed, { a: "x" });
  assert.equal(calls[0].body.output_config.effort, "medium");
  assert.equal(calls[1].body.output_config.effort, undefined);
  assert.ok(calls[1].body.output_config.format, "the format stays");
});

test("a search that times out is charged its worst case from Claude's body, searches included", async () => {
  const llm = await fresh();
  stub(Object.assign(new Error("t"), { name: "TimeoutError" }));
  const e = await kindOf(llm.webSearchCall({ system: "S", user: "U", maxTokens: 3000, what: "source search", maxSearches: 3 }));
  assert.equal(e.kind, "timeout");
  assert.equal(e.llm.webSearchCalls, 3);
  assert.equal(e.llm.usage.output, 3000);
  assert.ok(e.llm.usage.input > 36_000, "three searches' pages plus the prompt");
  assert.equal(e.llm.estimated, true);
});

test("no key is a 503 naming ANTHROPIC_API_KEY, and nothing is sent", async () => {
  delete process.env.ANTHROPIC_API_KEY;
  const llm = await fresh();
  const calls = stub(ok(answer([text("{}")])));
  const e = await kindOf(llm.structuredCall({ schema: SCHEMA, what: "w" }));
  assert.equal(e.kind, "no_key");
  assert.match(e.message, /ANTHROPIC_API_KEY/);
  assert.equal(calls.length, 0);
});

test("the probe sends the smallest request to Claude", async () => {
  const llm = await fresh();
  const calls = stub(ok(answer([text("ok")], { stop_reason: "max_tokens" })));
  const r = await llm.probeProvider();
  assert.equal(r.ok, true);
  assert.deepEqual(calls[0].body, { model: "claude-haiku-5-5", max_tokens: 16, messages: [{ role: "user", content: "Reply with ok." }], output_config: { effort: "low" } });
});

test("unset, the provider is still OpenAI", async () => {
  delete process.env.TRACELY_LLM_PROVIDER;
  process.env.OPENAI_API_KEY = "sk-test";
  const llm = await fresh();
  const calls = stub(ok({ output_text: '{"a":"x"}' }));
  await llm.structuredCall({ schema: SCHEMA, what: "w" });
  assert.equal(calls[0].url, "https://api.openai.com/v1/responses");
});
