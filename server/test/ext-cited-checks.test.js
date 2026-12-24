/**
 * "Find the cited work" offers a record only after two checks, and no edit
 * that leaves a bracket or quote open reaches a Doc or a text box. Owner,
 * 2026-12-20, after Who Was Who's entry about Henry Newton Dickson went into
 * a WWII essay as (“Dickson, Henry Newton, (24”): "how do we make sure false
 * citations like this never happen again", then "do the full ai call thing".
 *
 *   - workTooEarly: free. A work can't be the source of events after it.
 *   - citedFits: the server (POST /api/cited-check): whether it could be the
 *     work cited, and what its own text says of the sentence.
 *   - citableWorks: only what fits is offered. Owner, 2026-12-23, after
 *     "(Kiger)" beside the Triangle fire listed a review of "Buried
 *     Structures": "make it so tracely will never suggest a source that
 *     doesnt work with it. Tracely is the filter".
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
const COPY = slice("  const shortTitle = ", "  // TEST ANCHOR (server/test/ext-*) — do not rename or re-indent the next line.\n  function esc(");
const SOURCE = slice("  function citedWorkSource(", "  // The marker and the reference entry for a record.");
const LOOKUP = slice("  async function lookupCitedWork(", "  /* ── widget chrome (shared shadow-DOM shell)");

function load({ citedCheck = false, api = async () => { throw new Error("no server"); } } = {}) {
  const ctx = vm.createContext({ FEATURES: { citedCheck }, api, citedFailureNote: () => "failed", offlineError: () => false, setTimeout: (fn) => { fn(); }, refWords: (s) => String(s).toLowerCase().split(/\W+/).filter(Boolean) });
  vm.runInContext(`${DATES}\n${MARKS}\n${COPY}\n${SOURCE}\n${LOOKUP}\n;globalThis.X = { workTooEarly, openMarks, breaksText, brokenStep, BROKEN_EDIT_NOTE, CITED_COPY, citedFits, citedWhyNot, citableWorks, lookupCitedWork, lookupAuthorWorks };`, ctx);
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
  assert.equal(r.note, "“Maps” came out in 1912, before 1943, which your sentence is about.");
});

test("Find the cited work: what is left is offered, and nothing is said of the rest", async () => {
  const X = load({ api: async () => ({ resolved: true, matches: [MAPS, { ...MAPS, title: "The World War, 1939 to 1945", year: 1950 }] }) });
  const r = plain(await X.lookupCitedWork(plan()));
  assert.equal(r.resolved, true);
  assert.deepEqual(r.matches.map((m) => m.title), ["The World War, 1939 to 1945"]);
  assert.deepEqual(Object.keys(r).sort(), ["matches", "note", "resolved"]);
  // A reference entry carries no sentence: nothing to check it against.
  const entry = plain(await X.lookupCitedWork(plan({ sentence: "", raw: "" })));
  assert.equal(entry.matches.length, 2);
});

/* A server that finds `works` and answers /api/cited-check with `says`, by title. */
function serverOf(works, says, sent = [], byAuthor = false) {
  return async (route, body) => {
    sent.push([route, plain(body)]);
    if (route === "/api/compare-source") return byAuthor ? { matches: [], resolved: false, authorWorks: { author: body.author, works } } : { resolved: true, matches: works };
    return { works: body.works.map((w) => ({ id: w.id, fit: "unsure", reason: "", ...says[w.title] })) };
  };
}
const LEE = plan({ sentence: "Teens who use screens at night sleep less (Lee 2020).", raw: "(Lee 2020)", display: "Lee 2020" });
const lee = (title, doi = "10.1/x") => ({ ...RECORD_2020, title, doi });

test("only what fits is offered: it backs the sentence, or it is surely the work cited and could not be opened", async () => {
  const sent = [];
  const says = {
    Backs: { fit: "is", read: "backs", quote: "Screen use after 9 pm cut sleep by 40 minutes.", readFrom: "abstract" },
    Book: { fit: "is", read: "unread" },
    Topic: { fit: "is", read: "topic", readFrom: "abstract" },
    Otherwise: { fit: "is", read: "contradicts", quote: "Screens had no effect on sleep.", readFrom: "page" },
    Obituary: { fit: "not", reason: "This is an obituary about Lee.", read: "unread" },
    Unsure: { fit: "unsure", read: "unread" },
    Retracted: { fit: "is", read: "retracted" },
  };
  const offered = async (...titles) => {
    const X = load({ citedCheck: true, api: serverOf(titles.map((t) => lee(t)), says, sent) });
    return plain(await X.lookupCitedWork(LEE));
  };
  const both = await offered("Book", "Backs", "Topic");
  assert.deepEqual(both.matches.map((m) => m.title), ["Backs", "Book"], "the one with a receipt goes first; the one read and not saying it is gone");
  assert.equal(both.matches[0].quote, says.Backs.quote);
  assert.equal(both.matches[0].readFrom, "abstract");
  assert.equal(both.matches[1].quote, undefined);
  for (const [title, note] of [
    ["Topic", "“Topic” matches your citation, but Tracely found nothing in its abstract that says this."],
    ["Otherwise", "“Otherwise” matches your citation, but it says otherwise: “Screens had no effect on sleep.”"],
    ["Obituary", "This is an obituary about Lee."],
    ["Unsure", "“Unsure” may not be the work you cited."],
    ["Retracted", "“Retracted” matches your citation, but it was retracted."],
  ]) {
    const r = await offered(title);
    assert.equal(r.resolved, false, `${title}: not offered, so the card searches for a source that backs the sentence`);
    assert.deepEqual(r.matches, []);
    assert.equal(r.note, note);
  }
  const [, body] = sent.find(([route]) => route === "/api/cited-check");
  assert.deepEqual(Object.keys(body).sort(), ["citation", "read", "sentence", "works"], "the sentence, its citation and the records; nothing of the document");
  assert.equal(body.read, true);
  assert.equal(body.citation, "(Lee 2020)");
  assert.deepEqual(body.works[0], { id: "w1", title: "Book", authors: ["Ann Lee"], year: 2020, venue: "Sleep", venueType: "journal", doi: "10.1/x" });
});

test("the owner's case: a name alone offers only a work Tracely read and can quote", async () => {
  const KIGER = plan({ thin: true, author: "Kiger", topic: "factory fire workers york", citedYear: null, display: "Kiger", raw: "(Kiger)", sentence: "About 500 people were working there that afternoon (Kiger)." });
  const review = { title: "Book Reviews : Buried Structures, Static and Dynamic Strength", authors: ["S.A. Kiger"], year: 1986, venue: "The Shock and Vibration Digest", venueType: "journal", doi: "10.1177/058310248601800507", provider: "crossref" };
  const geiger = { ...review, title: "To Advance Knowledge: The Growth of American Research Universities", authors: ["Joseph C. Kiger"], year: 1988, doi: "10.1086/ahr/93.1.238" };
  const sent = [];
  // Even a model sure that one is the work: a bare name is nobody's work in particular.
  const none = plain(await load({ citedCheck: true, api: serverOf([review, geiger], { [review.title]: { fit: "is", read: "unread" }, [geiger.title]: { fit: "is", read: "topic", readFrom: "abstract" } }, sent, true) }).lookupCitedWork(KIGER));
  assert.deepEqual([none.resolved, none.matches], [false, []]);
  assert.equal(none.note, "“Kiger” is only a name, so a reader can't tell which work you mean. Cite a source that backs the sentence.");
  assert.deepEqual(sent[0], ["/api/compare-source", { citedRef: "Kiger", author: "Kiger", topic: "factory fire workers york", checked: true }]);
  const fire = { ...review, title: "The Triangle Fire", year: 2011, doi: "10.1/fire" };
  const one = plain(await load({ citedCheck: true, api: serverOf([review, fire], { [fire.title]: { fit: "is", read: "backs", quote: "Some 500 people were at work that afternoon.", readFrom: "page" } }, [], true) }).lookupCitedWork(KIGER));
  assert.deepEqual(one.matches.map((m) => m.title), ["The Triangle Fire"]);
  assert.equal(one.byAuthor.name, "Kiger");
  // The server lists no more than it can judge, and an earlier server answers without the field.
  assert.equal(plain(await load({ citedCheck: true, api: async () => ({ matches: [], resolved: false }) }).lookupCitedWork(KIGER)).note, none.note);
});

test("a name and a year: that year's works, offered when the model is sure; another year's only with a receipt", async () => {
  const W = plan({ thin: true, author: "Weatherford", topic: "mongol empire", citedYear: "2004", display: "Weatherford, 2004", raw: "(Weatherford, 2004)", sentence: "Literacy spread across the empire (Weatherford, 2004)." });
  const khan = { title: "Genghis Khan and the Making of the Modern World", authors: ["Jack Weatherford"], year: 2004, venueType: "book", provider: "openlibrary", url: "https://openlibrary.org/works/OL2W" };
  const queens = { ...khan, title: "The Secret History of the Mongol Queens", year: 2010 };
  const says = { [khan.title]: { fit: "is", read: "unread" }, [queens.title]: { fit: "is", read: "unread" } };
  const sent = [];
  const r = plain(await load({ citedCheck: true, api: serverOf([queens, khan], says, sent, true) }).lookupCitedWork(W));
  assert.deepEqual(r.matches.map((m) => m.title), [khan.title]);
  assert.equal(sent[0][1].year, 2004);
  assert.deepEqual(sent[1][1].works.map((w) => w.title), [khan.title], "the other year's is not even asked about");
  const other = plain(await load({ citedCheck: true, api: serverOf([queens], says, [], true) }).lookupCitedWork(W));
  assert.equal(other.resolved, false);
  assert.match(other.note, /^“Weatherford, 2004” doesn't name enough of a work/);
});

/* Live, 2026-12-24: the brain's share of energy "(Orwell, 1949)" found 1984,
 * rightly offered nothing, and the card said the citation "doesn't name enough
 * of a work". */
test("a name and a year whose works don't fit: the card names the likeliest and says so, never that the citation names too little", async () => {
  const W = plan({ thin: true, author: "Orwell", topic: "brain energy", citedYear: "1949", display: "Orwell, 1949", raw: "(Orwell, 1949)", sentence: "The brain uses about 20 percent of the body's energy (Orwell, 1949)." });
  const novel = { title: "1984", authors: ["George Orwell"], year: 1949, venueType: "book", provider: "openlibrary", url: "https://openlibrary.org/works/OL1W" };
  const both = { ...novel, title: "Airstrip One: 1950", authors: ["Frank H. Underhill", "George Orwell"] };
  const noteOf = async (top, more = {}) => {
    const r = plain(await load({ citedCheck: true, api: serverOf([both, novel], { [novel.title]: top, [both.title]: { fit: "not", reason: "This is a journal article about Airstrip One, not the brain.", read: "unread" }, ...more }, [], true) }).lookupCitedWork(W));
    assert.deepEqual([r.resolved, r.matches], [false, []]);
    return r.note;
  };
  const PLAIN = "“1984” matches your citation, but it doesn't back this sentence.";
  // The model's own words, three real runs: they change, and may not name the book.
  for (const reason of ["1984 concerns totalitarian Britain, not brain energy use; neuroscience and medical sources publish this claim.", "Orwell’s novel concerns totalitarian Britain, not brain energy consumption.", "Orwell’s 1984 is a dystopian novel, not a source on brain metabolism."])
    assert.equal(await noteOf({ fit: "not", reason, read: "unread" }), PLAIN);
  assert.equal(await noteOf({ fit: "is", read: "topic", readFrom: "abstract" }), "“1984” matches your citation, but Tracely found nothing in its abstract that says this.");
  assert.equal(await noteOf({ fit: "is", read: "contradicts", quote: "The brain uses half.", readFrom: "page" }), "“1984” matches your citation, but it says otherwise: “The brain uses half.”");
  assert.equal(await noteOf({ fit: "unsure", read: "unread" }), "“1984” may not be the work you cited.");
  // `both`, a book with one more author, ranked first above. An article with one more is nobody's match: none is held up as the one meant.
  const article = { ...both, venueType: "journal", provider: "crossref", doi: "10.1/airstrip" };
  const X = load({ citedCheck: true, api: serverOf([article], { [article.title]: { fit: "not", reason: "A journal article.", read: "unread" } }, [], true) });
  assert.equal(plain(await X.lookupCitedWork(W)).note, "Nothing by Orwell that fits this citation backs the sentence.");
});

test("no answer, nothing offered: the card searches instead. Asked again once when it only came too soon", async () => {
  const found = async (route) => { if (route === "/api/compare-source") return { resolved: true, matches: [RECORD_2020] }; throw Object.assign(new Error("503"), { kind: "server" }); };
  const down = plain(await load({ citedCheck: true, api: found }).lookupCitedWork(LEE));
  assert.deepEqual(down, { resolved: false, matches: [], note: "failed", failed: true });
  const odd = plain(await load({ citedCheck: true, api: async (route) => (route === "/api/compare-source" ? { resolved: true, matches: [RECORD_2020] } : {}) }).lookupCitedWork(LEE));
  assert.equal(odd.failed, true, "an answer without works is no answer");
  let n = 0;
  const soon = async (route) => {
    if (route === "/api/compare-source") return { resolved: true, matches: [RECORD_2020] };
    if (n++ === 0) throw Object.assign(new Error("Slow down"), { kind: "cited_check_rate" });
    return { works: [{ id: "w1", fit: "is", reason: "", read: "unread" }] };
  };
  assert.equal(plain(await load({ citedCheck: true, api: soon }).lookupCitedWork(LEE)).matches.length, 1);
  assert.equal(n, 2);
});

test("a reference entry is checked against itself, and never read: it makes no claim", async () => {
  const sent = [];
  const ENTRY = "Lee, Ann. Sleep and screens in adolescents. Sleep, 2020.";
  const p = plan({ sentence: "", raw: "", about: ENTRY, display: ENTRY, citedRef: "Lee Ann Sleep and screens in adolescents Sleep 2020" });
  const says = { [RECORD_2020.title]: { fit: "is" }, "Sleep and light": { fit: "unsure" } };
  const r = plain(await load({ citedCheck: true, api: serverOf([RECORD_2020, lee("Sleep and light")], says, sent) }).lookupCitedWork(p));
  assert.deepEqual(r.matches.map((m) => m.title), [RECORD_2020.title]);
  assert.equal(sent[1][1].read, false);
  assert.equal(sent[1][1].sentence, ENTRY);
  assert.ok(!("doi" in sent[1][1].works[0]));
});

test("every work a card lists went through the filter", () => {
  assert.match(SRC, /    citedCheck: true, /);
  assert.equal(SRC.split("await citableWorks(").length - 1, 2, "by citation and by author");
  assert.equal(SRC.split('api("/api/compare-source"').length - 1, 2, "no other lookup of a cited work");
  assert.ok(!/None of these titles mentions|on your essay's subject in Crossref/.test(SRC), "the card no longer lists works and says they may not fit");
});
