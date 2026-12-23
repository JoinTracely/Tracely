/* Owner, 2026-10-15, with an answer key for a twenty-sentence test sheet
 * (fixtures/citation-key.js) on which Tracely got 11 of 20:
 *   - "Correct fact, wrong citation" (Venus cited to the OECD and the CDC,
 *     PISA and neuroplasticity to NASA): the owner chose an amber "Wrong
 *     source" card. The server's wrong-source check (lib/citeFit.js,
 *     test/cite-fit.test.js) answers "wrong_source", only to a build that
 *     asks (FEATURES.citeFit, on since 2.21.119: the owner, 2026-12-23, of
 *     a "(Wolfe)" with no mark, "Isnt this supposed to have yellow?").
 *   - "Correct fact, missing citation" where an organisation is named and
 *     not cited ("The Centers for Disease Control and Prevention
 *     recommends …"): "named sources only", the extension's "Source not
 *     cited" note (orgCredited), as for a study's source on 10-14.
 *   - Acronyms (UNESCO, NASA) are names: a sentence naming one is not a
 *     general statement, whose "Needs evidence" flagShown hides. */
import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { sliceBetween } from "./helpers/anchors.js";
import { CITATION_KEY, CITATION_KEY_DOC } from "./fixtures/citation-key.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SRC = readFileSync(path.join(HERE, "..", "..", "extension", "content.js"), "utf8");
const X = vm.runInContext(`
  const CHECK_INTERVAL_MS = 10000;
  const FEATURES = { citeHintsToggle: false, citeFit: true };
  function hashText(s) { return s; }
  ${sliceBetween(SRC, "  const ISSUE_VERDICTS =", "  /* Card titles")}
  ${sliceBetween(SRC, "  const VERDICT_LABEL =", '  /* A "Needs evidence" sentence')}
  ${sliceBetween(SRC, "  // The mark vocabulary is the desktop app's", "  const MARK_PENDING")}
  ${sliceBetween(SRC, "  const MARK_PATTERN =", "  const MARK_ICON_RANK")}
  ${sliceBetween(SRC, "  // Bibliography block", "  function wireChrome(")}
  ({ FEATURES, fitKey, askedFit, sourceUnasked, fitKeySeen, flagShown, isGeneralStatement, citationHygieneTips, orgCredited, replacedCitationOf, flaggedCitationOf, verdictCat, ISSUE_VERDICTS, VERDICT_LABEL, MARK_COLORS, VERDICT_WASH, VERDICT_TEXT, MARK_PATTERN, MARK_ICON })`, vm.createContext({}));

const byN = (n) => CITATION_KEY.find((x) => x.n === n).text;

test("wrong_source: amber, a citation issue, titled \"Wrong source cited\", drawn in an essay and never in a quiet kind", () => {
  assert.ok(X.ISSUE_VERDICTS.includes("wrong_source"));
  assert.equal(X.VERDICT_LABEL.wrong_source, "Wrong source cited");
  assert.equal(X.MARK_COLORS.wrong_source, "#ffb800", "amber, the citation colour");
  assert.equal(X.MARK_COLORS.wrong_source, X.MARK_COLORS.cite_tip, "the citation notes' colour");
  assert.equal(X.VERDICT_WASH.wrong_source, "#fff4d6");
  assert.equal(X.VERDICT_TEXT.wrong_source, "#a67500");
  assert.equal(X.MARK_PATTERN.wrong_source, "solid");
  assert.equal(X.MARK_ICON.wrong_source, "cite");
  assert.equal(X.verdictCat("wrong_source"), "cite", "under the Citations tab");
  assert.match(SRC, /function verdictKind\(v\) \{\s*return [^;]*v === "wrong_source" \? "cite"/, "its dot is the citation dot");
  assert.match(SRC, /const STORED_VERDICTS = new Set\(\[[^\]]*"wrong_source"/, "kept with the doc like the rest");
  const f = { verdict: "wrong_source", explanation: "NASA does not publish PISA results; the OECD does." };
  assert.equal(X.flagShown(f, {}, "prose", byN(8)), true);
  assert.equal(X.flagShown(f, {}, "poem", byN(8)), false);
});

test("a source picked for a wrong-source sentence takes the wrong citation's place, and the wrong work is never looked up", () => {
  assert.equal(X.replacedCitationOf("wrong_source", byN(8))?.raw, "(NASA, 2023)");
  assert.equal(X.flaggedCitationOf("wrong_source", byN(8)), null, "no \"Find the cited work\": it is not the work the claim comes from");
  assert.equal(X.replacedCitationOf("questionable", byN(8))?.raw, "(NASA, 2023)", "the doubtful verdicts as before");
  assert.equal(X.replacedCitationOf("accurate", byN(8)), null);
});

/* Owner, 2026-12-23: a Doc on Apollo 11 whose television audience cites
 * "(Wolfe)", listed as Tom Wolfe's book on the Mercury astronauts. */
const WOLFE = "An estimated 600 million people around the world watched the landing on television (Wolfe).";
const ENTRY = "Wolfe, Tom. The Right Stuff. Farrar, Straus and Giroux, 1979.";
const DOC = `Apollo 11 landed in 1969. ${WOLFE}\n\nWork Cited\n${ENTRY}`;

test("the right source takes the place of a wrong \"(Wolfe)\", not a seat beside it", () => {
  assert.equal(X.replacedCitationOf("wrong_source", WOLFE)?.raw, "(Wolfe)");
  assert.equal(X.replacedCitationOf("accurate", WOLFE), null);
  assert.equal(X.replacedCitationOf("wrong_source", "It was watched by millions (Wolfe), many of them children (Lee)."), null, "two of them: never a guess");
  assert.equal(X.replacedCitationOf("wrong_source", "It was watched by millions (Wolfe) and more (NASA, 2019).")?.raw, "(NASA, 2019)", "the dated one, as before");
});

test("a verdict remembers which entry it was asked about, and is asked again when that changes", () => {
  const seg = { hash: "w", text: WOLFE };
  const asked = { verdict: "accurate", ...X.askedFit(WOLFE, DOC) };
  assert.equal(asked.fit, ENTRY, "the entry's own hash (the harness hashes to the text)");
  const twice = (f, text) => [X.sourceUnasked(f, seg, text), X.sourceUnasked(f, seg, text)];
  X.fitKeySeen.clear();
  assert.deepEqual(twice(asked, DOC), [false, false], "asked, and nothing changed: never again");
  assert.deepEqual(twice({ verdict: "accurate" }, DOC), [false, true], "a verdict from before 2.21.119: once the entry is seen the same on two reads");
  X.fitKeySeen.clear();
  const early = { verdict: "accurate", ...X.askedFit(WOLFE, WOLFE) };
  assert.equal(early.fit, undefined, "no Works Cited yet: the server read no citation there");
  assert.deepEqual(twice(early, WOLFE), [false, false]);
  assert.deepEqual(twice(early, DOC), [false, true], "the Works Cited is added: asked");
  X.fitKeySeen.clear();
  assert.equal(X.sourceUnasked(early, seg, DOC.replace("Farrar, Straus and Giroux, 1979.", "Farr")), false, "still being typed");
  assert.equal(X.sourceUnasked(early, seg, DOC), false, "changed since the last read");
  assert.equal(X.sourceUnasked(early, seg, DOC), true);
  X.fitKeySeen.clear();
  const wrong = { verdict: "wrong_source", fit: ENTRY };
  assert.deepEqual(twice(wrong, DOC), [false, false]);
  assert.deepEqual(twice(wrong, DOC.replace(ENTRY, "Wolfe, Ann. Watching Apollo: Television and the Moon Landing. 2009.")), [false, true], "the entry was the mistake, and is put right");
});

test("a verdict with another problem, a lookup's answer or Tracely's own fix is never asked again", () => {
  const seg = { hash: "w", text: WOLFE };
  for (const f of [undefined, { verdict: "false" }, { verdict: "accurate", lookup: "backed" }, { verdict: "accurate", fixed: true }, { verdict: "wrong_source" }]) {
    X.fitKeySeen.clear();
    assert.deepEqual([X.sourceUnasked(f, seg, DOC), X.sourceUnasked(f, seg, DOC)], [false, false], JSON.stringify(f));
  }
  assert.equal(X.fitKey("Venus takes 243 days (OECD, 2023).", ""), "1", "a dated citation is asked about with no entry");
  assert.equal(X.fitKey("Venus takes 243 days.", DOC), "");
  assert.match(X.fitKey("The mission cost billions (NASA).", "x\nWorks Cited\nNational Aeronautics and Space Administration. Apollo 11. 2019."), /^National Aeronautics/);
  assert.equal((SRC.match(/\.\.\.askedFit\(todo\.find\(\(x\) => x\.hash === f\.id\)\?\.text, (?:docText|fieldText)\)/g) ?? []).length, 2, "kept with the verdict in both modes");
});

test("the check asks for the wrong-source check only while FEATURES.citeFit is on", () => {
  assert.match(SRC, /citeFit: true, {8}\/\/ \/api\/check also asks/);
  const asks = SRC.match(/\.\.\.\(FEATURES\.citeFit \? \{ citeFit: true \} : \{\}\)/g) ?? [];
  assert.equal(asks.length, 2, "the Docs check and the field check");
});

test("an organisation credited by name with no citation is \"Source not cited\": the key's 3 and 16", () => {
  const notes = X.citationHygieneTips(CITATION_KEY_DOC).filter((t) => t.kind === "uncited");
  const flagged = new Set(notes.map((t) => CITATION_KEY.find((x) => x.text === t.quote)?.n));
  for (const n of [3, 16]) assert.ok(flagged.has(n), `sentence ${n}`);
  for (const n of [1, 6, 10, 13, 4, 8, 14, 19]) assert.ok(!flagged.has(n), `sentence ${n} carries a citation`);
  assert.deepEqual([...flagged].sort((a, b) => a - b), [3, 12, 16, 17], "12 and 17 name the OECD uncited too; their red card carries the note");
  assert.equal(notes.find((t) => t.quote === byN(3)).source, "Centers for Disease Control and Prevention");
  assert.match(notes.find((t) => t.quote === byN(3)).message, /^It names Centers for Disease Control and Prevention but doesn't cite it\.$/);
});

test("who counts as an organisation: an acronym or a body's name — never a person, and not where it sits", () => {
  const cases = [
    ["The Centers for Disease Control and Prevention recommends that teens sleep more.", "Centers for Disease Control and Prevention"],
    ["In 2023, UNESCO published guidance on generative AI.", "UNESCO"],
    ["Because the OECD identified an association, schools acted.", "OECD"],
    ["In 2024 the regional director of the National Labor Relations Board in Boston found that the firing was illegal.", "National Labor Relations Board"],
    ["The World Health Organization has warned that loneliness harms health.", "World Health Organization"],
    ["Einstein found that light bends near the Sun.", ""],
    ["Shakespeare wrote Hamlet around 1600.", ""],
    ["The study found that sleep matters.", ""],
    ["Many experts recommend more sleep.", ""],
  ];
  for (const [s, want] of cases) assert.equal(X.orgCredited(s), want, s);
});

test("no note where the writing cites nothing, where the next sentence cites it, or where the reference list names the body", () => {
  const S = "The Centers for Disease Control and Prevention recommends that teenagers sleep 8 to 10 hours a night.";
  assert.equal(X.citationHygieneTips(`${S} Sleep matters for grades.`).filter((t) => t.kind === "uncited").length, 0, "writing that cites nothing: the check's own Missing citation asks there");
  const cited = "Phones distract students (Kim, 2021).";
  assert.equal(X.citationHygieneTips(`${cited}\n${S}`).filter((t) => t.kind === "uncited").length, 1);
  assert.equal(X.citationHygieneTips(`${cited}\n${S} This was confirmed again in 2024 (CDC, 2024).`).filter((t) => t.kind === "uncited").length, 0, "the next sentence cites it");
  const listed = `${cited}\n${S}\n\nWorks Cited\nCenters for Disease Control and Prevention. (2024). Sleep in teens. cdc.gov.\nKim, J. (2021). Phones. Journal.`;
  assert.equal(X.citationHygieneTips(listed).filter((t) => t.kind === "uncited").length, 0, "MLA: named in the sentence, listed in Works Cited, is cited");
  const byInitials = `${cited}\nThe CDC recommends that teenagers sleep 8 to 10 hours.\n\nReferences\nCenters for Disease Control and Prevention. (2024). Sleep in teens. cdc.gov.\nKim, J. (2021). Phones. Journal.`;
  assert.equal(X.citationHygieneTips(byInitials).filter((t) => t.kind === "uncited").length, 0, "the CDC is the entry spelled out");
});

test("an acronym is a name, so a sentence naming one is not a general statement; \"AI\" is still a word", () => {
  assert.equal(X.isGeneralStatement(byN(16)), false, "UNESCO");
  assert.equal(X.isGeneralStatement(byN(17)), false, "OECD");
  assert.equal(X.isGeneralStatement(byN(19)), false, "(NASA, 2023)");
  assert.equal(X.isGeneralStatement("Teachers should explain how AI tools can be wrong."), true);
  assert.equal(X.isGeneralStatement(byN(5).split(". ")[0] + "."), true, "the key's 5: a general claim");
});
