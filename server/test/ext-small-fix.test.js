/* The smallest fix (2.21.111, content.js "The smallest fix": smallFixFor,
 * smallFix, citedFix, docSmallFix, fieldSmallFix). Owner, 2026-12-21: "when
 * I fix a claim or replace something I try to change as little as I can
 * compared to the past writing while actually fixing it? I feel like right
 * now we are switching the full sentence or deleting the whole claim". He
 * chose an AI edit of only the wrong words (POST /api/source-fix), on right
 * away. Fix claim and Better claim find their source as before; the model
 * then changes only what that source's quote doesn't back, Tracely cites it
 * as Cite in doc does, and anything doubtful is the source's quote, as
 * before. The server's half: source-fix.test.js. */
import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { sliceBetween } from "./helpers/anchors.js";
import { smallEnough } from "../lib/sourceFix.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SRC = readFileSync(path.join(HERE, "..", "..", "extension", "content.js"), "utf8");

function load({ sourceFix = true, answer = null, fail = null } = {}) {
  return vm.runInContext(`const CHECK_INTERVAL_MS = 10000; const FEATURES = { sourceFix: ${sourceFix} };
    function hashText(s) { return "h" + s.length; }
    let tier = { plan: "pro", beta: false, unenforced: false };
    function canRecommend() { return true; }
    const calls = [];
    const io = { answer: ${JSON.stringify(answer)}, fail: ${JSON.stringify(fail)} };
    async function api(route, body) { calls.push({ route, body }); if (io.fail) throw Object.assign(new Error(io.fail), { kind: io.fail }); return io.answer; }
    ${sliceBetween(SRC, "  const ISSUE_VERDICTS =", "  /* Card titles")}
    ${sliceBetween(SRC, "  // Bibliography block", "  function wireChrome(")}
    ({ smallFix, sfKept, citedFix, paragraphOf, smallFixFor, pickReplacement, evidenceReplacement, repBlockHtml, SMALL_FIX_COPY, UNFOUND_COPY, BETTER_COPY, calls, io })`, vm.createContext({}));
}

const SLEEP = "More than 90 percent of teenagers get eight hours of sleep on school nights.";
const CDC = {
  title: "Sleep in Middle and High School Students", url: "https://www.cdc.gov/healthyschools/features/students-sleep.htm",
  publisher: "Centers for Disease Control and Prevention", groupAuthor: "Centers for Disease Control and Prevention", year: "2020",
  quote: "About 7 in 10 high school students do not get enough sleep on school nights.", stance: "supports", verified: true,
};
const LEE = { title: "Teen sleep", url: "https://example.edu/teen-sleep", authors: ["Mia Lee"], year: "2023", publisher: "Journal of Sleep", quote: "Only about 30 percent of high school students get eight hours of sleep on school nights.", stance: "supports", verified: true };

test("smallFix holds the extension to the server's numbers (lib/sourceFix.js smallEnough)", () => {
  const X = load();
  const pairs = [
    [SLEEP, "About 30 percent of teenagers get eight hours of sleep on school nights."],
    [SLEEP, SLEEP],
    [SLEEP, "Teenagers are often tired because few of them sleep enough at night during the school week."],
    ["The Moon is made of cheese.", "The Moon is made mostly of rock."],
    ["The Moon is made of cheese.", "Rock makes up the Moon."],
    ["one two three four five six seven eight nine ten", "one two three four five six X Y Z W"],
    ["one two three four five six seven eight nine ten", "one two three four five X Y Z W V"],
    ["Buzz Aldrin was the first person to walk on the Moon in 1969, followed minutes later by Neil Armstrong.",
      "Neil Armstrong was the first person to walk on the Moon in 1969, followed minutes later by Buzz Aldrin."],
    ["", "anything"],
    ["It’s true that all teens sleep well.", "It’s true that most teens sleep badly."],
  ];
  for (const [a, b] of pairs) assert.equal(X.smallFix(a, b), smallEnough(a, b), `${a} → ${b}`);
  assert.equal(X.smallFix(SLEEP, "About 30 percent of teenagers get eight hours of sleep on school nights."), true);
});

test("the small fix: the writer's sentence with only the wrong words changed, cited in the doc's style", async () => {
  const X = load({ answer: { revision: "About 30 percent of teenagers get eight hours of sleep on school nights." } });
  const pick = X.pickReplacement([LEE], "apa");
  assert.match(pick.text, /^According to Lee \(2023\), “Only about 30 percent/, "before: the source's own words");
  const got = await X.smallFixFor(SLEEP, pick, { style: "apa", genre: "prose", paragraph: "Teens are tired. " + SLEEP });
  assert.equal(got.small, true);
  assert.equal(got.plain, "About 30 percent of teenagers get eight hours of sleep on school nights.");
  assert.equal(got.text, "About 30 percent of teenagers get eight hours of sleep on school nights (Lee, 2023).");
  assert.equal(got.src, LEE, "the same source, cited and listed");
  assert.equal(X.calls.length, 1);
  assert.equal(X.calls[0].route, "/api/source-fix");
  assert.deepEqual(Object.keys(X.calls[0].body).sort(), ["paragraph", "publisher", "quote", "sentence", "title"], "the sentence, its paragraph and the source, nothing else");
  assert.equal(X.calls[0].body.quote, LEE.quote);
});

test("a kind of writing with no list names its source aloud, as Cite in doc does", async () => {
  const X = load({ answer: { revision: "About 7 in 10 high school students do not get enough sleep on school nights." } });
  const pick = X.pickReplacement([CDC], "mla");
  const got = await X.smallFixFor("Almost every high school student gets enough sleep on school nights.", pick, { style: "mla", genre: "speech" });
  // (the rewrite keeps too few words to count as small: the quote stands)
  assert.equal(got, pick);
  const near = load({ answer: { revision: "Most high school students do not get enough sleep on school nights." } });
  const spoken = await near.smallFixFor("Most high school students get enough sleep on school nights.", near.pickReplacement([CDC], "mla"), { style: "mla", genre: "speech" });
  assert.equal(spoken.small, true);
  assert.equal(spoken.spoken, true);
  assert.match(spoken.text, /Centers for Disease Control and Prevention/, "named in the sentence");
  assert.doesNotMatch(spoken.text, /\(/, "no parenthetical in a speech");
});

test("any doubt is the source's quote, as before: no answer, a rewrite, two sentences, a failure, an older server, the switch off", async () => {
  const pickOf = (X) => X.pickReplacement([LEE], "apa");
  for (const answer of [null, {}, { revision: "" }, { revision: SLEEP },
    { revision: "Teenagers are often tired because few of them sleep enough at night during the school week." },
    { revision: "About 30 percent of teenagers get eight hours of sleep on school nights. That is a problem." },
    { revision: "About 30 percent of teenagers get eight hours of sleep on school nights (Lee, 2023" }]) {
    const X = load({ answer });
    const pick = pickOf(X);
    assert.equal(await X.smallFixFor(SLEEP, pick, { style: "apa", genre: "prose" }), pick, JSON.stringify(answer));
  }
  for (const fail of ["http_404", "offline", "plan_limit"]) {
    const X = load({ fail });
    const pick = pickOf(X);
    assert.equal(await X.smallFixFor(SLEEP, pick, { style: "apa", genre: "prose" }), pick, fail);
  }
  const off = load({ sourceFix: false, answer: { revision: "About 30 percent of teenagers get eight hours of sleep on school nights." } });
  const pick = pickOf(off);
  assert.equal(await off.smallFixFor(SLEEP, pick, { style: "apa", genre: "prose" }), pick);
  assert.equal(off.calls.length, 0, "the switch off asks nothing");
  const quoteless = load({ answer: { revision: "x" } });
  const bare = { src: { ...LEE, quote: "" }, text: "t" };
  assert.equal(await quoteless.smallFixFor(SLEEP, bare), bare);
  assert.equal(quoteless.calls.length, 0, "nothing to fix with, nothing asked");
});

test("the card says what it is: \"Your sentence, fixed\", and the wait for it has its own line", () => {
  const X = load();
  const small = X.repBlockHtml({ src: LEE, text: "About 30 percent of teenagers get eight hours of sleep on school nights (Lee, 2023).", small: true }, X.UNFOUND_COPY);
  assert.match(small, /<div class="fix-label">Your sentence, fixed<\/div>/);
  const quoted = X.repBlockHtml({ src: LEE, text: "According to Lee (2023), “…”" }, X.BETTER_COPY);
  assert.match(quoted, new RegExp(`<div class="fix-label">${X.BETTER_COPY.label}</div>`), "the quote keeps its label");
  assert.match(X.repBlockHtml({ loading: true, fixing: true }, X.UNFOUND_COPY), /Changing only what the source doesn(?:'|&#39;|’)t back/);
  assert.match(X.repBlockHtml({ loading: true }, X.UNFOUND_COPY), /Finding a source to fix it with/);
});

test("the paragraph sent is the sentence's own", () => {
  const X = load();
  const text = "Title\nFirst paragraph. It ends here.\nSecond one. " + SLEEP + " Last.\nThird.";
  const start = text.indexOf(SLEEP);
  assert.equal(X.paragraphOf(text, { start, end: start + SLEEP.length }), "Second one. " + SLEEP + " Last.");
  assert.equal(X.paragraphOf(text, null), "");
});

test("both modes: Fix claim and Better claim make the small fix after their source is found", () => {
  const docs = SRC.slice(SRC.indexOf("function docsMode()"), SRC.indexOf("function fieldMode()"));
  const field = SRC.slice(SRC.indexOf("function fieldMode()"));
  assert.equal((docs.match(/replaceMap\.set\(hash, pick \? await docSmallFix\(hash, seg, pick, live\) : \{ none: true \}\);/g) || []).length, 2, "Docs: a study's evidence and a better claim");
  assert.match(docs, /replaceMap\.set\(hash, have \? await docSmallFix\(hash, seg, have, null\) : \{ none: true \}\);/, "Docs: a refuting source it already had");
  assert.equal((field.match(/replaceMap\.set\(hash, pick \? await fieldSmallFix\(hash, seg, pick, live\) : \{ none: true \}\);/g) || []).length, 2, "fields too");
  assert.match(field, /replaceMap\.set\(hash, have \? await fieldSmallFix\(hash, seg, have, null\) : \{ none: true \}\)/);
  assert.match(docs, /paragraph: paragraphOf\(docText, seg\)/);
  assert.match(field, /paragraph: paragraphOf\(fieldText, seg\)/);
  assert.match(SRC, /^ {4}sourceFix: true, /m, "on since 2.21.111 (owner: \"On right away\")");
});

test("Replace in doc: the fixed words, then the citation on the fixed sentence, then its entry, one Undo", () => {
  const fn = sliceBetween(SRC, "    async function docReplaceWithEvidence(hash, anchor = null) {", "    /* Under a not-found card (panel; NOT_FOUND_COPY)");
  assert.match(fn, /const fixed = rep\.small && rep\.plain && rep\.plain !== seg\.text \? \{ \.\.\.seg, text: rep\.plain \} : null;/);
  assert.match(fn, /await citePlan\(fixed, styled, rep\.src, \{ swapped: rep\.spoken \? rep\.text : null, listOnly: Boolean\(rep\.spoken\) \}\)/, "the citation as Cite in doc adds one");
  assert.match(fn, /const head = fixed \? \[\{ action: "replace", find: seg\.text, replacement: rep\.plain, hint, freshHint: \(\) => segHint\(seg, anchor\) \}\] : \[\];/);
  assert.match(fn, /const steps = \[\.\.\.head, \.\.\.planned\.steps\];/, "the fixed words go in first");
  assert.match(fn, /const retry = citeRetry && head\.length \? \[\.\.\.head, \.\.\.citeRetry\] : citeRetry;/);
  assert.match(fn, /if \(fixed && put && !cache\.has\(hashText\(put\)\)\) cache\.set\(hashText\(put\), fixedVerdict\(\)\);/, "Tracely's own fix is not checked again");
  assert.match(fn, /await citePlan\(seg, styled, rep\.src, \{ anchor, swapped: rep\.text \}\)/, "the quote, as before");
});
