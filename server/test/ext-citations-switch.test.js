/* The citations switch (content.js, after kindShown: citationsOn; the widget
 * chrome: citeHeadHtml, citePeekHtml). Owner, 2026-12-14: "Some literature
 * needs citations, others do not. Example, if I only write Lamine Yamal is 19
 * years old, that should not need a citation … Please add a toggle next to the
 * Tracely logo when you open the widget, and also when you hover over the
 * widget on the bottom without clicking it, have something extend out of it
 * with a subtle animation where you turn or turn off whether Tracely should
 * find citations." His choices: on or off only, for each document, on by
 * default; off still checks the facts; on underlines a true but uncited fact
 * in blue. */
import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { sliceBetween } from "./helpers/anchors.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SRC = readFileSync(path.join(HERE, "..", "..", "extension", "content.js"), "utf8");

function between(from, to) {
  const a = SRC.indexOf(from);
  const b = SRC.indexOf(to, a);
  assert.ok(a > 0 && b > a, `content.js: could not find ${from} .. ${to}`);
  return SRC.slice(a, b);
}

const SHARED = (features) => `const CHECK_INTERVAL_MS = 10000; const FEATURES = ${JSON.stringify(features)}; function hashText(s) { return "h" + String(s).length; }
  ${sliceBetween(SRC, "  const ISSUE_VERDICTS =", "  /* Card titles")}
  ${between("  /* Card titles", "  const MARK_PENDING")}
  ${between("  const MARK_PATTERN =", "  const MARK_ICON_RANK")}
  ${between("  /* ── Settings → the widget", '  /* ── "Explain in depth" (2.20.0)')}
  ${sliceBetween(SRC, "  // Bibliography block", "  function wireChrome(")}`;

function load(features = { lookupFirst: true, quoteTips: true, citationsSwitch: true }) {
  const stored = [];
  const ctx = vm.createContext({
    URL, localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    setTimeout: () => 0, clearTimeout() {},
    storageGet: () => {}, storageSet: (o) => stored.push(o), storageOnChanged() {}, extCall: () => null,
  });
  const X = vm.runInContext(`${SHARED(features)}
    ({ flagShown, notePrefs, kindShown, citationsOn, setCitationsOn, citesAsked, lookupHides, lookedUp, couldCiteItems, tipKindShown,
       verdictLabel, VERDICT_LABEL, MARK_COLORS, VERDICT_WASH, VERDICT_TEXT, MARK_ICON, verdictCat, tallyOf, LOOKUP_COPY, classifyFinding, CLASSIFY_GEN,
       citeHeadHtml, citeOffStripHtml, citePeekHtml, panelHeadHtml, CITE_SWITCH_COPY,
       setKey: (k) => { citeDocKey = k; }, docPrefs: () => docPrefsAll })`, ctx);
  X.stored = stored;
  X.notePrefs({});
  return X;
}

const FIGURE = "In 2019, 64 percent of teenagers in the United States owned a smartphone.";
const CITED = "In 2019, 64 percent of teenagers in the United States owned a smartphone (Pew Research Center, 2019).";
const read = (stance) => ({ url: `https://example.org/${stance}`, title: "A source", publisher: "Pew Research Center", stance, verified: true, quote: `It says ${stance}.` });
const shown = (X, verdict, text = FIGURE, before = false) => X.flagShown({ verdict, confidence: "high" }, {}, "prose", text, false, "", before);

test("each document's own: on by default, Settings' Citation issues for a document with no choice, the writer's choice per document", () => {
  const X = load();
  X.setKey("docA");
  assert.equal(X.citationsOn(), true, "on, the owner's default");
  X.notePrefs({ showCitations: false });
  assert.equal(X.citationsOn(), false, "a document with no choice follows Settings");
  X.setCitationsOn(true);
  assert.equal(X.citationsOn(), true, "its own choice comes first");
  assert.deepEqual({ ...X.docPrefs().docA }, { cite: true });
  assert.ok(X.stored.some((o) => o.docPrefs?.docA?.cite === true), "kept with the document's own settings (docPrefs)");
  X.setKey("docB");
  assert.equal(X.citationsOn(), false, "another document keeps its own");
  X.setCitationsOn(false);
  X.notePrefs({});
  assert.equal(X.citationsOn(), false, "off stays off when Settings is on");
  X.setKey("docA");
  assert.equal(X.citationsOn(), true);
  X.setKey(null);
  X.setCitationsOn(false);
  assert.equal(X.citationsOn(), true, "no document, no switch: Settings decides");
});

test("on: a claim that needs a source is blue at once and still looked up; the citation issues show", () => {
  const X = load();
  X.setKey("doc");
  assert.equal(X.citesAsked(), true);
  for (const v of ["questionable", "needs_citation"]) {
    assert.equal(X.lookupHides(v), false, v);
    assert.equal(shown(X, v), true, `${v} is drawn before its lookup`);
    assert.equal(shown(X, v, FIGURE, true), true, `${v} is still looked up`);
  }
  assert.equal(shown(X, "wrong_source"), true);
  assert.equal(shown(X, "needs_citation", CITED), false, "citing it ends the line");
  assert.equal(X.tipKindShown({ kind: "vague", quote: FIGURE }), true, "the unnamed source's note is back");
  assert.equal(X.tipKindShown({ kind: "page", quote: FIGURE }), true);
});

test("off: nothing asks for a source, the facts are still checked and looked up", () => {
  const X = load();
  X.setKey("doc");
  X.setCitationsOn(false);
  assert.equal(X.citesAsked(), false);
  assert.equal(shown(X, "needs_citation"), false);
  assert.equal(shown(X, "needs_citation", FIGURE, true), false, "an accurate claim with no citation is not even looked up");
  assert.equal(shown(X, "wrong_source"), false);
  assert.equal(shown(X, "questionable"), false, "waits for its lookup, as before the switch");
  assert.equal(shown(X, "questionable", FIGURE, true), true, "and is looked up");
  for (const v of ["false", "incoherent", "refuted", "unverified"]) assert.equal(shown(X, v), true, `${v}: a wrong fact is always shown`);
  for (const kind of ["page", "uncited", "unlisted", "mixedstyle", "vague"]) assert.equal(X.tipKindShown({ kind, quote: FIGURE }), false, kind);
});

test("a source backs it and it cites nothing: Needs a citation, blue, its card the source; off, nothing", () => {
  const X = load();
  X.setKey("doc");
  const f = { verdict: "questionable", explanation: "Needs a source.", revision: "Most teenagers owned a smartphone.", confidence: "high" };
  const backed = X.lookedUp(f, "backed", [read("supports")]);
  assert.equal(backed.verdict, "needs_citation");
  assert.equal(backed.from, "questionable");
  assert.equal(backed.lookup, "backed");
  assert.equal(backed.explanation, X.LOOKUP_COPY.backedUncited);
  assert.equal(backed.revision, "", "what it needs is a citation, not a rewrite");
  assert.equal(X.lookedUp({ ...f, verdict: "needs_citation" }, "backed", []).verdict, "needs_citation");
  assert.equal(X.verdictLabel("needs_citation", FIGURE), "Needs a citation");
  assert.equal(X.flagShown({ ...backed }, {}, "prose", FIGURE, false, "", false), true, "drawn while the document asks for citations");
  X.setCitationsOn(false);
  assert.equal(X.flagShown({ ...backed }, {}, "prose", FIGURE, false, "", false), false, "off: true, so nothing");
  assert.equal(X.lookedUp(f, "unread", []).verdict, "questionable", "a page it couldn't open decides nothing");
  assert.equal(X.lookedUp(f, "refuted", [read("refutes")]).verdict, "refuted", "a false one is still red");

  const off = load({ lookupFirst: true, quoteTips: true });
  assert.equal(off.lookedUp(f, "backed", []).verdict, "questionable", "without the switch, as before");
});

test("a claim looked up and backed before 2.21.91 is read once more", () => {
  const X = load();
  assert.equal(X.CLASSIFY_GEN, 2);
  const saved = { verdict: "questionable", lookup: "backed", explanation: "Needs a source.", revision: "x", confidence: "high", cls: 1 };
  const now = X.classifyFinding(saved, FIGURE);
  assert.equal(now.verdict, "needs_citation");
  assert.equal(now.explanation, X.LOOKUP_COPY.backedUncited);
  assert.equal(now.cls, 2);
  assert.equal(X.classifyFinding(now, FIGURE), now, "once");
  const kept = X.classifyFinding({ verdict: "questionable", explanation: "Needs a source.", cls: 1 }, FIGURE);
  assert.equal(kept.verdict, "questionable", "not looked up yet: as it was");
});

test("blue, counted under Evidence; Wrong source cited and the citation notes stay amber", () => {
  const X = load();
  assert.equal(X.MARK_COLORS.needs_citation, "#2563eb");
  assert.equal(X.MARK_COLORS.needs_citation, X.MARK_COLORS.questionable);
  assert.equal(X.VERDICT_WASH.needs_citation, X.VERDICT_WASH.questionable);
  assert.equal(X.VERDICT_TEXT.needs_citation, X.VERDICT_TEXT.questionable);
  assert.equal(X.MARK_ICON.needs_citation, "check");
  assert.equal(X.verdictCat("needs_citation"), "check");
  assert.equal(X.MARK_COLORS.wrong_source, "#ffb800");
  assert.equal(X.MARK_COLORS.cite_tip, "#ffb800");
  assert.deepEqual({ ...X.tallyOf(["questionable", "needs_citation", "wrong_source"], [{ kind: "page" }]) }, { wrong: 0, check: 2, cite: 2, writing: 0 });
});

test("Sources you could cite is gone: its sentences are the list's own blue cards", () => {
  const X = load();
  X.setKey("doc");
  const seg = { hash: "h1", text: FIGURE };
  const cache = new Map([["h1", { verdict: "needs_citation", lookup: "backed" }]]);
  const sources = new Map([["h1", { list: [read("supports")] }]]);
  assert.deepEqual([...X.couldCiteItems([seg], cache, new Set(), sources)], []);
  const before = load({ lookupFirst: true, quoteTips: true });
  assert.equal(before.couldCiteItems([seg], new Map([["h1", { verdict: "questionable", lookup: "backed" }]]), new Set(), sources).length, 1, "without the switch, as before");
});

test("the header: Citations and its switch beside the name, what it does on hover, a line while it is off", () => {
  const X = load();
  assert.equal(X.citeHeadHtml(), "", "no document, no switch");
  X.setKey("doc");
  const on = X.citeHeadHtml();
  assert.match(on, /^<button class="head-cite" data-cite-switch="1" role="switch" aria-checked="true" aria-label="Ask for citations in this document" title="Ask for citations in this document\. On: Tracely underlines facts and figures that need a source, like \(NASA, 2023\), and helps you cite them\. Off: it only checks that your facts are right, for writing that needs no sources\."><span>Citations<\/span><span class="cswitch on"/);
  assert.equal(X.citeOffStripHtml(), "", "on: no line");
  const head = X.panelHeadHtml({}, "", false);
  assert.ok(head.indexOf('<span class="name">Tracely</span>') < head.indexOf('class="head-cite"'), "beside the name");
  assert.ok(head.indexOf('class="head-cite"') < head.indexOf('id="panelSettings"'));
  X.setCitationsOn(false);
  assert.match(X.citeHeadHtml(), /aria-checked="false"[^>]*><span>Citations<\/span><span class="cswitch"/);
  assert.equal(X.citeOffStripHtml(), '<div class="cite-off"><span>Citations are off in this document, so Tracely only checks that your facts are right.</span><button class="cite-off-on" data-cite-switch="1">Turn on</button></div>');
  assert.match(X.panelHeadHtml({}, "", false), /class="cite-off"/);
  X.setKey("site:example.org");
  assert.match(X.citeHeadHtml(), /aria-label="Ask for citations on this site"/, "a text box's is the site's");
  const none = load({ lookupFirst: true, quoteTips: true });
  none.setKey("doc");
  assert.equal(none.citeHeadHtml() + none.citePeekHtml() + none.citeOffStripHtml(), "", "FEATURES.citationsSwitch off: nothing drawn");
});

test("the launcher's shelf: the switch and what it does, in words; the whole shelf is the switch", () => {
  const X = load();
  X.setKey("doc");
  const h = X.citePeekHtml();
  assert.match(h, /^<div class="cite-peek" id="citePeek">/, "in, until the pointer rests on the launcher");
  assert.match(h, /<button class="cp-btn" data-cite-switch="1" role="switch" aria-checked="true" aria-label="Ask for citations in this document"/);
  assert.match(h, /<span class="cp-title">Ask for citations<\/span><span class="cp-sub">On: facts and figures need a source, like \(NASA, 2023\)<\/span>/);
  X.setCitationsOn(false);
  assert.match(X.citePeekHtml(), /aria-checked="false"[\s\S]*<span class="cp-sub">Off: Tracely only checks that your facts are right<\/span>/);
  // Sentence case, no capitals for emphasis (the owner's design rule).
  for (const s of [X.CITE_SWITCH_COPY.title, X.CITE_SWITCH_COPY.on, X.CITE_SWITCH_COPY.off]) assert.doesNotMatch(s.replace("NASA", ""), /\b[A-Z]{2,}\b/, s);
});

test("wired in both modes: each sets its document, draws the shelf with the panel closed, and every switch is heard", () => {
  assert.match(SRC, /const DOC_ID = [^\n]*\n\s*citeDocKey = DOC_ID;/, "Docs: the Doc's id");
  assert.match(SRC, /function fieldMode\(\) \{\n[^\n]*\n\s*citeDocKey = `site:\$\{location\.hostname\}`;/, "a text box: the site");
  assert.equal(SRC.match(/\$\{expanded \|\| typeof citePeekHtml !== "function" \? "" : citePeekHtml\(\)\}/g)?.length, 1, "Docs: only with the panel closed");
  assert.equal(SRC.match(/\$\{quiet \|\| expanded \|\| typeof citePeekHtml !== "function" \? "" : citePeekHtml\(\)\}/g)?.length, 1, "a text box: only with the panel closed, and never where Tracely is off");
  assert.match(SRC, /function wireChrome\(shadow, close, rerender\) \{[\s\S]*?querySelectorAll\("\[data-cite-switch\]"\)\) sw\.addEventListener\("click", \(e\) => \{ e\.stopPropagation\(\); setCitationsOn\(!citationsOn\(\)\); \}\);\n\s*wireCitePeek\(shadow\);/);
  assert.equal(SRC.match(/genreWantsList\(docGenre\) && \(typeof citationsOn !== "function" \|\| citationsOn\(\)\)/g)?.length, 2, "evidence recommendations go with citations, in both modes");
  assert.match(SRC, /render\(\);\n\s*scheduleMarks\(\); \/\/ the citations switch/, "a text box redraws its underlines");
  // A redraw keeps the shelf as it was: never its slide again.
  assert.match(SRC, /<div class="cite-peek\$\{citePeek \? " out" : ""\}" id="citePeek">/);
  assert.match(SRC, /\.cite-peek\.out \{ opacity: 1; visibility: visible; pointer-events: auto; transform: none;/);
  assert.match(SRC, /@media \(prefers-reduced-motion: reduce\) \{\n\s*\.cite-peek, \.cite-peek\.out, \.root\.left \.cite-peek \{ transform: none;/, "reduced motion: a fade only");
});
