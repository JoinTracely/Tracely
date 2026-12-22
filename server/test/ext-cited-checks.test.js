/**
 * "Find the cited work" offers a record only after two checks, and no edit
 * that leaves a bracket or quote open reaches a Doc or a text box. Owner,
 * 2026-12-20, after Who Was Who's entry about Henry Newton Dickson went into
 * a WWII essay as (“Dickson, Henry Newton, (24”): "how do we make sure false
 * citations like this never happen again", then "do the full ai call thing".
 *
 *   - workTooEarly: free. A work can't be the source of events after it.
 *   - citedFits: the model (POST /api/cited-check), behind
 *     FEATURES.citedCheck, off until eval/citedwork/run.mjs has measured it.
 *   - openMarks / breaksText / brokenStep: runDocEdit and replaceInField
 *     refuse an edit that breaks text that wasn't broken.
 *
 * Slices of the real content.js run in a vm context, as in
 * ext-citations.test.js.
 */
import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const EXT = [path.join(HERE, "..", "extension"), path.join(HERE, "..", "..", "extension")]
  .find((dir) => existsSync(path.join(dir, "background.js")));
const SRC = readFileSync(path.join(EXT, "content.js"), "utf8");
const plain = (v) => JSON.parse(JSON.stringify(v));
function slice(from, to) {
  const a = SRC.indexOf(from);
  const b = SRC.indexOf(to, a);
  assert.ok(a > 0 && b > a, `content.js: could not find ${from} .. ${to}`);
  return SRC.slice(a, b);
}
const DATES = slice("  const LOOKS_AHEAD = ", "  // Said plainly when the record");
const MARKS = slice("  function openMarks(", "  function citeIntoSentence(");
const COPY = slice("  const CITED_COPY = {", "  // TEST ANCHOR (server/test/ext-*) — do not rename or re-indent the next line.\n  function esc(");
const SOURCE = slice("  function citedWorkSource(", "  // The marker and the reference entry for a record.");
const LOOKUP = slice("  async function lookupCitedWork(", "  /* ── widget chrome (shared shadow-DOM shell)");

function load({ citedCheck = false, api = async () => { throw new Error("no server"); } } = {}) {
  const ctx = vm.createContext({ FEATURES: { citedCheck }, api, citedFailureNote: () => "failed", offlineError: () => false, refWords: (s) => String(s).toLowerCase().split(/\W+/).filter(Boolean) });
  vm.runInContext(`${DATES}\n${MARKS}\n${COPY}\n${SOURCE}\n${LOOKUP}\n;globalThis.X = { workTooEarly, openMarks, breaksText, brokenStep, BROKEN_EDIT_NOTE, CITED_COPY, citedFits, citableWorks, lookupCitedWork, lookupAuthorWorks };`, ctx);
  return ctx.X;
}
const NOW = 2026;
const DICKSON_SENTENCE = "In 1943, Churchill told Parliament that the tide of the war had turned (Dickson, Henry Newton, 24).";
const DICKSON_RAW = "(Dickson, Henry Newton, 24)";

test("the date check: a work can't be the source of events after it", () => {
  const { workTooEarly } = load();
  const book = (year) => ({ title: "Maps", year, doi: "" });
  const paper = (year) => ({ title: "A study", year, doi: "10.1/x" });
  assert.equal(workTooEarly(DICKSON_SENTENCE, DICKSON_RAW, book(1912), NOW), 1943, "Dickson's Maps (1912) for a 1943 speech");
  assert.equal(workTooEarly(DICKSON_SENTENCE, DICKSON_RAW, book(1950), NOW), null, "a later work may describe 1943");
  assert.equal(workTooEarly(DICKSON_SENTENCE, DICKSON_RAW, { title: "T", year: null }, NOW), null, "no year, no check");
  assert.equal(workTooEarly("Between 2010 and 2020, teens slept less (Lee 2015).", "(Lee 2015)", paper(2015), NOW), 2020);
  assert.equal(workTooEarly("Lee found in 2019 that teens sleep less (Lee 2015).", "(Lee 2015)", paper(2015), NOW), 2019);
  assert.equal(workTooEarly("On June 6, 1944, Allied troops landed in Normandy (Smith).", "(Smith)", book(1900), NOW), 1944, "a day and month");
});

test("the date check leaves alone what isn't a past date the sentence is about", () => {
  const { workTooEarly } = load();
  const paper = (year) => ({ title: "A study", year, doi: "10.1/x" });
  const book = (year) => ({ title: "A history", year, doi: "" });
  assert.equal(workTooEarly("In 2000 schools, phones were banned (Lee 1990).", "(Lee 1990)", paper(1990), NOW), null, "a quantity, not a year");
  assert.equal(workTooEarly("Sea levels will rise sharply in 2050 (IPCC 2019).", "(IPCC 2019)", paper(2019), NOW), null, "it looks ahead");
  assert.equal(workTooEarly("By 2025, half of all jobs were expected to change (Frey 2013).", "(Frey 2013)", paper(2013), NOW), null, "a forecast");
  assert.equal(workTooEarly("In the 1940s, rationing was common (Smith 1930).", "(Smith 1930)", book(1930), NOW), null, "a decade");
  assert.equal(workTooEarly("In 2031, the dam opened (Lee 2020).", "(Lee 2020)", paper(2020), NOW), null, "only years already past");
  assert.equal(workTooEarly("In 1995, the wall had long fallen (Ash 1990).", "(Ash 1990)", book(1990), NOW), null, "a book without a DOI needs ten years: a revised edition may cover later events");
  assert.equal(workTooEarly("In 2005, the wall had long fallen (Ash 1990).", "(Ash 1990)", book(1990), NOW), 2005);
  assert.equal(workTooEarly("In 2016, rates rose (Lee 2015).", "(Lee 2015)", paper(2015), NOW), null, "one year: a print year can trail the online one");
  assert.equal(workTooEarly("Rates rose (Kim 2018) and fell (Lee 2005).", "(Lee 2005)", paper(2005), NOW), null, "another citation's year is not the sentence's");
  assert.equal(workTooEarly("Rates rose in 2012 (Kim 2018) (Lee 2005).", "(Lee 2005)", paper(2005), NOW), 2012);
});

test("open marks: a bracket or quote left open, or closed out of turn; the apostrophe is not a quote", () => {
  const { openMarks } = load();
  assert.equal(openMarks("(“Dickson, Henry Newton, (24”)"), true, "the citation that started this");
  assert.equal(openMarks("(“Dickson, Henry Newton”)"), false);
  assert.equal(openMarks("(Lee, 2021; Park, 2023)"), false);
  assert.equal(openMarks("The writer’s claim [sic] holds (Lee 24)."), false);
  assert.equal(openMarks('He said "yes'), true);
  assert.equal(openMarks('He said "yes" (Lee 24).'), false);
  assert.equal(openMarks("A) B"), true, "closed before it opened");
});

test("an edit may not break text that wasn't broken; text already broken is the writer's", () => {
  const { breaksText, brokenStep } = load();
  assert.equal(breaksText("Churchill spoke.", "Churchill spoke (“Dickson, Henry Newton, (24”)."), true);
  assert.equal(breaksText("Churchill spoke.", "Churchill spoke (“Dickson, Henry Newton”)."), false);
  assert.equal(breaksText('He said "yes.', 'He said "yes (Lee 2020).'), false, "the quote was open before Tracely touched it");
  assert.equal(breaksText("x.", "x (undefined 2020)."), true, "a program's placeholder");
  assert.equal(breaksText("x.", "x ([object Object])."), true);
  const good = { steps: [{ action: "replace", find: "A.", replacement: "A (Lee 2020)." }, { action: "appendLine", line: "Lee, Ann. “Title.” Press, 2020." }] };
  assert.equal(brokenStep(good), null);
  const badLine = { steps: [good.steps[0], { action: "appendLine", line: "Lee, Ann. “Title. Press, 2020." }] };
  assert.equal(plain(brokenStep(badLine)).action, "appendLine");
  assert.equal(plain(brokenStep({ steps: [{ action: "replace", find: "A.", replacement: "A (B." }] })).action, "replace");
  assert.equal(plain(brokenStep({ steps: [{ action: "insertLineBefore", line: "(x", before: "y" }] })).action, "insertLineBefore");
  assert.equal(plain(brokenStep({ steps: [{ action: "insertAfter", find: "A.", text: " (B" }] })).action, "insertAfter");
  assert.equal(brokenStep(null), null);
});

test("every Docs edit and every text-box edit goes through the guard", () => {
  const run = slice("    async function runDocEdit(key, job) {", "      if (editGate.collect && key.startsWith(editGate.collect.prefix)) {");
  assert.match(run, /job = typedJob\(job\);\n\s+\/\/[^\n]*\n\s+if \(brokenStep\(job\)\) return typeof pressRefused === "function" \? pressRefused\(key, "apply it", BROKEN_EDIT_NOTE, true\) : false;/, "checked after the text is cleaned, before anything is sent or collected for Review all");
  assert.match(slice("    function replaceInField(find, replacement) {", "      replacement = typedText("), /breaksText\(find, replacement\)\) return false;/);
  assert.match(slice("    function placeEntryInField(oldEntry, entry) {", "    // \"Replace citation\" for a looked-up record."), /if \(breaksText\("", entry\)\) return/, "a broken entry is not copied either");
  for (const fn of ["function fieldReplaceCitation(", "function fieldCompleteEntry(", "function fieldCiteReplace("]) {
    assert.match(slice(`    ${fn}`, "\n    function "), /breaksText\(/, `${fn} copies nothing broken`);
  }
});

const MAPS = { title: "Maps", authors: ["Henry Newton Dickson"], year: 1912, venueType: "book", provider: "openlibrary", url: "https://openlibrary.org/works/OL1W" };
const RECORD_2020 = { title: "Sleep and screens in adolescents", authors: ["Ann Lee"], year: 2020, venueType: "journal", venue: "Sleep", doi: "10.1/sleep", provider: "crossref" };
const plan = (over = {}) => ({ citedRef: "Dickson Henry Newton", thin: false, display: "Dickson, Henry Newton, 24", sentence: DICKSON_SENTENCE, raw: DICKSON_RAW, ...over });

test("Find the cited work: a record too early for the sentence is left out, and with none left the card searches instead", async () => {
  const X = load({ api: async (route) => (route === "/api/compare-source" ? { resolved: true, matches: [MAPS] } : assert.fail(`no model call while the switch is off: ${route}`)) });
  const r = plain(await X.lookupCitedWork(plan()));
  assert.equal(r.resolved, false, "not offered: findCitedWork then searches for a source for the sentence");
  assert.deepEqual(r.matches, []);
  assert.match(r.note, /^A work matches your citation, but it can't be where this sentence comes from\. “Maps” came out in 1912, before 1943, which your sentence is about\.$/);
});

test("Find the cited work: what is left is offered, and the card says what was left out", async () => {
  const X = load({ api: async () => ({ resolved: true, matches: [MAPS, { ...MAPS, title: "The World War, 1939 to 1945", year: 1950 }] }) });
  const r = plain(await X.lookupCitedWork(plan()));
  assert.equal(r.resolved, true);
  assert.deepEqual(r.matches.map((m) => m.title), ["The World War, 1939 to 1945"]);
  assert.equal(r.leftOut.length, 1);
  assert.match(X.CITED_COPY.leftOut(r.leftOut), /^Left out one record that can't be this source\. “Maps” came out in 1912/);
  // A reference entry carries no sentence: nothing to check it against.
  const entry = plain(await X.lookupCitedWork(plan({ sentence: "", raw: "" })));
  assert.equal(entry.matches.length, 2);
});

test("the model's check, when switched on: a record it calls not is left out with its reason; a failure changes nothing", async () => {
  const sent = [];
  const api = async (route, body) => {
    sent.push([route, body]);
    if (route === "/api/compare-source") return { resolved: true, matches: [RECORD_2020, { ...RECORD_2020, title: "Obituary: Ann Lee", doi: "10.1/obit" }] };
    return { works: [{ id: "w1", fit: "is", reason: "" }, { id: "w2", fit: "not", reason: "This is an obituary about Lee, not a study by her." }] };
  };
  const X = load({ citedCheck: true, api });
  const p = plan({ sentence: "Teens who use screens at night sleep less (Lee 2020).", raw: "(Lee 2020)", display: "Lee 2020" });
  const r = plain(await X.lookupCitedWork(p));
  assert.deepEqual(r.matches.map((m) => m.title), ["Sleep and screens in adolescents"]);
  assert.deepEqual(r.leftOut, ["This is an obituary about Lee, not a study by her."]);
  const [, body] = sent.find(([route]) => route === "/api/cited-check");
  assert.deepEqual(Object.keys(body).sort(), ["citation", "sentence", "works"], "the sentence, its citation and the records; nothing of the document");
  assert.equal(body.citation, "(Lee 2020)");
  assert.deepEqual(plain(body.works[0]), { id: "w1", title: "Sleep and screens in adolescents", authors: ["Ann Lee"], year: 2020, venue: "Sleep", venueType: "journal" });

  const down = load({ citedCheck: true, api: async (route) => { if (route === "/api/compare-source") return { resolved: true, matches: [RECORD_2020] }; throw new Error("503"); } });
  assert.deepEqual(plain(await down.lookupCitedWork(p)).matches.map((m) => m.title), ["Sleep and screens in adolescents"], "the server failed: offered as before");
  const old = load({ citedCheck: true, api: async (route) => (route === "/api/compare-source" ? { resolved: true, matches: [RECORD_2020] } : {}) });
  assert.equal(plain(await old.lookupCitedWork(p)).matches.length, 1, "an answer without works: offered as before");
});

test("the model is never asked while the switch is off, nor about an author's other works", async () => {
  const routes = [];
  const X = load({ citedCheck: true, api: async (route) => { routes.push(route); return route === "/api/compare-source" ? { authorWorks: { works: [MAPS, { ...MAPS, title: "Climate and Weather", year: 1950 }] } } : assert.fail("not asked"); } });
  const r = plain(await X.lookupAuthorWorks({ ...plan(), thin: true, author: "Dickson", topic: "war", claimTerms: [] }));
  assert.deepEqual(r.matches.map((m) => m.title), ["Climate and Weather"], "the date check still applies");
  assert.equal(r.leftOut.length, 1);
  assert.deepEqual(routes, ["/api/compare-source"]);
  assert.match(SRC, /    citedCheck: true, /, "on since 2.21.104 (eval/citedwork/run.mjs, 2026-12-20)");
});
