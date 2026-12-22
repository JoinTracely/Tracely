/* Each finding's own mark, and Contradicted's card (2.21.117). Owner,
 * 2026-12-21: "'Contradicted' looks weird because it's the same red dot as
 * all the other ones … make all the different overlays different.
 * 'Contradicted' should stand out in a certain way with a certain look."
 * The design: Figma "Tracely extension UI", Proposals 2026-12-21, section C
 * (Contradicted, version B: the solid red band). */
import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { sliceBetween } from "./helpers/anchors.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SRC = readFileSync(path.join(HERE, "..", "..", "extension", "content.js"), "utf8");
const X = vm.runInContext(`
  ${sliceBetween(SRC, "  const MARK_COLORS =", "\n")}
  ${sliceBetween(SRC, "  const CITE_TIP_KINDS =", "\n")}
  ${sliceBetween(SRC, "  const EVIDENCE_TIP_KINDS =", "\n")}
  ${sliceBetween(SRC, "  const LOOK_ICON = {", "  // [kind, its MARK_COLORS key")}
  const BETTER_COPY = { none: "Claim is false and unneeded in the text." };
  ${sliceBetween(SRC, "  function credHost(url) {", "  // On a dot boundary")}
  ${sliceBetween(SRC, "  function contradictedPair(", "  function claimAction(")}
  ({ MARK_COLORS, LOOK_ICON, VERDICT_LOOK, lookOf, lookSvg, tipLook, LOOK_AMBER, contradictedPair, aroundChange })`, vm.createContext({ URL }));

test("every verdict and every underlined note has a mark, and the verdicts' are all different shapes", () => {
  const verdicts = ["false", "refuted", "unverified", "incoherent", "questionable", "needs_citation", "wrong_source"];
  const drawn = verdicts.map((v) => X.lookSvg(X.lookOf(v)));
  assert.equal(new Set(drawn).size, verdicts.length, "told apart by shape, not only by colour");
  for (const svg of drawn) assert.match(svg, /^<svg viewBox="0 0 16 16"[^>]*>.+<\/svg>$/);
  assert.equal(X.lookOf("accurate"), "", "nothing for a sentence that isn't flagged");
  assert.equal(X.tipLook({ kind: "offtopic" }), "fit");
  assert.equal(X.tipLook({ kind: "vague" }), "search", "a source nobody could find needs evidence");
  assert.equal(X.tipLook({ kind: "refuncited" }), "quotes");
  assert.equal(X.tipLook({ kind: "thesis" }), "", "a writing note keeps its own");
});

test("a mark is drawn in its underline's colour; only a thin amber one is darkened, and only on white", () => {
  for (const [look, draw] of Object.entries(X.LOOK_ICON)) assert.doesNotMatch(draw("#fff").replace(/#fff/g, ""), /#[0-9a-f]{3,6}/i, `${look} paints no colour of its own`);
  assert.match(SRC, new RegExp(`\\.kico\\.look\\.k-cite \\{ color: ${X.LOOK_AMBER}; \\}`));
  assert.match(SRC, /:host\(\.tracely-dark\) \.kico\.look\.k-cite \{ color: \$\{MARK_COLORS\.wrong_source\}; \}/);
});

test("Contradicted sets your words against what is so, and only puts words in a source's mouth that it said", () => {
  const S = "World War II ended in 1944.";
  const why = "World War II ended in 1945, not 1944.";
  assert.deepEqual({ ...X.contradictedPair(S, why, "World War II ended in 1945.") }, { wrote: S, who: "In fact", says: why }, "no source read: the check's own line, credited to nobody");
  const nasa = { stance: "refutes", verified: true, groupAuthor: "NASA", url: "https://nasa.gov/a", quote: "“It can't be seen from orbit with the naked eye.”" };
  assert.deepEqual({ ...X.contradictedPair("The Great Wall is visible from space.", "w", "", [{ stance: "supports", quote: "x", publisher: "Blog" }, nasa]) },
    { wrote: "The Great Wall is visible from space.", who: "NASA says", says: "It can't be seen from orbit with the naked eye." });
  assert.equal(X.contradictedPair(S, why, "", [{ ...nasa, verified: false }]).who, "In fact", "never a source whose page wasn't read");
  assert.equal(X.contradictedPair(S, why, "", [{ ...nasa, groupAuthor: "", publisher: "" }]).who, "nasa.gov says", "a source with no name goes by its site");
  assert.equal(X.contradictedPair(S, "Claim is false and unneeded in the text.", ""), null, "deleting is the way out: its one line says so");
  assert.equal(X.contradictedPair(S, "", ""), null);
});

test("a long sentence is cut around the word its fix changes, whole words", () => {
  const long = "After years of careful planning, many meetings and a great deal of public debate across the whole country, the treaty was finally signed in the autumn of 1783 by four men in Paris.";
  const cut = X.aroundChange(long, long.replace("1783", "1784"));
  assert.ok(cut.includes("1783"), cut);
  assert.ok(cut.startsWith("…") && cut.length <= 94, cut);
  assert.ok(long.includes(cut.replace(/…/g, "")), "its own words, untouched");
  assert.equal(X.aroundChange("Short one.", "x"), "Short one.");
  assert.match(X.aroundChange(long, ""), /^After years .+…$/, "no fix to compare: from its start");
});

test("wired: the band is Contradicted's alone, the tail and corner mark follow it, and every finding has one action and a quiet way out", () => {
  assert.equal((SRC.match(/<div class="top\$\{f\.verdict === "false" \? " band" : ""\}">/g) || []).length, 2, "both panels");
  assert.match(SRC, /\.card:not\(\.shut\) > \.top\.band \{/, "only the open card");
  assert.match(SRC, /band: f\.verdict === "false" \}/);
  assert.match(SRC, /path\.setAttribute\("fill", tailFill\(above\)\);/);
  assert.match(SRC, /color: band \? "#fff" : "#ff5900"/);
  const pop = sliceBetween(SRC, "    function paintPop() {", "    /* \"Explain in depth\" inside the fix card");
  assert.equal((pop.match(/put\(dmOne\(row, dis\)/g) || []).length, 2, "the problem card and Not found online");
  assert.doesNotMatch(pop, /dmGrid\(/);
  assert.match(SRC, /put\(dmOne\(\[first\], dismiss\)\);/, "a citation note's card");
  assert.match(SRC, /if \(from\.backTo\) put\(dmBlock\(citeTipBlockLabel\(tip\)/, "its words are the line above it: said again only when it was opened from another card");
});

test("a source found is cited in one press, and how that went is said where every cite's is", () => {
  const pop = sliceBetween(SRC, "    function paintPop() {", "    /* \"Explain in depth\" inside the fix card");
  assert.match(pop, /const citeNow = Boolean\(found\) && !hasRevision && canEditDoc\(\) && \(replaceFor\(hash\) \|\| !nameTheSource\(/, "naming a source rewrites the sentence: read first, on the sources step");
  assert.match(pop, /const pick = evFound \? ev\.list\.findIndex\(\(x\) => citableHere\(x\)\) : -1;/, "never one that says otherwise");
  assert.match(pop, /if \(pst\.step === "problem" && pst\.citing && \["applied", "undoing", "already", "failed"\]\.includes\(editState\(pst\.citing\)\)\)/);
});

// Found on the stand-in, 2026-12-22: a fact Tracely's own lookup had backed said "Find a source", with the source already in hand.
test("a fact Tracely already found a source for offers that source, never another search", () => {
  const paint = sliceBetween(SRC, "      // \"Needs evidence\": what Tracely's own search (EVIDENCE_FIRST) found so far.", "      const evDone = ");
  const ev = (verdict, st) => vm.runInContext(`(() => { const f = { verdict: ${JSON.stringify(verdict)} }, hash = "h", sourcesMap = new Map(${JSON.stringify(st ? [["h", st]] : [])});
    const isEvidenceFirst = (v) => v === "questionable", citableHere = (x) => x.ok !== false;
    ${paint}
    return Boolean(ev); })()`, vm.createContext({}));
  assert.equal(ev("needs_citation", { loading: false, list: [{ url: "a" }] }), true);
  assert.equal(ev("needs_citation", { loading: false, list: [{ url: "a", ok: false }] }), false, "only one that can be cited here");
  assert.equal(ev("needs_citation", { loading: false, list: [] }), false, "nothing found: Find a source");
  assert.equal(ev("needs_citation", { loading: true }), false);
  assert.equal(ev("needs_citation", null), false);
  assert.equal(ev("questionable", { loading: true }), true, "as before");
});
