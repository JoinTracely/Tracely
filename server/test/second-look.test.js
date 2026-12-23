/* A lone sentence the check called accurate is asked about once more
 * (lib/secondLook.js, lib/factcheck.js checkBatch). 2026-12-23, live: "Sydney
 * is the capital of Australia." came back "accurate" in 9 of 13 checks. */
import test from "node:test";
import assert from "node:assert/strict";

process.env.OPENAI_API_KEY = "sk-test-not-a-real-key";
const { runFactCheck } = await import("../lib/factcheck.js");
const { standsAlone, headingOf, secondLookText, wantsSecondLook, settleSecondLook } = await import("../lib/secondLook.js");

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

test("wantsSecondLook and settleSecondLook hold up on odd input", () => {
  assert.equal(wantsSecondLook([], []), false);
  assert.equal(wantsSecondLook([{ id: "a", text: SYDNEY }], []), false);
  const first = { id: "a", verdict: "accurate" };
  assert.equal(settleSecondLook(first, undefined), first);
});
