/* The year rule for source receipts (lib/claimFigures.js yearsShown): when a
 * sentence states a year, a source backs it only if that year is somewhere in
 * what the source shows. Measured on luna's own answers with
 * `node eval/goldset/years.mjs`; the sentences below are from that set or
 * written for the test. */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { yearsOf, yearsShown } from "../lib/claimFigures.js";
import { applyVerdicts, applyCoverage } from "../lib/sourceVerify.js";

const years = (t) => yearsOf(t).map((y) => (y.is === "exact" ? "" : `${y.is} `) + y.year);
const ok = (claim, shown) => yearsShown(claim, shown).ok;

test("the years a sentence states", () => {
  assert.deepEqual(years("He died at his home in 1894."), ["1894"]);
  assert.deepEqual(years("She was born November 27, 1966, and the study ran from 1939-1945."), ["1966", "1939", "1945"]);
  assert.deepEqual(years("In 1500 people still copied books by hand."), ["1500"], "a cue makes it a year, whatever follows");
  assert.deepEqual(years("Following \"Tokyo Raiders\" (2000) and \"Seoul Raiders\" (2010)."), ["2000", "2010"], "after a title, the year that work came out");
  assert.deepEqual(years("Rates rose after 2020, before May 2004 and around 1760, circa 1600."), ["after 2020", "before 2004", "near 1760", "near 1600"]);
});

test("not a sentence's own years: a citation's, a decade, a count, a price, a code, a title that is a number", () => {
  for (const t of [
    "Screens harm sleep (Smith, 2019).",
    "Orben and Przybylski (2019) found a small effect.",
    "People weigh losses more (Kahneman and Tversky, 1979; Smith et al., 2004, p. 12).",
    "Losses loom larger [Smith et al., 2019].",
    "Rents rose through the 1990s.",
    "About 1500 people attended.",
    "It cost $2000, up 2019% from 2,019.",
    "GPT-2020 was a joke.",
    "Orwell’s “1984” is about surveillance.",
  ]) assert.deepEqual(years(t), [], t);
});

test("shown: the year itself, a short range, or for after / before / around a year that meets it", () => {
  assert.equal(ok("Harney died at his home in 1894.", "Harney died at his home in Mississippi in 1889."), false);
  assert.deepEqual(yearsShown("Harney died in 1894.", "He died in 1889.").missing, [1894]);
  assert.equal(ok("Harney died at his home in 1889.", "Harney died at his home in Mississippi in 1889."), true);
  assert.equal(ok("Pupils sat it in 2012.", "the 2011–12 school year"), true);
  assert.equal(ok("It closed in 2009.", "Posted 2014-09-01"), false, "a date is not a range");
  assert.equal(ok("Vacancies hit record highs after 2020.", "Vacancy reached a record in 2024."), true);
  assert.equal(ok("Vacancies hit record highs after 2020.", "Vacancy reached a record in 2016."), false);
  assert.equal(ok("It was settled before 1700.", "The first houses went up in 1652."), true);
  assert.equal(ok("He was born around 1760.", "He was born in 1757."), true);
  assert.equal(ok("He was born around 1760.", "He was born in 1721."), false);
  assert.equal(ok("Harney died in 1894.", "Harney died at his home."), false, "no year at all does not show one");
  assert.deepEqual(yearsShown("The effect is small (Smith, 2019).", "No date here."), { ok: true, missing: [] });
});

const HARNEY = "William S. Harney died at his home in 1894.";
const judge = (claim, source, texts, verdict = {}) => {
  const s = { stance: "context", ...source };
  const passages = texts.map((text) => ({ from: "page", text }));
  const t = applyVerdicts([s], [{ i: 0, passages }], [{ id: 0, verdict: "backs", quote: texts[0], ...verdict }], claim);
  return { s, t };
};

test("a backs whose source never shows the sentence's year is on the topic, with no receipt", () => {
  const { s, t } = judge(HARNEY, { title: "General Harney" }, ["William S. Harney died at his home in 1889"]);
  assert.equal(t.years, 1);
  assert.equal(t.figures, 0);
  assert.deepEqual(s, { stance: "context", title: "General Harney", verified: true, readFrom: "page" });
});

test("the year counts wherever the source shows it: another passage, the title, or its own year or date", () => {
  const quote = "William S. Harney died at his home";
  assert.equal(judge(HARNEY, { title: "Harney" }, [quote, "The funeral of 1894 drew a crowd."]).s.stance, "supports");
  assert.equal(judge(HARNEY, { title: "Harney dies, 1894" }, [quote]).s.stance, "supports");
  assert.equal(judge(HARNEY, { title: "Harney", year: 1894 }, [quote]).s.stance, "supports");
  assert.equal(judge(HARNEY, { title: "Harney", date: "1894-05-10" }, [quote]).s.stance, "supports");
  assert.equal(judge(HARNEY, { title: "Harney", year: 2004 }, [quote]).s.stance, "context");
});

test("a citation's year, a contradiction and an older caller are untouched", () => {
  const quote = "People weigh losses more heavily than equal gains";
  assert.equal(judge("People weigh losses more than gains (Kahneman and Tversky, 1979).", { title: "Loss aversion" }, [quote]).s.stance, "supports");
  assert.equal(judge(HARNEY, { title: "Harney" }, ["William S. Harney died at his home in 1889"], { verdict: "contradicts", scope: "same" }).s.stance, "refutes");
  assert.equal(judge(null, { title: "Harney" }, ["William S. Harney died at his home in 1889"]).s.stance, "supports", "no claim given: the rule does not run");
});

test("trim a detail: a source with another year never states the part that holds the sentence's year", () => {
  const claim = "William S. Harney died at his home in 1894, and the town mourned the old general during a long wet spring.";
  const parts = [
    { text: "William S. Harney died at his home in 1894", role: "claim" },
    { text: "the town mourned the old general", role: "claim" },
    { text: "during a long wet spring", role: "detail" },
  ];
  const partial = (year) => {
    const text = `William S. Harney died at his home in ${year}. The whole town mourned the old general.`;
    const s = [{ title: "Harney", stance: "context", verified: true, readFrom: "page" }];
    applyCoverage(claim, "", s, [{ i: 0, passages: [{ from: "page", text }] }], { parts, sources: [{ id: 0, stated: [
      { part: 0, quote: `William S. Harney died at his home in ${year}` }, { part: 1, quote: "The whole town mourned the old general" }] }] });
    return s[0].partial;
  };
  assert.equal(partial(1894)?.missing, "during a long wet spring");
  assert.equal(partial(1889), undefined);
});

/* The rule on everything saved (eval/goldset/years.json), so a later edit
 * can't quietly let wrong years back in or start losing good sources. */
test("on the saved pairs: none of luna's ten wrong years gets through, and none of her good backs is lost", () => {
  const { wice, gold } = JSON.parse(readFileSync(new URL("../../eval/goldset/years.json", import.meta.url), "utf8"));
  // `sent`: what luna was sent. `shown`: what the server's three passages show today.
  const count = (list, field = "shown") => `${list.filter((r) => !ok(r.claim, `${r[field]}\n${r.own ?? ""}`)).length} of ${list.length}`;
  assert.equal(count(wice.filter((r) => r.wrong && r.luna === "backs"), "sent"), "10 of 10");
  assert.equal(count(wice.filter((r) => !r.wrong && r.luna === "backs"), "sent"), "0 of 33");
  assert.equal(count(gold), "0 of 27");
  assert.equal(count(wice.filter((r) => r.wrong)), "101 of 102");
  assert.equal(count(wice.filter((r) => !r.wrong)), "8 of 174");
});
