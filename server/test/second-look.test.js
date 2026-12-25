/* A lone sentence the check called accurate is asked about once more
 * (lib/secondLook.js, lib/factcheck.js checkBatch). 2026-12-23, live: "Sydney
 * is the capital of Australia." came back "accurate" in 9 of 13 checks. */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";

process.env.OPENAI_API_KEY = "sk-test-not-a-real-key";
const { runFactCheck } = await import("../lib/factcheck.js");
const { standsAlone, headingOf, secondLookText, wantsSecondLook, settleSecondLook, specific, paragraphOf, paragraphLookText, secondLooks, SECOND_LOOK_TIMEOUT_MS, SECOND_LOOKS_MAX, SECOND_LOOK_MAX_TOKENS, SECOND_LOOK_PARAGRAPH } = await import("../lib/secondLook.js");

const SYDNEY = "Sydney is the capital of Australia.";
const wrong = (id, extra = {}) => ({ id, verdict: "false", basis: "Canberra is the capital of Australia.", explanation: "Australia's capital is Canberra, not Sydney.", revision: "Canberra is the capital of Australia.", confidence: "high", ...extra });

/* Answers the calls in turn, from `answers`: a finding, or an HTTP status that fails. */
function stub(...answers) {
  const calls = [];
  globalThis.fetch = async (_url, opts) => {
    const body = JSON.parse(opts.body);
    calls.push(body);
    const a = answers[calls.length - 1];
    if (typeof a === "number") return { ok: false, status: a, json: async () => ({ error: { message: "boom" } }) };
    const list = Array.isArray(a) ? a : [a];
    return { ok: true, json: async () => ({ status: "completed", model: body.model, output_text: JSON.stringify({ findings: list }), output: [], usage: { input_tokens: 1000, output_tokens: 28 } }) };
  };
  return calls;
}
const check = (text, sentences, opts = {}) => runFactCheck({ text, sentences, effort: "medium", ...opts });

test("a plain false fact passed as accurate is caught by the second look, with its fix and both calls' cost", async () => {
  const calls = stub({ id: "a", verdict: "accurate" }, wrong("a"));
  const r = await check(`Notes\n${SYDNEY}`, [{ id: "a", text: SYDNEY }]);
  assert.equal(calls.length, 2);
  assert.deepEqual(r.findings.map((f) => [f.id, f.verdict, f.revision]), [["a", "false", "Canberra is the capital of Australia."]]);
  assert.equal(r.usage.input, 2000);
  assert.equal(r.usage.output, 56);
  assert.ok(calls[1].input.includes(`Sydney, Australia\n${SYDNEY}`), "under a heading of its own names");
  assert.ok(!calls[1].input.includes("Notes"), "and none of the document");
  assert.equal(calls[1].instructions, calls[0].instructions, "the check's own instructions, unchanged");
  assert.deepEqual(calls[1].reasoning, calls[0].reasoning);
});

test("only a grounded 'false' changes the answer; anything else, or a failed call, leaves it", async () => {
  for (const second of [
    { id: "a", verdict: "accurate" }, { id: "a", verdict: "no_claim" },
    { id: "a", verdict: "needs_citation", basis: "A reference work would say.", explanation: "Needs a source.", revision: "", confidence: "medium" },
    { id: "a", verdict: "questionable", basis: "It cannot be settled here.", explanation: "Not settled.", revision: "", confidence: "low" },
    wrong("a", { basis: "" }), // no fact named: the check demotes it to a doubt
    wrong("someone-else"),
    500,
  ]) {
    const calls = stub({ id: "a", verdict: "accurate" }, second);
    const r = await check(`Notes\n${SYDNEY}`, [{ id: "a", text: SYDNEY }]);
    assert.equal(calls.length, 2);
    assert.deepEqual(r.findings.map((f) => [f.id, f.verdict]), [["a", "accurate"]], JSON.stringify(second));
  }
});

test("the second look never holds a finished answer for long: its own short limit, and a timeout leaves the first", async () => {
  const real = AbortSignal.timeout;
  const limits = [];
  AbortSignal.timeout = (ms) => { limits.push(ms); return real.call(AbortSignal, ms); };
  try {
    for (const [shardTimeoutMs, want] of [[30_000, SECOND_LOOK_TIMEOUT_MS], [undefined, SECOND_LOOK_TIMEOUT_MS], [3_000, 3_000]]) {
      limits.length = 0;
      const calls = stub({ id: "a", verdict: "accurate" });
      const answer = globalThis.fetch;
      globalThis.fetch = (url, opts) => (calls.length ? Promise.reject(new DOMException("timed out", "TimeoutError")) : answer(url, opts));
      const r = await check(SYDNEY, [{ id: "a", text: SYDNEY }], { shardTimeoutMs });
      assert.equal(limits.at(-1), want);
      assert.equal(limits.length, 2, "asked once, not again");
      assert.equal(r.findings[0].verdict, "accurate");
    }
  } finally { AbortSignal.timeout = real; }
});

test("a number within 1% stays a doubt in the second look too", async () => {
  const s = "American fourth graders averaged 217 in reading on the 2022 NAEP.";
  stub({ id: "a", verdict: "accurate" }, wrong("a", { revision: s.replace("217", "216") }));
  const r = await check(`Notes\n${s}`, [{ id: "a", text: s }]);
  assert.equal(r.findings[0].verdict, "accurate");
});

test("no second look: another verdict, nothing specific, no room, or a route with its own ceiling", async () => {
  const one = [{ id: "a", text: SYDNEY }];
  let calls = stub(wrong("a"));
  await check(SYDNEY, one);
  assert.equal(calls.length, 1, "already false");

  calls = stub([{ id: "a", verdict: "accurate" }, { id: "b", verdict: "no_claim" }]);
  await check("Rain falls.", [{ id: "a", text: "Rain falls from clouds." }, { id: "b", text: "I love Sydney." }]);
  assert.equal(calls.length, 1, "nothing named or counted, and no claim");

  calls = stub({ id: "a", verdict: "accurate" });
  const asked = [];
  const r = await check(SYDNEY, one, { admitCalls: (n) => { asked.push(n); return false; } });
  assert.deepEqual([calls.length, asked, r.findings[0].verdict], [1, [1], "accurate"], "the pool has no room");

  calls = stub({ id: "a", verdict: "accurate" });
  await check(SYDNEY, one, { maxTokens: 2000 });
  assert.equal(calls.length, 1, "Explain in depth and the try-out");
});

test("a sentence that needs its document, or carries a citation or a quotation, is not asked about alone", () => {
  for (const s of ["Sydney is the capital of Australia.", "Spiders have six legs.", "The human heart has three chambers.", "US troops landed in Normandy in 1944.", "A hexagon has five sides."]) assert.ok(standsAlone(s), s);
  for (const s of [
    "He was the second president of the United States.", "It has three moons.", "This war ended in 1944.", "Our team won the 2018 World Cup.",
    "Sydney is the capital of Australia (Smith, 2020).", "Mars has three moons [4].", "According to NASA, Mars has three moons.",
    "Nixon said \"I am not a crook\" in 1973.", "Is Sydney the capital of Australia?", "Sydney.", "",
    "The long and complicated history of the many cities that competed to become the capital of Australia ended in 1908 with the choice of Canberra.",
  ]) assert.ok(!standsAlone(s), s);
});

test("the heading names the subject and never states the claim", () => {
  assert.equal(headingOf(SYDNEY), "Sydney, Australia");
  assert.equal(headingOf("F. Scott Fitzgerald wrote The Grapes of Wrath."), "F. Scott Fitzgerald, The Grapes of Wrath");
  assert.equal(headingOf("The Berlin Wall fell in 1991."), "Berlin Wall");
  assert.equal(headingOf("A hexagon has five sides."), "Hexagon");
  assert.equal(secondLookText(` ${SYDNEY} `), `Sydney, Australia\n${SYDNEY}`);
});

/* Every answer production gave on 2026-12-24, put through the rule that ships:
 * eval/plainfacts/runs/2026-12-24-notes-and-post.json. Raise a number when a
 * change improves it. */
test("replayed: 7 of the 8 plain false facts that got through are caught, and no true one is changed", () => {
  const read = (f) => JSON.parse(readFileSync(new URL(`../../eval/plainfacts/${f}`, import.meta.url), "utf8"));
  const answers = Object.values(read("runs/2026-12-24-notes-and-post.json").answers);
  const texts = new Map(read("set.json").pairs.flatMap((p) => [p.false, p.true]).map((t) => [createHash("sha256").update(t).digest("hex").slice(0, 8), t]));
  const first = answers.filter((a) => a.how === "notes" || a.how === "post");
  // The server sends a "false" only with a basis; the saved answers leave the field out.
  const second = (id) => answers.filter((a) => a.how === "names" && a.sentences[0] === id).map((a) => ({ ...a.findings[0], basis: "recorded" }));
  const after = (a, again) => (wantsSecondLook([{ id: a.sentences[0], text: texts.get(a.sentences[0]) }], a.findings) ? settleSecondLook(a.findings[0], again) : a.findings[0]).verdict;
  assert.equal(first.length, 84);
  assert.equal(first.filter((a) => a.findings[0].verdict !== "false").length, 8);
  for (const round of [0, 1]) assert.deepEqual(first.map((a) => [a, after(a, second(a.sentences[0])[round])]).filter(([, v]) => v !== "false").map(([a, v]) => [texts.get(a.sentences[0]), v]), [[SYDNEY, "no_claim"]]);

  const trues = answers.filter((a) => a.how === "namesTrue");
  assert.equal(trues.length, 42);
  for (const a of trues) assert.equal(settleSecondLook({ id: a.sentences[0], verdict: "accurate" }, { ...a.findings[0], basis: "recorded" }).verdict, "accurate");
});

test("wantsSecondLook and settleSecondLook hold up on odd input", () => {
  assert.equal(wantsSecondLook([], []), false);
  assert.equal(wantsSecondLook([{ id: "a", text: SYDNEY }], []), false);
  const first = { id: "a", verdict: "accurate" };
  assert.equal(settleSecondLook(first, undefined), first);
});

/* ── sentences checked with others (2026-12-24) ─────────────────────────── */

const ESSAY = `The Sun\nSunlight takes about eight seconds to reach Earth. It warms the ground. Many people like the Sun.\nAnother paragraph names Canberra.`;
const GROUP = [
  { id: "a", text: "Sunlight takes about eight seconds to reach Earth." },
  { id: "b", text: "It warms the ground." },
  { id: "c", text: "Many people like the Sun." },
];
const minutes = { basis: "Sunlight takes about eight minutes to reach Earth.", explanation: "Minutes, not seconds.", revision: "Sunlight takes about eight minutes to reach Earth.", confidence: "high" };
/* The group's answer, then each second look's by the sentence it asks about. */
function stubGroup(group, looks) {
  const calls = [];
  globalThis.fetch = async (_url, opts) => {
    const body = JSON.parse(opts.body); calls.push(body);
    const ids = [...body.input.matchAll(/^\[(\w+)\]/gm)].map((m) => m[1]);
    const a = calls.length === 1 ? group : looks[ids[0]];
    if (typeof a === "number") return { ok: false, status: a, json: async () => ({ error: { message: "boom" } }) };
    return { ok: true, json: async () => ({ status: "completed", model: body.model, output_text: JSON.stringify({ findings: [a].flat() }), output: [], usage: { input_tokens: 100, output_tokens: 10 } }) };
  };
  return calls;
}

test("in a group, each specific sentence passed or only short of a citation is asked again by itself, with its paragraph", async () => {
  for (const passed of ["accurate", "needs_citation"]) {
    const calls = stubGroup([{ id: "a", verdict: passed, basis: "A textbook.", explanation: "x", revision: "", confidence: "low" }, { id: "b", verdict: "accurate" }, { id: "c", verdict: "no_claim" }], { a: { id: "a", verdict: "false", ...minutes } });
    const r = await check(ESSAY, GROUP);
    assert.equal(calls.length, 2, "only the sentence that counts something and was passed");
    assert.deepEqual(r.findings.map((f) => [f.id, f.verdict]), [["a", "false"], ["b", "accurate"], ["c", "no_claim"]]);
    assert.equal(r.findings[0].revision, minutes.revision);
    assert.ok(calls[1].input.includes("Sunlight, Earth\nSunlight takes about eight seconds to reach Earth. It warms the ground. Many people like the Sun."), "its names, then its paragraph");
    assert.ok(!calls[1].input.includes("Canberra"), "and not the rest of the document");
    assert.equal(calls[1].instructions, calls[0].instructions, "the check's own instructions, unchanged");
    assert.equal(calls[1].max_output_tokens, SECOND_LOOK_MAX_TOKENS);
    assert.deepEqual([r.usage.input, r.usage.output], [200, 20], "both calls are counted");
  }
});

test("in a group, a second look that agrees, doubts or fails leaves the first answer, and the others keep theirs", async () => {
  const s = [GROUP[0], { id: "d", text: "Canberra is the capital of Australia." }];
  for (const look of [{ id: "a", verdict: "accurate" }, { id: "a", verdict: "questionable", ...minutes }, { id: "a", verdict: "false", ...minutes, basis: "" }, 500]) {
    const calls = stubGroup([{ id: "a", verdict: "accurate" }, { id: "d", verdict: "accurate" }], { a: look, d: { id: "d", verdict: "accurate" } });
    const r = await check(ESSAY, s);
    assert.equal(calls.length, 3);
    assert.deepEqual(r.findings.map((f) => f.verdict), ["accurate", "accurate"]);
  }
});

test("the room asked for is the second looks' own; without it, or past the most a check gets, the first answers stand", async () => {
  const passed = GROUP.slice(0, 1).concat({ id: "d", text: "Canberra is the capital of Australia." });
  const asked = [];
  let calls = stubGroup(passed.map((x) => ({ id: x.id, verdict: "accurate" })), {});
  const r = await check(ESSAY, passed, { admitCalls: () => assert.fail("not a whole check's room"), admitLooks: (n) => { asked.push(n); return false; } });
  assert.deepEqual([asked, calls.length, r.findings.map((f) => f.verdict)], [[2], 1, ["accurate", "accurate"]]);

  const many = Array.from({ length: 40 }, (_, i) => ({ id: `m${i}`, text: `Town ${i} has ${i} wells.` }));
  let looks = 0;
  globalThis.fetch = async (_url, opts) => {
    const body = JSON.parse(opts.body), ids = [...body.input.matchAll(/^\[(\w+)\]/gm)].map((m) => m[1]);
    if (body.max_output_tokens === SECOND_LOOK_MAX_TOKENS) looks++;
    return { ok: true, json: async () => ({ status: "completed", model: body.model, output_text: JSON.stringify({ findings: ids.map((id) => ({ id, verdict: "accurate" })) }), output: [], usage: { input_tokens: 1, output_tokens: 1 } }) };
  };
  const all = await check(many.map((x) => x.text).join(" "), many);
  assert.equal(all.findings.length, 40);
  assert.equal(looks, SECOND_LOOKS_MAX);
});

test("the live check hears a group's other answers before the second looks, and each answer once", async () => {
  let release; const held = new Promise((r) => { release = r; });
  stubGroup([{ id: "a", verdict: "accurate" }, { id: "b", verdict: "accurate" }, { id: "c", verdict: "no_claim" }], { a: { id: "a", verdict: "false", ...minutes } });
  const inner = globalThis.fetch; let n = 0;
  globalThis.fetch = async (...a) => { if (++n === 2) await held; return inner(...a); };
  const heard = [];
  const done = check(ESSAY, GROUP, { onFindings: (l) => heard.push(l.map((f) => [f.id, f.verdict])) });
  for (let i = 0; i < 50 && !heard.length; i++) await new Promise((r) => setTimeout(r, 2));
  assert.deepEqual(heard, [[["b", "accurate"], ["c", "no_claim"]]]);
  release(); await done;
  assert.deepEqual(heard, [[["b", "accurate"], ["c", "no_claim"]], [["a", "false"]]]);
});

test("specific: a name, a number, a date or a quotation, and never a question", () => {
  for (const s of ["Sunlight takes about eight seconds to reach us.", "Shelley dedicated that edition to her husband, the poet Percy Shelley.", "The novel's line, 'All animals are equal,' is famous.", "It ended in 1944.", "In 1930, the act was signed."]) assert.ok(specific(s), s);
  for (const s of ["Rain falls from clouds.", "Inflation means that the same amount of money buys less.", "Did the war end in 1944?", "", null]) assert.ok(!specific(s), String(s));
});

test("a sentence's paragraph: its own lines, cut around it when long, itself when it is not there", () => {
  assert.equal(paragraphOf(ESSAY, "It warms the ground."), "Sunlight takes about eight seconds to reach Earth. It warms the ground. Many people like the Sun.");
  assert.equal(paragraphOf(ESSAY, "Not in it."), "Not in it.");
  assert.equal(paragraphOf("", "Alone."), "Alone.");
  const long = `${"before ".repeat(400)}The fact stands here. ${"after ".repeat(400)}`;
  const cut = paragraphOf(long, "The fact stands here.");
  assert.ok(cut.includes("before The fact stands here. after") && cut.length <= SECOND_LOOK_PARAGRAPH);
  assert.equal(paragraphLookText("The Berlin Wall fell in 1991.", "x\nThe Berlin Wall fell in 1991. It was cold.\ny"), "Berlin Wall\nThe Berlin Wall fell in 1991. It was cold.");
  assert.deepEqual(secondLooks([], [], ""), []);
});
