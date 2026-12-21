/* Two bugs Merrick's brother reported on 2026-12-21, both in Google Docs, one
 * cause between them.
 *
 * 1. "The article titled, “…” by the Washington Post states, “…”" was told to
 *    Add a citation, and offered an ABC News article to satisfy it — which
 *    would have put another outlet's byline beside the Post's words. A prose
 *    citation is still a citation: hasCitationMark now reads one
 *    (attributedInProse), narrowly, and only ever SUPPRESSES a flag.
 *
 * 2. A mark began inside a block quotation, half-way through the quoted words.
 *    splitLineSentences split a multi-sentence quotation at every internal
 *    stop, so the quote became three segments and the words crediting it were
 *    left behind in the first — which is also how a quoted passage came to
 *    look uncited, making (2) a cause of (1). splitInsideQuote holds it
 *    together, as splitInsideBrackets already did for "(… . …)".
 *
 * The rule each pattern keeps OFF: a bare credit with no work, no quotation
 * and no page ("The CDC recommends 150 minutes") stays flaggable — an answer
 * key marks it "missing citation" (owner, 2026-10-15, orgCredited). */
import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { sliceBetween } from "./helpers/anchors.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SRC = readFileSync(path.join(HERE, "..", "..", "extension", "content.js"), "utf8");
const ANCHOR = "  // TEST ANCHOR (server/test/ext-*) — do not rename or re-indent the next line.\n";

function loadCitationMark() {
  const a = SRC.indexOf(ANCHOR + "  const ISSUE_VERDICTS");
  const b = SRC.indexOf(ANCHOR, a + ANCHOR.length);
  assert.ok(a > 0 && b > a, "content.js: the flagShown block moved");
  const named = sliceBetween(SRC, "  /* A citation that names only who or what is cited", "  function inTextCitations(body) {");
  return vm.runInContext(
    `const FEATURES = { citeHintsToggle: false };\n${SRC.slice(a, b)}\n${named}\n({ hasCitationMark, attributedInProse })`,
    vm.createContext({})
  );
}

function loadSplitter() {
  const code = sliceBetween(SRC, "  const SPLIT_ABBREVIATIONS = new Set(", "  function segmentText(text) {");
  return vm.runInContext(`${code}\n({ splitLineSentences, splitInsideQuote })`, vm.createContext({}));
}

const { hasCitationMark } = loadCitationMark();
const { splitLineSentences } = loadSplitter();
// Array.from, not .map: the spans come from a vm realm, and deepStrictEqual compares prototypes.
const parts = (s) => Array.from(splitLineSentences(s), ([a, b]) => s.slice(a, b).trim());

test("the two sentences that were reported", () => {
  assert.equal(
    hasCitationMark(
      'The article titled, \u201CDon\u2019t fall for a conspiracy theory; here\u2019s how to protect yourself\u201D by the Washington Post states, \u201CA study done in August found that the coronavirus pandemic has generated more than 2,000 rumors.\u201D'
    ),
    true
  );
  assert.equal(
    hasCitationMark('Carter continues on page 25, \u201CAnother former influencer stated, \u2018I found myself drowning in the illusion.\u2019\u201D'),
    true
  );
});

test("a work the writer names outright carries its own citation", () => {
  for (const s of [
    'In the article \u201CThe Shallows,\u201D Carr argues that the internet rewires attention.',
    'The book \u201CThinking, Fast and Slow\u201D describes two systems of thought.',
    'Her essay, \u201COn Self-Respect,\u201D opens with a confession.',
    'The report titled \u201CWorld Happiness 2024\u201D ranks Finland first.',
  ]) assert.equal(hasCitationMark(s), true, s);
});

test("a named publication quoting itself carries its own citation", () => {
  for (const s of [
    'The Washington Post states, \u201Cthe pandemic generated more than 2,000 rumors.\u201D',
    'The New York Times reported, \u201Cthe policy was reversed within a week.\u201D',
    'Carson writes, \u201Cthe sea has always been a mystery.\u201D',
    'The World Health Organization noted: \u201Cair pollution kills seven million people a year.\u201D',
  ]) assert.equal(hasCitationMark(s), true, s);
});

test("a named author with the page the words are on", () => {
  assert.equal(hasCitationMark('Shoup explains on page 45 that parking minimums distort cities.'), true);
  assert.equal(hasCitationMark('Manning and Sch\u00FCtze note on pp. 210\u2013212 that smoothing matters.'), true);
});

test("naming a SPEAKER is not naming a source", () => {
  // "said"/"says" is deliberately not a reporting verb: a quotation needs a findable source, not a talker.
  for (const s of [
    'Lincoln said, \u201Cfour score and seven years ago.\u201D',
    'President Roosevelt said, \u201Cthe only thing we have to fear is fear itself.\u201D',
  ]) assert.equal(hasCitationMark(s), false, s);
});

test("a quotation nobody is credited with stays flaggable", () => {
  // Each of these once matched on the VERB rather than a name, which would turn
  // an uncredited quotation into an attribution — this pattern's own failure, reversed.
  for (const s of [
    'Many Americans said, \u201Cwe are tired of the noise.\u201D',
    'Several parents complained, \u201Cthe homework is too much.\u201D',
    'Critics said, \u201Cthe film is a failure.\u201D',
    'Most students report, \u201CI cannot focus in class.\u201D',
    'The report said the plan was \u201Ca disaster\u201D for local schools.',
    'The study concluded that students who said \u201CI can\u2019t do this\u201D performed worse.',
  ]) assert.equal(hasCitationMark(s), false, s);
});

test("a bare credit with no work, quotation or page stays flaggable", () => {
  for (const s of [
    'The Centers for Disease Control and Prevention recommends that adults get 150 minutes of exercise a week.',
    'In 2023, UNESCO published guidance on classroom technology.',
    'According to experts, screen time is rising.',
    'Einstein found that energy and mass are equivalent.',
    'Spending on youth facilities fell by 73% between 2010 and 2023.',
  ]) assert.equal(hasCitationMark(s), false, s);
});

test("a structural pointer is not a cited author", () => {
  // "Chapter 3 begins on page 40" has a page number and no source at all.
  for (const s of ['Chapter 3 begins on page 40 of the workbook.', 'Figure 2 appears on page 12.', 'Table 4 on page 88 lists the results.'])
    assert.equal(hasCitationMark(s), false, s);
});

test("a multi-sentence quotation is one segment, with the words that credit it", () => {
  const para =
    'Another former influencer stated, \u201CI found myself drowning in the illusion. Social media isn\u2019t real. It\u2019s purely contrived images.\u201D This quote shows the artificial nature of it.';
  const got = parts(para);
  assert.equal(got.length, 2, got.join(" || "));
  assert.match(got[0], /^Another former influencer stated,/);
  assert.match(got[0], /contrived images\.\u201D$/);
  assert.equal(got[1], 'This quote shows the artificial nature of it.');
});

test("a quotation that ends at the boundary still ends the sentence", () => {
  assert.deepEqual(parts('He said, "Hello there." Then he left.'), ['He said, "Hello there."', 'Then he left.']);
  assert.deepEqual(parts('She asked, \u201CWhy did it fail?\u201D He had no answer.'), ['She asked, \u201CWhy did it fail?\u201D', 'He had no answer.']);
  assert.equal(parts('A said, "one thing." B said, "two things."').length, 2);
  assert.equal(parts('A said, "one. two." B said, "three. four."').length, 2, "each quote whole, the two still apart");
});

test("a quote inside a quote still ends where its closing marks do", () => {
  // ‘… each other.’”’ — the boundary eats a RUN of closing marks, so the double
  // quote sits behind the single one. Looking at one character found the ’,
  // read the ” ahead as a LATER quotation, and merged the next sentence in.
  const para =
    'Carter continues on page 25, \u201CAnother former influencer stated, \u2018Social media isn\u2019t real. It\u2019s purely contrived images.\u2019\u201D This quote shows the artificial nature of it.';
  const got = parts(para);
  assert.equal(got.length, 2, got.join(" || "));
  assert.match(got[0], /^Carter continues on page 25,/);
  assert.match(got[0], /contrived images\.\u2019\u201D$/);
  assert.equal(got[1], 'This quote shows the artificial nature of it.');
});

test("ordinary sentences split as they did", () => {
  assert.equal(parts('The report is clear. The data is not.').length, 2);
  assert.equal(parts('One thing. Two things. Three things.').length, 3);
  assert.equal(parts('Dr. Smith went to Washington D.C. and then home.').length, 1);
  assert.equal(parts('Spending fell 73% (see fig. 2). The trend continued.').length, 2);
});

test("a quotation still being typed never swallows the rest of the line", () => {
  // No closing mark: suppressing here would merge everything after it for as long as the writer types.
  assert.equal(parts('He began, \u201CI left. I returned. I stayed.').length, 3);
});
