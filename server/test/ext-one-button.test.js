/* One line and one button on a card, and the fixes of the 2026-12-21 audit
 * (2.21.116). Owner, 2026-12-21: "people don't want to think that much …
 * just one little thing: 'octopuses have eight feet, not seven' … Instead of
 * four buttons … it could literally just be 'Fix It' … You choose whether to
 * say 'Delete Claim' or 'Fix Claim.' For 'Delete Claim,' say, for the caption
 * on the overlay, 'Claim is false and unneeded in text.'" And: "sometimes the
 * overlay jumps, and other times buttons don't really work when I click them
 * … audit everything". */
import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { sliceBetween } from "./helpers/anchors.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SRC = readFileSync(path.join(HERE, "..", "..", "extension", "content.js"), "utf8");
const io = { answer: null, calls: [] };
const X = vm.runInContext(`const CHECK_INTERVAL_MS = 10000; const FEATURES = { refList: true, sourceFix: true }; function hashText(s) { return "h" + s; }
  let tier = { plan: "pro" };
  function canRecommend() { return ["student", "pro"].includes(tier.plan); }
  async function api(route, body) { io.calls.push([route, body]); if (io.answer instanceof Error) throw io.answer; return io.answer; }
  ${sliceBetween(SRC, "  const ISSUE_VERDICTS =", "  /* Card titles")}
  ${sliceBetween(SRC, "  // Bibliography block", "  function wireChrome(")}
  ${sliceBetween(SRC, "  function keepTyped(shadow) {", "  function lsGet(key)")}
  ({ fixLine, cardWhy, claimAction, fixState, askCorrection, noteMoot, deleteEditFor, pageFor, pageAsk, PAGE_INPUT, pageEditFor, usableRevision, keepTyped, clearTyped,
     BETTER_COPY, LOOKUP_COPY, NOT_FOUND_COPY, REF_MESSAGES, setPlan: (p) => { tier = { plan: p }; } })`, vm.createContext({ URL, io }));
const plain = (v) => JSON.parse(JSON.stringify(v));

test("the line: what is right, from the fix itself, with no model", () => {
  assert.equal(X.fixLine("Octopuses have nine arms.", "Octopuses have eight arms."), "Octopuses have eight arms, not nine.");
  assert.equal(X.fixLine("Frankenstein was written by Charles Dickens.", "Frankenstein was written by Mary Shelley."), "Frankenstein was written by Mary Shelley, not Charles Dickens.");
  const long = "In the middle of the long and bitter war that split the country in two, the proclamation was issued by Thomas Jefferson in Washington that January.";
  assert.equal(X.fixLine(long, long.replace("Thomas Jefferson", "Abraham Lincoln")), "Abraham Lincoln, not Thomas Jefferson.", "a long sentence: only the part that changed");
  assert.equal(X.fixLine("Rome fell.", "Rome fell."), null, "no change");
  assert.equal(X.fixLine("Bats are blind.", "Many bats see well and hunt by sight at dusk in open country too."), null, "a rewrite, not a swap");
  assert.equal(X.fixLine("He went to the shop.", "He went in the shop."), null, "only a small word changed: that says nothing");
});

test("under a claim's title: one line, or none when the title says it", () => {
  X.setPlan("pro");
  const S = "Octopuses have nine arms.";
  assert.equal(X.cardWhy(S, { verdict: "false", explanation: "Octopuses have eight arms, not nine. They are cephalopods, like squid.", revision: "Octopuses have eight arms." }), "Octopuses have eight arms, not nine.", "the check's first sentence only");
  const wordy = "According to a wide range of marine biology references and museums, the common octopus and its many relatives have eight arms.";
  assert.equal(X.cardWhy(S, { verdict: "false", explanation: wordy, revision: "Octopuses have eight arms." }), "Octopuses have eight arms, not nine.", "a long one is said from the fix");
  // A lookup's "False claim": its correction, never "A source says otherwise …".
  const refuted = { verdict: "refuted", explanation: "Aquarium of the Pacific: “All octopuses have eight arms lined with suckers.”" };
  assert.equal(X.cardWhy(S, { ...refuted, correct: "Octopuses have eight arms." }), "Octopuses have eight arms, not nine.");
  assert.equal(X.cardWhy(S, { ...refuted, explanation: "A source says otherwise (Aquarium of the Pacific): “All octopuses have eight arms.”" }), "Aquarium of the Pacific: “All octopuses have eight arms.”", "saved by an earlier build");
  // Deleting is the only way out: his caption.
  assert.equal(X.cardWhy(S, { verdict: "false", explanation: wordy }, { none: true }), "Claim is false and unneeded in the text.");
  assert.equal(X.cardWhy(S, { verdict: "unverified" }), "No source online says this.");
  assert.equal(X.cardWhy(S, { verdict: "unverified" }, { none: true }), "", "the block under it says there is no fix");
  assert.equal(X.cardWhy(S, null), "");
});

test("the one button: Tracely decides between Fix it and Delete claim", () => {
  X.setPlan("pro");
  assert.equal(X.claimAction({ verdict: "false", revision: "R." }), "fix");
  assert.equal(X.claimAction({ verdict: "false" }), "find", "no fix yet: Fix it looks for one");
  assert.equal(X.claimAction({ verdict: "false" }, { loading: true }), "busy");
  assert.equal(X.claimAction({ verdict: "false" }, { text: "T." }), "ready");
  assert.equal(X.claimAction({ verdict: "false" }, { none: true }), "delete", "none online");
  assert.equal(X.claimAction({ verdict: "false" }, { failed: "Try again in a moment." }), "find", "a failed search is not an answer");
  X.setPlan("free");
  assert.equal(X.claimAction({ verdict: "false", revision: "R." }), "fix", "the check's own fix is every plan's");
  assert.equal(X.claimAction({ verdict: "false" }), "delete", "Free can't look for one");
  X.setPlan("pro");
  assert.equal(X.BETTER_COPY.replace, "Fix it");
  assert.equal(X.NOT_FOUND_COPY.fix, "Fix it");
  assert.doesNotMatch(SRC, /"Better claim"|"Suggest fix"|"Fix claim"/, "no surface keeps an old name");
});

test("Delete claim from the start when Fix it could only come back empty, never Fix it that turns into it", () => {
  X.setPlan("pro");
  const S = "Atlantis was home to trained dolphins.";
  const act = (text, f, st, rep) => X.claimAction(f, X.fixState(rep, text, f, st, "mla"));
  const searched = { list: [] };
  assert.equal(act(S, { verdict: "unverified" }, searched), "delete", "its lookup asked about it as written");
  assert.equal(X.fixState(undefined, S, { verdict: "unverified" }, searched, "mla").none, true, "so its line says there is no fix");
  assert.equal(act(S, { verdict: "false" }, searched), "delete");
  assert.equal(act(S, { verdict: "false" }, undefined), "find", "never searched: Fix it looks");
  assert.equal(act(S, { verdict: "false" }, { loading: true }), "find");
  const study = "Furthermore, a survey of 25 students at a California high school found that 22 students preferred using ChatGPT rather than traditional textbooks.";
  assert.equal(act(study, { verdict: "unverified" }, searched), "find", "its point, without the study, was never asked");
  const src = { stance: "refutes", verified: true, quote: "Atlantis is a legend told by Plato.", title: "Atlantis", publisher: "Britannica", url: "https://www.britannica.com/topic/Atlantis" };
  assert.equal(act(S, { verdict: "refuted" }, { list: [src] }), "find", "a source in hand makes the fix");
  const found = { text: "T." };
  assert.equal(X.fixState(found, S, { verdict: "false" }, searched, "mla"), found, "what a press found stands");
  assert.equal(act(S, { verdict: "false", revision: "R." }, searched), "fix", "the check's own fix is offered as before");
  X.setPlan("free");
  assert.equal(X.fixState(undefined, S, { verdict: "false" }, searched, "mla"), undefined, "Free: the button is the plan's");
  X.setPlan("pro");
  assert.equal((SRC.match(/if \(have \|\| askedAsWritten\(q, st\)\)/g) || []).length, 2, "the press goes by the same rule, both modes");
});

test("a refuted claim's correction: one small question from the source that says otherwise, and never a failure", async () => {
  const src = { stance: "refutes", verified: true, quote: "All octopuses have  eight arms.", title: "Octopus", publisher: "Aquarium of the Pacific" };
  io.calls.length = 0;
  io.answer = { revision: "Octopuses have eight arms." };
  assert.equal(await X.askCorrection("Octopuses have nine arms.", [{ stance: "context", quote: "x" }, src], "P."), "Octopuses have eight arms.");
  assert.deepEqual(plain(io.calls), [["/api/source-fix", { sentence: "Octopuses have nine arms.", quote: "All octopuses have eight arms.", paragraph: "P.", title: "Octopus", publisher: "Aquarium of the Pacific" }]]);
  io.answer = { revision: "Everything about this sentence is different now. And there are two of them." };
  assert.equal(await X.askCorrection("Octopuses have nine arms.", [src], ""), "", "not a small fix");
  io.answer = new Error("offline");
  assert.equal(await X.askCorrection("Octopuses have nine arms.", [src], ""), "");
  io.calls.length = 0;
  assert.equal(await X.askCorrection("Octopuses have nine arms.", [{ ...src, stance: "supports" }], ""), "");
  assert.equal(io.calls.length, 0, "no source that says otherwise: nothing is asked");
  assert.equal((SRC.match(/if \(verdict === "refuted" && !next\.revision && typeof askCorrection === "function"\)/g) || []).length, 2, "both modes, only when the check has no fix of its own");
});

test("a wrong claim needs no evidence: no 'Also here' about finding or citing a source on it", () => {
  // "If it's contradicted, it no longer needs evidence, so you wouldn't have to put 'also here needs evidence'."
  for (const kind of ["vague", "uncited", "nameonly", "unlisted", "page"]) {
    for (const v of ["false", "refuted", "incoherent", "unverified"]) assert.equal(X.noteMoot({ kind }, v), true, `${kind} on ${v}`);
    if (kind !== "vague") assert.equal(X.noteMoot({ kind }, "needs_citation"), false, kind);
  }
  assert.equal(X.noteMoot({ kind: "placeholder" }, "false"), false, "a note about something else stays");
});

test("a list's notes say it in their title", () => {
  assert.equal(X.REF_MESSAGES.refuncited, "");
  assert.equal(X.REF_MESSAGES.refdup, "");
});

// ── the audit ──────────────────────────────────────────────────────────────

test("Delete claim on a bulleted item: its marker is no part of what is looked for", () => {
  const doc = "Facts\n* World War II ended in 1944.\n* The Titanic sank in 1913.\n* Mars has three moons.\nThe end.";
  const mid = plain(X.deleteEditFor(doc, "The Titanic sank in 1913."));
  assert.ok(mid, "refused every time until 2.21.116");
  assert.doesNotMatch(mid.find + mid.replacement, /\*/);
  const asDocs = doc.replace(/^\* /gm, ""); // the document's own text has no markers
  assert.equal(asDocs.split(mid.find).length - 1, 1, "found once in the document");
  const after = asDocs.replace(mid.find, mid.replacement);
  assert.doesNotMatch(after, /Titanic/);
  assert.match(after, /World War II ended in 1944\.[\s\S]*Mars has three moons\.[\s\S]*The end\./, "nothing beside it goes");
  // Numbered, and the same passage twice.
  const twice = "1. Bats are blind. Owls are not.\n2. Bats are blind. Owls are not.";
  assert.deepEqual([X.deleteEditFor(twice, "Bats are blind.").occurrences > 1, X.deleteEditFor(twice, "Bats are blind.").replacement.includes("1.")], [true, false]);
  // A paragraph with no list is as it was.
  assert.deepEqual(plain(X.deleteEditFor("One here. Two here. Three here.", "Two here.")).replacement.includes("Two"), false);
});

test("the page box takes a poem's lines and a play's act, scene and line", () => {
  const poem = { label: "Add the line numbers" }, play = { label: "Add act, scene and line" }, page = {};
  assert.equal(X.pageFor(poem, "5-8"), "lines 5-8");
  assert.equal(X.pageFor(poem, "line 5"), "line 5");
  assert.equal(X.pageFor(poem, "lines 5–8"), "lines 5–8");
  assert.equal(X.pageFor(play, "3.1.56"), "3.1.56");
  assert.equal(X.pageFor(page, "p. 45"), "45");
  for (const ok of ["45", "45-46", "iv", "3.1.56", "3.1.56-60", "lines 5-8", "line 5"]) assert.equal(X.PAGE_INPUT.test(ok), true, ok);
  for (const no of ["", "forty", "3.", "lines"]) assert.equal(X.PAGE_INPUT.test(no), false, no);
  assert.equal(X.pageEditFor("“Two roads” (Frost).", "“Two roads” (Frost)", "lines 5-8", "mla"), "“Two roads” (Frost, lines 5–8).");
  assert.equal(X.pageEditFor("“To be” (Shakespeare).", "“To be” (Shakespeare)", "3.1.56", "mla"), "“To be” (Shakespeare 3.1.56).");
  assert.equal(X.pageEditFor("“To be” (Shakespeare, 1603).", "“To be” (Shakespeare, 1603)", "3.1.56", "apa"), "“To be” (Shakespeare, 1603, 3.1.56).");
  assert.equal(X.pageEditFor("“So” (Lee, 2019).", "“So” (Lee, 2019)", "45", "apa"), "“So” (Lee, 2019, p. 45).", "a page is as it was");
  assert.deepEqual([X.pageAsk(poem)[1], X.pageAsk(page)[1]], ["Add lines", "Add page"]);
});

test("a fix the edit would refuse is never offered: one that leaves a bracket or a quote open", () => {
  assert.equal(X.usableRevision("Teens slept less in 2020.", "Teens slept less (in 2020."), "");
  assert.equal(X.usableRevision("Teens slept less in 2020.", "Teens slept “less in 2020."), "");
  assert.equal(X.usableRevision("Teens slept less in 2020.", "Teens slept less (in 2021)."), "Teens slept less (in 2021).");
});

test("a link being pasted keeps its box, its words and its caret when the panel is redrawn", () => {
  const input = (hash, value = "") => ({ dataset: { urlInput: hash }, value, selectionStart: 3, selectionEnd: 3, focused: 0, focus() { this.focused++; }, setSelectionRange(a, b) { this.sel = [a, b]; } });
  const shadow = { boxes: [input("a", "https://nasa.gov/x"), input("b")], activeElement: null, querySelectorAll() { return this.boxes; } };
  shadow.activeElement = shadow.boxes[0];
  const back = X.keepTyped(shadow);
  shadow.boxes = [input("b"), input("a")]; // render(): the panel is new, its boxes empty
  back();
  assert.deepEqual(shadow.boxes.map((i) => i.value), ["", "https://nasa.gov/x"]);
  assert.deepEqual([shadow.boxes[1].focused, plain(shadow.boxes[1].sel), shadow.boxes[0].focused], [1, [3, 3], 0]);
  X.clearTyped(shadow, "a");
  assert.equal(shadow.boxes[1].value, "", "cited: the box is empty again");
  assert.equal((SRC.match(/typedBack\?\.\(\);/g) || []).length, 2, "both modes");
});

test("wired: every refusal is said on the card that asked, and ends with the text it was about", () => {
  const find = sliceBetween(SRC, "    function paintUnfound(", "    function paintSources(");
  assert.equal((find.match(/popEditNote\(`rep:\$\{hash\}`, put\);\n\s+popEditNote\(`del:\$\{hash\}`, put\);/g) || []).length, 2, "the not-found card and a wrong claim's");
  assert.match(SRC, /const tv = editView\(`trim:\$\{hash\}`, TRIM_COPY\.remove\);/, "Remove the detail says Applying, and why not");
  assert.match(SRC, /if \(st\.state === "already" \|\| \(st\.state === "failed" && st\.final\)\) \{ if \(docText !== st\.base\)/);
  assert.match(SRC, /setEditState\(key, \{ state: "failed", note, final, base: docText \}\);/);
  // A text box: "Replaced" only when it was, not when it was only copied.
  const field = SRC.slice(SRC.indexOf("function fieldMode()"));
  assert.doesNotMatch(field, /fixInField\([^)]*\); fieldFixed\.add\(/);
  assert.match(field, /const seg = showWhereTarget\(hash\);\n\s+if \(!tracked \|\| !tracked\.isConnected \|\| !seg\) \{ showWhereMissed = hash;/, "Show me where never does nothing");
});

test("wired: nothing moves under the pointer", () => {
  // The sources list keeps its place through a repaint; a repaint of the same card leaves it where it is.
  assert.match(SRC, /if \(popStepShown === stepNow && popCard\.isConnected\) \{\n\s+const inList = popCard\.querySelector\("\[data-pop-sources\]"\)\?\.scrollTop/);
  assert.match(SRC, /const again = Boolean\(popSide\) && popPlanFor === String\(popStepShown\) && Math\.abs\(cardH - popPlanH\) < 2;/);
  assert.match(SRC, /if \(!placed && popUnderPointer\(\)\) popLostAt = 0;/, "never closed from under the pointer");
  assert.match(SRC, /const popOwns = \(hash\) => hash === popHash \|\| \(popHash != null && hash != null && popSteps\.get\(popHash\)\?\.backTo === hash\);/, "a note opened from its sentence's card hangs from that sentence");
  assert.match(SRC, /placeBubble\(t\);\n\s+placeCursor\(t\); \/\/ after the bar[^\n]*\n\s+markReady\(t\);/, "Accept and Reject are placed before they wake, so they never appear and then jump");
  // The panel: its top holds while the pointer is on it.
  const hold = vm.runInContext(`let panelPos = null; const getComputedStyle = () => ({ bottom: "70px" });
    ${sliceBetween(SRC, "  function panelHold(shadow) {", "  function lsGet(key)")}
    panelHold`, vm.createContext({}));
  const panel = (top, over, scrollTop = 0) => { const list = { scrollTop }; return { style: {}, list, on: {}, matches: () => over, getBoundingClientRect: () => ({ top }), querySelector: () => list, addEventListener(t, f) { this.on[t] = f; } }; };
  const run = (was, now) => { const sh = { p: was, querySelector() { return this.p; } }; const back = hold(sh); sh.p = now; back(); return now; };
  const shorter = run(panel(200, true), panel(260, true));
  assert.equal(shorter.style.bottom, "130px", "60px shorter: its foot lifts, its top stays");
  shorter.on.pointerleave();
  assert.equal(shorter.style.bottom, "", "it settles once the pointer leaves");
  assert.equal(run(panel(200, false), panel(260, false)).style.bottom, undefined, "pointer elsewhere: as before");
  assert.equal(run(panel(200, true), panel(150, true, 80)).list.scrollTop, 30, "taller: its list scrolls back by what it grew");
});
