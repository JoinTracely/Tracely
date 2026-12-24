/* A lone sentence the check called accurate is asked about once more
 * (lib/secondLook.js, lib/factcheck.js checkBatch). 2026-12-23, live: "Sydney
 * is the capital of Australia." came back "accurate" in 9 of 13 checks. */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";

process.env.OPENAI_API_KEY = "sk-test-not-a-real-key";
const { runFactCheck } = await import("../lib/factcheck.js");
const { standsAlone, headingOf, secondLookText, wantsSecondLook, settleSecondLook, SECOND_LOOK_TIMEOUT_MS } = await import("../lib/secondLook.js");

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
    for (const [shardTimeoutMs, want] of [[30_000, SECOND_LOOK_TIMEOUT_MS], [undefined, SECOND_LOOK_TIMEOUT_MS], [5_000, 5_000]]) {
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

test("no second look: another verdict, more than one sentence, no room, or a route with its own ceiling", async () => {
  const one = [{ id: "a", text: SYDNEY }];
  let calls = stub(wrong("a"));
  await check(SYDNEY, one);
  assert.equal(calls.length, 1, "already false");

  calls = stub([{ id: "a", verdict: "accurate" }, { id: "b", verdict: "accurate" }]);
  await check(SYDNEY, [...one, { id: "b", text: "Canberra is a city in Australia." }]);
  assert.equal(calls.length, 1, "two sentences");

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
