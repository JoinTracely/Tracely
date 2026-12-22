/* A study Tracely can't find (content.js unfoundStudy and what it offers).
 * Owner, 2026-10-15, on "A study involving 12 college students found that 10
 * participants reported positive experiences using AI": "something like this
 * should be flagged as should be deleted, as tracely cant find anything like
 * this. Furthermore, make it where pro and student plans has tracely find
 * evidence on the web to replace this with, that fits the text". The owner
 * chose the replacement that quotes the source over a reworded sentence:
 * every word in it is the source's or names it. */
import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { sliceBetween } from "./helpers/anchors.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SRC = readFileSync(path.join(HERE, "..", "..", "extension", "content.js"), "utf8");
const PAPER = readFileSync(path.join(HERE, "fixtures", "ai-paper-flawed.txt"), "utf8");

const X = vm.runInContext(`const CHECK_INTERVAL_MS = 10000; const FEATURES = {};
  function hashText(s) { return "h" + s.length; }
  ${sliceBetween(SRC, "  const ISSUE_VERDICTS =", "  /* Card titles")}
  ${sliceBetween(SRC, "  // Bibliography block", "  function wireChrome(")}
  ({ openMarks, closedQuote, brokenStep, unfindableStudy, searchedEmpty, unfoundStudy, studyFinding, evidenceReplacement, pickReplacement, unfoundHtml, UNFOUND_COPY, notFoundHere, notFoundHead, notFoundBody, NOT_FOUND_COPY })`, vm.createContext({}));

const TWELVE = "A study involving 12 college students found that 10 participants reported positive experiences using AI.";
const SURVEY = "Furthermore, a survey of 25 students at a California high school found that 22 students preferred using ChatGPT rather than traditional textbooks.";
const HARVARD = "According to a 2023 study conducted by Harvard University, approximately 87% of students who used AI tools improved their grades by at least two letter grades within a semester.";
const PEW = "According to a 2024 Pew survey, 26% of U.S. teens have used ChatGPT for schoolwork.";
const EMPTY = { loading: false, list: [], unbacked: 3, unread: [], partial: null };

test("which sentences it is: a study nobody is named for, not a named or cited one", () => {
  for (const s of [TWELVE, SURVEY, "A recent study found that 80% of teachers believe AI saves them time.", "One experiment showed that students who used AI scored 30 percent higher on tests."]) {
    assert.equal(X.unfindableStudy(s), true, s);
  }
  for (const s of [HARVARD, PEW, "Smith (2020) found that students learn more with feedback.", "A study found that students learn more with feedback (Lee, 2021).", "Students learn more with feedback."]) {
    assert.equal(X.unfindableStudy(s), false, s);
  }
  assert.ok(PAPER.includes(SURVEY.slice(14)), "the owner's paper has the survey sentence");
});

test("only once its search came back with nothing: not while it runs, not with a source to trim or to open", () => {
  assert.equal(X.unfoundStudy(TWELVE, EMPTY), true);
  assert.equal(X.unfoundStudy(TWELVE, { ...EMPTY, unbacked: 0 }), true, "nothing on the topic at all");
  assert.equal(X.unfoundStudy(TWELVE, undefined), false, "never searched: no verdict on it");
  assert.equal(X.unfoundStudy(TWELVE, { loading: true }), false);
  assert.equal(X.unfoundStudy(TWELVE, { ...EMPTY, list: [{ url: "x" }] }), false, "a source backs it");
  assert.equal(X.unfoundStudy(TWELVE, { ...EMPTY, partial: { url: "x" } }), false, "a source backs all but a detail: trim it instead");
  assert.equal(X.unfoundStudy(TWELVE, { ...EMPTY, unread: [{ url: "x" }] }), false, "a source it couldn't open might be it: never 'can't find'");
  assert.equal(X.unfoundStudy(HARVARD, EMPTY), false, "a named source is a citation issue, never 'delete it'");
});

test("the point it is said to have found, without the study: what a real source could back", () => {
  assert.equal(X.studyFinding(TWELVE), "College students reported positive experiences using AI.", "the owner's sentence: no counts, and 'participants' are who the study was of");
  assert.equal(X.studyFinding(SURVEY), "Students preferred using ChatGPT rather than traditional textbooks.");
  assert.equal(X.studyFinding("A recent study found that 80% of teachers believe AI saves them time."), "Teachers believe AI saves them time.");
  assert.equal(X.studyFinding("One experiment showed that students who used AI scored 30 percent higher on tests."), "Students who used AI scored higher on tests.", "its figures go too");
  assert.equal(X.studyFinding("According to a recent survey, most teenagers use AI for homework."), "Most teenagers use AI for homework.");
  assert.equal(X.studyFinding("A study found that it works."), null, "too little left to search");
  assert.equal(X.studyFinding("Students learn more with feedback."), null, "not a study");
});

const PEW_SRC = { url: "https://www.pewresearch.org/short-reads/2025/01/15/about-a-quarter-of-us-teens-have-used-chatgpt-for-schoolwork/", title: "About a quarter of U.S. teens have used ChatGPT for schoolwork", publisher: "Pew Research Center", groupAuthor: "Pew Research Center", kind: "institutional", year: 2025, stance: "supports", verified: true, quote: "About a quarter of U.S. teens say they have used ChatGPT for schoolwork" };
const PAPER_SRC = { url: "https://doi.org/10.1/x", title: "AI and learning", authors: ["Jane Lee", "Sam Park"], year: 2023, kind: "article", container: "Computers & Education", stance: "supports", verified: true, quote: "students reported that AI feedback helped them revise" };

test("the replacement: the source's own words in quotation marks, and who said them, in the doc's style", () => {
  assert.equal(X.evidenceReplacement(PEW_SRC, "apa"), "According to Pew Research Center (2025), “About a quarter of U.S. teens say they have used ChatGPT for schoolwork.”");
  assert.equal(X.evidenceReplacement(PEW_SRC, "chicago"), "According to Pew Research Center (2025), “About a quarter of U.S. teens say they have used ChatGPT for schoolwork.”");
  assert.match(X.evidenceReplacement(PEW_SRC, "mla"), /^According to Pew Research Center, “About a quarter of U\.S\. teens say they have used ChatGPT for schoolwork” \(“About a Quarter.*”\)\.$|^According to Pew Research Center, “About a quarter of U\.S\. teens say they have used ChatGPT for schoolwork” \(“[^”]+”\)\.$/,
    "MLA cites a body that published its own work by title, so the title goes in the parenthesis and the body is still named");
  assert.equal(X.evidenceReplacement(PAPER_SRC, "apa"), "According to Lee and Park (2023), “students reported that AI feedback helped them revise.”");
  assert.equal(X.evidenceReplacement({ ...PEW_SRC, quote: "word ".repeat(50) }, "apa"), null, "never a long quote dropped into an essay");
  assert.equal(X.evidenceReplacement({ ...PEW_SRC, quote: "Teens use it. Many do so weekly." }, "apa"), null, "one sentence for one sentence (owner, 2026-10-13)");
  assert.equal(X.evidenceReplacement({ ...PEW_SRC, quote: "" }, "apa"), null, "no receipt, no replacement: nothing is written that the source doesn't say");
  // The first backing source that makes one.
  const pick = X.pickReplacement([{ ...PEW_SRC, quote: "" }, PAPER_SRC], "apa");
  assert.equal(pick.src.url, PAPER_SRC.url);
  assert.equal(X.pickReplacement([{ ...PEW_SRC, quote: "" }], "apa"), null);
});

/* Owner, 2026-12-21, on the SURVEY sentence: the card offered "According to
 * Zhang et al. (2024), “… textbooks (42.2%), and lectures (31.7%.”", and
 * Replace in doc said "Try again": brokenStep never lets a bracket left open
 * into the Doc, so the press could never work. The receipt was cut inside its
 * last bracket. */
/* Owner, 2026-12-21: "there are overlays that say, Not found online. No source
 * online says this. Fix the claim or delete it. No source online backs a fix for
 * this. Delete the claim. There are two descriptions here … That itself is
 * enough." Once Fix claim found no fix, only its own line stays. */
test("no fix found: the not-found block says it once, in its own line", () => {
  const opts = { head: X.NOT_FOUND_COPY.head, body: X.NOT_FOUND_COPY.body };
  const before = X.unfoundHtml(null, "", false, opts);
  assert.ok(before.includes(X.NOT_FOUND_COPY.body), "while nothing is asked: what it is, and the two ways out");
  const none = X.unfoundHtml({ none: true }, "", false, opts);
  assert.ok(none.includes(X.NOT_FOUND_COPY.head), "its title stays");
  assert.ok(!none.includes(X.NOT_FOUND_COPY.body), "the first line goes");
  assert.ok(none.includes(X.UNFOUND_COPY.none), "the second says it all");
  assert.match(SRC, /if \(!rep\?\.none\) put\(dmBody\(notFoundBody\(text\)\)\);/, "the hover card the same");
  assert.match(SRC, /if \(f\.verdict === "unverified"\) return rep\?\.none \? "" : LOOKUP_COPY\.unverified;/, "and a looked-up claim's own line in the panel (cardWhy)");
});

test("a quote cut short inside a bracket goes back to before it: the card never offers what Replace in doc refuses", () => {
  const ZHANG = { url: "https://doi.org/10.2/y", title: "Exploring the Usage of ChatGPT Among Medical Students in the United States", authors: ["Jie Zhang", "A. B", "C. D"], year: 2024, kind: "article", stance: "supports", verified: true,
    quote: "ChatGPT users report they are more likely to use ChatGPT over directly asking professors or attendings (45.3%), textbooks (42.2%), and lectures (31.7%" };
  const text = X.evidenceReplacement(ZHANG, "apa");
  assert.equal(text, "According to Zhang et al. (2024), “ChatGPT users report they are more likely to use ChatGPT over directly asking professors or attendings (45.3%), textbooks (42.2%), and lectures.”");
  assert.equal(X.openMarks(text), false);
  assert.equal(X.brokenStep({ steps: [{ action: "replace", find: SURVEY, replacement: text }] }), null, "Replace in doc takes it");
  assert.equal(X.pickReplacement([ZHANG], "apa").text, text);
  // Cut so near its start that little is left: no replacement from it, so the next source is tried.
  assert.equal(X.evidenceReplacement({ ...ZHANG, quote: "Users (45.3% said they prefer it to textbooks" }, "apa"), null);
  assert.equal(X.pickReplacement([{ ...ZHANG, quote: "Users (45.3% said they prefer it to textbooks" }, PAPER_SRC], "apa").src.url, PAPER_SRC.url);
  // A bracket closed that opened before the quote began: the quote starts after it.
  assert.equal(X.closedQuote("31.7%) and most students said they used it every week"), "and most students said they used it every week");
  assert.equal(X.closedQuote("a “quoted phrase and more words"), "a");
  assert.equal(X.closedQuote("marks (that cross] here"), "");
  assert.equal(X.closedQuote("nothing open (here) at all"), "nothing open (here) at all");
});

test("the card: not found online, Fix claim or Delete claim (owner, 2026-12-17)", () => {
  // "instead of saying nothing backs this as written, say not found on internet, fix claim or delete claim.
  // Make it seem like tracely is right, not that tracely failed searching."
  const free = X.unfoundHtml(undefined, "<b>ACTS</b>", true);
  assert.match(free, /<div class="trim-head">Study not found online<\/div>/);
  assert.match(free, /No study like this is online\./);
  assert.match(free, /<b>ACTS<\/b>/);
  assert.doesNotMatch(free, /couldn't|data-rec-plans/, "no failure, no locked line: Free's Fix claim is the upgrade button");
  assert.equal(X.unfoundHtml(undefined, "", false), X.unfoundHtml(undefined, "", true), "the same words on every plan");
  assert.equal(X.NOT_FOUND_COPY.fix, "Fix it");
  assert.equal(X.NOT_FOUND_COPY.del, "Delete claim");
  assert.equal(X.notFoundHead(undefined, TWELVE), "Study not found online");
  assert.equal(X.notFoundHead(undefined, PEW), "Statistic not found online");
  assert.equal(X.notFoundHead(undefined, "Schools that start later see better attendance."), "Not found online");
  assert.equal(X.notFoundBody(TWELVE), X.NOT_FOUND_COPY.study);
  assert.equal(X.notFoundHere({ loading: false, list: [], unbacked: 2 }), true, "searched, nothing backs it");
  assert.equal(X.notFoundHere({ loading: false, list: [], unread: [{ url: "x" }] }), true, "pages it couldn't open are not the writer's concern");
  assert.equal(X.notFoundHere({ loading: false, list: [], partial: { url: "x" } }), false, "a detail to trim is a way out of its own");
  assert.equal(X.notFoundHere({ loading: true }), false);
  assert.equal(X.notFoundHere(undefined), false, "never searched");
  assert.match(X.unfoundHtml({ loading: true }, "", false), /<span class="sa-title">Finding a source to fix it with<\/span>/, "the claim is decided; this is the search for its fix (owner, 2026-12-21)");
  assert.match(X.unfoundHtml({ none: true }, "", false), /No source online backs a fix for this\. Delete the claim\./);
  const found = X.unfoundHtml({ text: "According to Lee and Park (2023), “students reported that AI feedback helped them revise.”", src: PAPER_SRC }, "", false);
  assert.match(found, /<div class="fix-label">Replace with<\/div><div class="fix-text">According to Lee and Park \(2023\), “students reported that AI feedback helped them revise\.”<\/div>/);
  assert.match(found, /AI and learning · /, "and which source it is");
});

test("wired: both panels, the hover card, the edits, and the plans", () => {
  // Panels: the block replaces the card's own fix row, so the card has one set of buttons.
  // A looked-up claim nothing backs ("unverified", ext-lookup-first) takes the same block.
  // Since 2026-12-17 any search that came back with nothing backing the sentence (notFoundHere), not only a study's.
  assert.equal((SRC.match(/\} else if \(cache\.get\(seg\.hash\)\?\.verdict === "unverified" \|\| notFoundHere\(st\)\) \{/g) || []).length, 2, "Docs and field panels");
  assert.equal((SRC.match(/const unfound = \(f\.verdict === "unverified" && !sourcesMap\.get\(seg\.hash\)\?\.partial\) \|\| notFoundHere\(sourcesMap\.get\(seg\.hash\)\);/g) || []).length, 2);
  assert.equal((SRC.match(/\$\{unfound \|\| \(\(fitted \|\| claimIsWrong\(f\.verdict\)\) && !lead\) \? "" : `<div class="row">\$\{lead\}/g) || []).length, 2);
  // The hover card: the problem card and the sources step.
  assert.match(SRC, /if \(f\.verdict === "unverified" \|\| notFoundHere\(sourcesMap\.get\(hash\)\)\) \{\n\s+put\(dmHead\(color, notFoundHead\(f, seg\.text\), null, \{ look: "absent" \}\)\);\n\s+const row = \[\];\n\s+const after = paintUnfound\(hash, put, row\);/);
  assert.match(SRC, /if \(f\?\.verdict === "unverified" \|\| list\.length === 0\) \{\n\s+put\(dmHead\(MARK_COLORS\[f\?\.verdict\] \?\? MARK_COLORS\.questionable, notFoundHead\(f, seg\.text\), null, \{ look: "absent" \}\), noteEl\(\)\);/);
  // Delete: the note's own one-replace delete, through runDocEdit (the preview, Undo).
  assert.match(SRC, /async function docDeleteSentence\(hash\) \{[\s\S]*?deleteEditFor\(docText, seg\.text\)[\s\S]*?return runDocEdit\(`del:\$\{hash\}`/);
  // Replace: the sentence and its reference entry, one group (citePlan), only what was found.
  assert.match(SRC, /async function docReplaceWithEvidence\(hash, anchor = null\) \{[\s\S]*?citePlan\(seg, styled, rep\.src, \{ anchor, swapped: rep\.text \}\)[\s\S]*?runDocEdit\(`rep:\$\{hash\}`/);
  // The search: Student and Pro only, the point not the study, sources that back it.
  assert.equal((SRC.match(/if \(!seg \|\| !canRecommend\(\) \|\| replaceMap\.get\(hash\)\?\.loading\) return false;\n\s+if \(typeof fitClaim === "function" && \(await fitClaim\(hash\)\)\) return true;\n\s+const claim = studyFinding\(seg\.text\);/g) || []).length, 2, "both modes");
  assert.equal((SRC.match(/pickReplacement\(backingSources\(data\.sources, "questionable"\)\.list, settings\.citationStyle \|\| "mla"\)/g) || []).length, 2);
});
