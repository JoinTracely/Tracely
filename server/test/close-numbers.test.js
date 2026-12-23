/* A number the check remembers slightly differently is looked up, never
 * called wrong from memory (lib/factcheck.js closeNumbers, lib/claimFigures.js
 * closeNumberFix). Owner, 2026-12-23, after PISA 2022's reading average, 476
 * and cited to the OECD, came back "false" with 472, that year's mathematics:
 * "stopping Tracely from 'correcting' numbers that are already right". Live
 * on 20 published statistics it was 8 of 80, every one within 1%. */
import test from "node:test";
import assert from "node:assert/strict";

process.env.OPENAI_API_KEY = "sk-test-not-a-real-key";
const { closeNumbers, runFactCheck } = await import("../lib/factcheck.js");
const { closeNumberFix } = await import("../lib/claimFigures.js");

const PISA = "In PISA 2022, students across OECD countries averaged 476 points in reading (OECD, 2023).";
const false_ = (id, revision) => ({ id, verdict: "false", explanation: "x", revision, confidence: "high", basis: "The average was otherwise." });

test("the live false alarms: each becomes 'questionable', which is looked up, with no rewrite to paste", () => {
  const rows = [
    [PISA, PISA.replace("476", "472")],
    ["American fourth graders averaged 217 in reading on the 2022 NAEP.", "American fourth graders averaged 216 in reading on the 2022 NAEP."],
    ["American eighth graders averaged 274 in mathematics on the 2022 NAEP (NCES, 2022).", "American eighth graders averaged 273 in mathematics on the 2022 NAEP (NCES, 2022)."],
    ["The United States confirmed 1,274 measles cases in 2019 (CDC, 2020).", "The United States confirmed 1,282 measles cases in 2019 (CDC, 2020)."],
  ];
  const out = closeNumbers(rows.map(([, r], i) => false_(`s${i}`, r)), rows.map(([text], i) => ({ id: `s${i}`, text })));
  assert.deepEqual(out.map((f) => [f.verdict, f.revision, f.confidence]), rows.map(() => ["questionable", "", "medium"]));
  assert.equal(out[0].explanation, "This number looks slightly off: 472 may be right, not 476.");
  assert.match(out[3].explanation, /1,282 may be right, not 1,274/);
});

test("a number that is really wrong stays 'false', with its fix", () => {
  for (const [was, now] of [
    ["Humans normally have 24 pairs of chromosomes.", "Humans normally have 23 pairs of chromosomes."],
    ["The United States Senate has 102 members.", "The United States Senate has 100 members."],
    ["A marathon is 25.2 miles long.", "A marathon is 26.2 miles long."],
    ["Gold has the atomic number 78.", "Gold has the atomic number 79."],
    ["Mount Everest is about 8,611 meters tall.", "Mount Everest is about 8,849 meters tall."],
    ["In PISA 2022, students across OECD countries averaged 512 points in reading (OECD, 2023).", PISA],
  ]) {
    const f = false_("a", now);
    assert.equal(closeNumbers([f], [{ id: "a", text: was }])[0], f, was);
  }
});

test("a date is never a close number, and nor is a rewrite that changes anything else", () => {
  assert.equal(closeNumberFix("The war ended in 1944.", "The war ended in 1945."), null);
  assert.equal(closeNumberFix("The spacecraft landed on the Moon in 1975.", "The spacecraft landed on the Moon in 1969."), null);
  assert.equal(closeNumberFix("Apollo 11 landed on July 21, 1969.", "Apollo 11 landed on July 20, 1969."), null);
  assert.equal(closeNumberFix("The country confirmed 1,274 measles cases in 2018.", "The country confirmed 1,282 measles cases in 2019."), null, "its year changed too");
  assert.equal(closeNumberFix("NASA counted 476 planets.", "The OECD counted 472 planets."), null, "its words changed too");
  assert.equal(closeNumberFix(PISA, PISA), null);
  assert.equal(closeNumberFix(PISA, ""), null);
  assert.equal(closeNumberFix("It fell from 476 to 300 points.", "It fell from 472 to 350 points."), null, "one of its two numbers is far off");
  assert.deepEqual(closeNumberFix("Income was $74,580 in 2022.", "Income was $74,600 in 2022."), [{ was: "74,580", now: "74,600" }]);
});

test("only a 'false' with a rewrite is read, and nothing else is touched", () => {
  const list = [{ id: "a", verdict: "accurate", explanation: "", revision: "", confidence: "medium" }, { ...false_("b", ""), revision: "" }, { ...false_("c", PISA.replace("476", "472")), verdict: "incoherent" }, false_("gone", PISA)];
  assert.deepEqual(closeNumbers(list, ["a", "b", "c"].map((id) => ({ id, text: PISA }))), list);
  assert.deepEqual(closeNumbers(null, null), []);
});

test("the check itself applies it", async () => {
  globalThis.fetch = async () => ({ ok: true, json: async () => ({ status: "completed", model: "gpt-5.6-luna", output: [], usage: { input_tokens: 10, output_tokens: 5 },
    output_text: JSON.stringify({ findings: [{ id: "a", verdict: "false", basis: "The OECD average was 472.", explanation: "OECD reports 472.", revision: PISA.replace("476", "472"), confidence: "high" }] }) }) });
  const { findings } = await runFactCheck({ text: PISA, sentences: [{ id: "a", text: PISA }], model: "gpt-5.6-luna" });
  assert.equal(findings[0].verdict, "questionable");
  assert.equal(findings[0].revision, "");
});
