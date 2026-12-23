/* The Type preview and Tracely's cursor (extension/content.js, the "Type
 * preview" block in Docs mode). Owner, 2026-10-08: "tracely can be a cursor
 * that moves around and can type in there … then you confirm the changes and
 * other people can only see it once you click yes". With FEATURES.typePreview
 * on, runDocEdit awaits a private preview — Tracely's cursor glides to the
 * change and clicks, the old words are struck, the new ones typed in the line
 * with the rest of the paragraph re-flowed — and sends nothing to Docs until
 * the writer accepts. "Let Tracely fix these" drives the same cursor through
 * the flags, and every edit still waits for the writer.
 *
 *   - previewDiff / previewPlan / previewLineRows: what is struck, what is
 *     typed, and the reference-list lines (pure);
 *   - previewFlow (the re-flowed paragraph), tpTimeline, walkPlan and
 *     walkSource (which flags, which button, the top BACKING source) — pure;
 *   - the gate: runDocEdit waits; Reject sends nothing and leaves no
 *     "Applying…"; Accept runs the steps as before; the switch off, or the
 *     harness without its opt-in, never shows one; undo and the in-order
 *     retry never ask again;
 *   - the preview in a small fake DOM over a simulated SVG annotation layer,
 *     Docs' own page canvas and a recording one: typing in the line (font at
 *     zoom, baseline, mask), the page opening for a longer fix, the strike,
 *     what is held after Accept, the scroll to a change off screen, the
 *     cursor, Enter / Esc / a click elsewhere, skip, reduced motion, focus,
 *     and that nothing is left behind;
 *   - plain spaces after an edit (tpKeepSpaces → the hook's alignLeft);
 *   - the walkthrough over a stand-in card: it clicks Tracely's own buttons
 *     and never answers a preview — only the writer does.
 */
import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { sliceBetween } from "./helpers/anchors.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SRC = readFileSync(path.join(HERE, "..", "..", "extension", "content.js"), "utf8");
const slice = (from, to) => sliceBetween(SRC, from, to);
const plain = (v) => JSON.parse(JSON.stringify(v)); // strip the vm realm's prototypes
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
const quiet = { debug() {}, log() {}, warn() {}, error() {} };
const ORIGIN = "https://docs.google.com";

// The top-level helpers the block reads: REF_HEADINGS, worksCitedBlock, backingSources,
// deleteEditFor, claimSentenceIndex, flaggedCitationOf, CITED_COPY, esc.
const HELPERS = () => `const CHECK_INTERVAL_MS = 10000; function hashText(s) { return s; }
  ${slice("  const ISSUE_VERDICTS =", "  /* Card titles")}
  ${slice("  // Bibliography block", "  function wireChrome(")}`;
const PURE = vm.runInContext(`
  ${HELPERS()}
  ${slice("    const TP_GLIDE_MS", "    function tpNotePress(")}
  ({ previewDiff, previewPlan, previewLineRows, previewFlow, tpTimeline, walkPlan, walkSource, deleteEditFor })`, vm.createContext({}));
const diff = (a, b) => plain(PURE.previewDiff(a, b));
const rebuilt = (d) => [d.keepBefore + d.removed + d.keepAfter, d.keepBefore + d.inserted + d.keepAfter];

/* ── previewDiff: whole words, kept at each end ─────────────────────────── */

test("previewDiff: a fix strikes whole words and types whole words", () => {
  const old = "Napoleon was famously short, standing well under five feet tall.";
  const neu = "Napoleon was of average height, standing well under five feet tall.";
  const d = diff(old, neu);
  assert.deepEqual(d, { keepBefore: "Napoleon was ", removed: "famously short", inserted: "of average height", keepAfter: ", standing well under five feet tall." });
  assert.deepEqual(rebuilt(d), [old, neu]);
  // Never half a word: the whole token goes, not its tail.
  const w = diff("which is why he later invented the lightbulb.", "which is why he later invented the light bulb.");
  assert.equal(w.removed, "lightbulb");
  assert.equal(w.inserted, "light bulb");
  const n = diff("Water boils at 100 degrees.", "Water boils at 212 degrees.");
  assert.deepEqual([n.keepBefore, n.removed, n.inserted, n.keepAfter], ["Water boils at ", "100", "212", " degrees."]);
});

test("previewDiff: a citation marker is a pure insertion — nothing struck", () => {
  const old = "Napoleon was famously short.";
  const neu = "Napoleon was famously short (Lee, 2021).";
  const d = diff(old, neu);
  assert.deepEqual(d, { keepBefore: "Napoleon was famously short", removed: "", inserted: " (Lee, 2021)", keepAfter: "." });
  assert.deepEqual(rebuilt(d), [old, neu]);
});

test("previewDiff: a deletion (a replace down to the neighbour it spans) is all strike, nothing typed", () => {
  const d = diff("Off-topic line. Next sentence.", "Next sentence.");
  assert.deepEqual(d, { keepBefore: "", removed: "Off-topic line. ", inserted: "", keepAfter: "Next sentence." });
  const e = diff("Prev entry.\nDuplicate entry.", "Prev entry.");
  assert.deepEqual(e, { keepBefore: "Prev entry.", removed: "\nDuplicate entry.", inserted: "", keepAfter: "" });
  for (const [a, b] of [["Off-topic line. Next sentence.", "Next sentence."], ["Prev entry.\nDuplicate entry.", "Prev entry."]]) {
    assert.deepEqual(rebuilt(diff(a, b)), [a, b]);
  }
});

test("previewDiff: every Delete a card makes (deleteEditFor) previews as a pure strike of exactly the doomed text", () => {
  const cases = [
    ["sentence with a neighbour after it", "Trade grew under the Mongols. Pizza is delicious. Silk moved west.", "Pizza is delicious.", false, "Pizza is delicious. "],
    ["last sentence of its line", "Trade grew under the Mongols. Pizza is delicious.\n\nSilk moved west.", "Pizza is delicious.", false, " Pizza is delicious."],
    ["a line of its own", "Trade grew under the Mongols.\n\nPizza is delicious.\n\nSilk moved west.", "Pizza is delicious.", false, "\n\nPizza is delicious."],
    ["the later of two copies", "Works Cited\nLee, Jordan. A Life. Penguin, 2021.\nLee, Jordan. A Life. Penguin, 2021.\nSmith, Ann. Wars. Knopf, 2020.", "Lee, Jordan. A Life. Penguin, 2021.", true, null],
  ];
  for (const [name, body, quote, last, removed] of cases) {
    const plan = plain(PURE.deleteEditFor(body, quote, last));
    assert.ok(plan, `${name}: deleteEditFor plans it`);
    const d = diff(plan.find, plan.replacement);
    assert.equal(d.inserted, "", `${name}: nothing typed`);
    assert.equal(d.removed.trim(), quote, `${name}: exactly the doomed text struck`);
    if (removed != null) assert.equal(d.removed, removed, name);
    assert.deepEqual(rebuilt(d), [plan.find, plan.replacement], name);
  }
});

test("previewDiff: identical text changes nothing", () => {
  const s = "The human body has 206 bones.";
  assert.deepEqual(diff(s, s), { keepBefore: s, removed: "", inserted: "", keepAfter: "" });
  assert.deepEqual(diff("", ""), { keepBefore: "", removed: "", inserted: "", keepAfter: "" });
});

test("previewPlan: insertAfter is find + text; reference lines and unknown steps are kept apart", () => {
  const p = plain(PURE.previewPlan({ steps: [
    { action: "insertAfter", find: "Napoleon was short. ", text: " (Lee, 2021)", hint: { occurrences: 1 } },
    { action: "appendLine", line: "Works Cited" },
    { action: "insertLineBefore", line: "Lee, J. A Life. 2021.", before: "Smith, A. Wars. 2020." },
    { action: "somethingNew", find: "x" },
  ] }));
  assert.deepEqual(p.edits, [{ find: "Napoleon was short. ", next: "Napoleon was short. (Lee, 2021)", hint: { occurrences: 1 } }]);
  assert.deepEqual(p.lines, [{ line: "Works Cited", before: null }, { line: "Lee, J. A Life. 2021.", before: "Smith, A. Wars. 2020." }]);
  assert.equal(p.other, 1, "a step it cannot draw is still counted, never hidden");
  assert.deepEqual(plain(PURE.previewPlan(null)), { edits: [], lines: [], other: 0 });
  // 2.21.88: an entry put after a line of the list is a line the list gains, never an edit of that line.
  const entry = plain(PURE.previewPlan({ steps: [{ action: "insertAfter", find: "Adams, J. Peace. 2020.", text: "\nReferences\nLee, J. A Life. 2021.", lines: ["References", "Lee, J. A Life. 2021."] }] }));
  assert.deepEqual(entry, { edits: [], lines: [{ line: "References", before: null }, { line: "Lee, J. A Life. 2021.", before: null }], other: 0 });
});

test("previewLineRows: the reference-list half reads as 'Also adds to Works Cited'", () => {
  assert.deepEqual(plain(PURE.previewLineRows([{ line: "Works Cited" }, { line: "Lee, J. A Life. 2021." }], "Body.")),
    [{ label: "Also starts Works Cited with", text: "Lee, J. A Life. 2021." }]);
  assert.deepEqual(plain(PURE.previewLineRows([{ line: "Lee, J. A Life. 2021.", before: "Smith, A. Wars. 2020." }], "Body.\n\nworks cited\nSmith, A. Wars. 2020.\n")),
    [{ label: "Also adds to Works Cited", text: "Lee, J. A Life. 2021." }]);
  assert.deepEqual(plain(PURE.previewLineRows([{ line: "Lee, J. A Life. 2021." }], "Body with no list.")),
    [{ label: "Also adds at the end", text: "Lee, J. A Life. 2021." }]);
});

/* ── previewFlow: the paragraph after the change, re-flowed ─────────────── */

const W10 = (s) => s.length * 10; // every character 10px wide
const flowOf = (runs, box) => plain(PURE.previewFlow(runs, W10, box));
const BOX = { startX: 150, left: 100, right: 300, top: 50, pitch: 20 };

test("previewFlow: the first line starts at the change, later lines at the paragraph's left, wrapped at its right edge", () => {
  const lines = flowOf([{ text: "of average height", ins: true }, { text: ", standing well under five feet tall.", ins: false }], BOX);
  assert.deepEqual(lines.map((l) => [l.x, l.top, l.text]), [
    [150, 50, "of average "],          // 15 characters fit after x=150; "height," does not
    [100, 70, "height, standing "],    // a word and the comma after it wrap together
    [100, 90, "well under five feet "], // 20 characters: exactly the line
    [100, 110, "tall."],
  ]);
  // The inserted and the kept words are told apart, at their own x.
  assert.deepEqual(lines[1].spans, [{ x: 100, text: "height", ins: true }, { x: 160, text: ", standing ", ins: false }]);
  assert.equal(lines[0].end, 150 + 10 * 10, "the line's ink ends before its hanging space");
});

test("previewFlow: a space hangs at the line's end; a start past the edge wraps at once; a word wider than a line breaks by characters", () => {
  const hang = flowOf([{ text: " (Lee, 2021).", ins: true }], { ...BOX, startX: 280 });
  assert.deepEqual(hang.map((l) => [l.x, l.text]), [[280, " "], [100, "(Lee, 2021)."]]);
  const long = flowOf([{ text: "x".repeat(45), ins: true }], { ...BOX, startX: 100 });
  assert.deepEqual(long.map((l) => l.text.length), [20, 20, 5]);
  assert.deepEqual(flowOf([{ text: "", ins: true }], BOX).map((l) => [l.x, l.text]), [[150, ""]], "nothing typed yet: one empty line at the change");
});

test("previewFlow: overflow — the re-flow may need more lines than the paragraph had", () => {
  const short = flowOf([{ text: "", ins: true }, { text: " and so on.", ins: false }], BOX);
  const long = flowOf([{ text: " but in a much longer way that needs many more words", ins: true }, { text: " and so on.", ins: false }], BOX);
  assert.equal(short.length, 1);
  assert.ok(long.length >= 4, `${long.length} lines`);
  long.forEach((l, i) => assert.equal(l.top, 50 + 20 * i, "one pitch apart"));
});

test("tpTimeline: glide, click, strike while it lands, then the typing — capped at 1.2 s however long", () => {
  const t = plain(PURE.tpTimeline({ inDoc: true, glide: true, strike: true, chars: 17 }));
  assert.deepEqual(t, { glideMs: 500, clickAt: 500, clickMs: 300, strikeAt: 600, strikeMs: 200, showAt: 800, typeAt: 860, perChar: 30, readyAt: 860 + 17 * 30 });
  const long = plain(PURE.tpTimeline({ inDoc: true, glide: false, strike: false, chars: 400 }));
  assert.equal(long.readyAt - long.typeAt, 1200);
  const pinned = plain(PURE.tpTimeline({ inDoc: false, glide: true, strike: true, chars: 10 }));
  assert.deepEqual([pinned.glideMs, pinned.clickMs, pinned.showAt, pinned.typeAt], [0, 0, 0, 120], "off screen: no cursor moves");
});

/* ── walkPlan / walkSource: what the walkthrough goes to and clicks ─────── */

test("walkPlan: in reading order — Apply revision, Find a source + cite, name the source, Delete; the rest left for the writer", () => {
  const flags = [
    { key: "s3", start: 300, verdict: "false", revision: true, citedHere: false },
    { key: "s1", start: 10, verdict: "needs_citation", revision: false, citedHere: false },
    { key: "s2", start: 200, verdict: "questionable", revision: false, citedHere: false }, // nothing it can make on its own
    { key: "s4", start: 400, verdict: "needs_citation", revision: false, citedHere: true }, // its citation is the problem: the writer's call
  ];
  const notes = [
    { key: "tip:vague", start: 150, kind: "vague", deletes: false, claim: true },
    { key: "tip:dup", start: 900, kind: "refdup", deletes: true, claim: false },
    { key: "tip:excuse", start: 50, kind: "excuse", deletes: false, claim: true },
    { key: "tip:vague2", start: 60, kind: "vague", deletes: false, claim: false }, // no sentence to search for
  ];
  const plan = plain(PURE.walkPlan(flags, notes));
  assert.deepEqual(plan.items.map((i) => [i.key, i.act]), [["s1", "cite"], ["tip:vague", "name"], ["s3", "fix"], ["tip:dup", "delete"]]);
  assert.equal(plan.left, 4);
  assert.deepEqual(plain(PURE.walkPlan([], [])), { items: [], left: 0 });
  // One change a sentence: a wrong one is fixed or left, never cited or named too (audit, 2026-12-21).
  const one = plain(PURE.walkPlan([{ key: "w", start: 5, verdict: "false", revision: true }, { key: "r", start: 9, verdict: "refuted", revision: false }],
    [{ key: "tip:a", start: 5, kind: "uncited", claim: true, of: "w" }, { key: "tip:b", start: 9, kind: "vague", claim: true, of: "r" }, { key: "tip:c", start: 20, kind: "vague", claim: true, of: "z" }]));
  assert.deepEqual(one.items.map((i) => [i.key, i.act]), [["w", "fix"], ["tip:c", "name"]]);
});

test("walkSource: the TOP source that backs the sentence — never one that only shares its topic, never one the server could not read", () => {
  const ctx = { url: "a", stance: "context" };
  const unread = { url: "b", stance: "supports", verified: false };
  const backs = { url: "c", stance: "supports" };
  const next = { url: "d", stance: "supports" };
  assert.equal(PURE.walkSource([ctx, unread, backs, next], "needs_citation").url, "c");
  assert.equal(PURE.walkSource([ctx, { url: "e", stance: "refutes" }], "needs_citation"), null, "refuting only backs a sentence flagged wrong");
  assert.equal(PURE.walkSource([{ url: "e", stance: "refutes" }], "false"), null, "never cited for the sentence it contradicts (audit, 2026-12-21)");
  assert.equal(PURE.walkSource([ctx, { url: "m" }], "needs_citation"), null, "no stance at all is not a source that says so");
  assert.equal(PURE.walkSource(null, "needs_citation"), null);
});

/* ── the gate in runDocEdit ─────────────────────────────────────────────── */

/* The editing section with its real runDocEdit, plus the block's installer
 * (`if (FEATURES.typePreview) { … }`), over a scripted hook. The preview
 * itself is a stub here — `answer(true|false)` is the writer's click. */
function loadGate({ features = { typePreview: true }, harness = null, respond = () => undefined } = {}) {
  const listeners = [];
  const sent = [];
  const win = {
    addEventListener: (t, fn) => { if (t === "message") listeners.push(fn); },
    removeEventListener: (t, fn) => { const i = listeners.indexOf(fn); if (i >= 0) listeners.splice(i, 1); },
    postMessage(data) {
      const d = plain(data);
      sent.push(d);
      const r = respond(d);
      if (r === undefined) return;
      setTimeout(() => {
        for (const fn of [...listeners]) fn({ source: win, origin: ORIGIN, data: { source: "tracely-hook", type: "tracely-docs-edit-result", id: d.id, op: d.op, ...r } });
      }, 1);
    },
  };
  const ctx = vm.createContext({
    window: win, location: { origin: ORIGIN }, document: { hidden: false }, innerWidth: 1280, innerHeight: 900, console: quiet,
    setTimeout: (fn, ms) => setTimeout(fn, Math.min(ms, 40)), clearTimeout,
    navigator: { clipboard: { writeText: async () => {} } },
  });
  const code = `
    const harness = ${harness === null ? "null" : JSON.stringify(harness)};
    const FEATURES = ${JSON.stringify(features)};
    let prefs = { previewEdits: true, reviewTyping: true, autoEvidence: true }; // Settings → Checking, at its defaults (content.js PREF_DEFAULTS)
    const IS_DOCS = true, DOC_ID = "doc123", CHECK_INTERVAL_MS = 10000;
    let orphaned = false, bridgeReady = false, docBusy = false;
    let inDoc = { api: true, editable: true, editor: true, ok: true };
    let lastPingAt = 0;
    const docEditState = new Map();
    let lastDocEdit = null;
    const editedHashes = new Map(), popEditSyncs = new Set();
    let docText = "", segments = [], docsBars = [];
    const cache = new Map(), sourcesMap = new Map(), citedMap = new Map();
    const settings = { citationStyle: "mla" };
    let statusKind = "idle", statusMsg = "", lastCheckEnd = 0, lastTextChangeAt = 0;
    const render = () => {}, requestDocsMarks = () => {};
    const api = async () => ({});
    const shown = [];
    let answer = null;
    function showTypePreview(key, job) { shown.push({ key, steps: job.steps.map((s) => s.action) }); return new Promise((r) => { answer = r; }); }
    function tpNotePress() {}
    function noteDocScroll() {} // the installer listens for scrolls (the "while the page scrolls" block)
    const brokenStep = () => null, BROKEN_EDIT_NOTE = ""; // the broken-citation guard (ext-cited-checks.test.js)
    ${slice("  function typedText(text", "  /* ── sentence boundaries")}
    ${slice("    /* ── editing the document ──", "    // (the bridge \"highlight in doc\" feature was removed")}
    ${slice("    if (FEATURES.typePreview) {", "    // ── widget UI ──")}
    ({
      runDocEdit, undoLastDocEdit, shown, answer: (v) => answer(v), installed: () => previewDocEdit !== null,
      state: () => ({ docBusy, statusMsg, edit: Object.fromEntries(docEditState), undo: Boolean(lastDocEdit) }),
    })`;
  const w = vm.runInContext(code, ctx, { filename: "content-type-preview-gate.js" });
  const ops = () => sent.filter((d) => d.type === "tracely-docs-edit").map((d) => d.op);
  return { w, sent, ops };
}
const FIX = { steps: [{ action: "replace", find: "Napoleon was famously short.", replacement: "Napoleon was of average height." }], copy: "Napoleon was of average height.", doneMsg: "fixed in doc" };
const okHook = (m) => (m.op === "replace" || m.op === "appendLine" ? { ok: true, undoToken: `u-${m.id}` } : m.op === "undo" ? { ok: true } : undefined);

test("switch on: runDocEdit waits for the preview, and Reject sends nothing to Docs", async () => {
  const g = loadGate({ respond: okHook });
  assert.equal(g.w.installed(), true);
  const run = g.w.runDocEdit("fix:a", FIX);
  await tick(20);
  assert.deepEqual(plain(g.w.shown), [{ key: "fix:a", steps: ["replace"] }]);
  assert.deepEqual(g.ops(), [], "nothing reaches the hook while the preview is up");
  assert.equal(g.w.state().docBusy, true, "the preview holds the one-edit slot");
  assert.equal(g.w.state().edit["fix:a"], undefined, "no Applying… behind the preview");
  g.w.answer(false);
  assert.equal(await run, false);
  await tick(60);
  assert.deepEqual(g.ops(), [], "Reject: no edit, no undo, nothing at all");
  assert.deepEqual(plain(g.w.state()), { docBusy: false, statusMsg: "", edit: {}, undo: false });
});

test("switch on: Accept runs the steps exactly as before", async () => {
  const g = loadGate({ respond: okHook });
  const run = g.w.runDocEdit("fix:a", FIX);
  await tick(20);
  g.w.answer(true);
  assert.equal(await run, true);
  assert.deepEqual(g.ops(), ["replace"]);
  const req = g.sent.find((d) => d.op === "replace");
  assert.equal(req.find, FIX.steps[0].find);
  assert.equal(req.replacement, FIX.steps[0].replacement);
  const s = g.w.state();
  assert.equal(s.edit["fix:a"].state, "applied");
  assert.equal(s.undo, true);
  assert.equal(s.docBusy, false);
});

test("switch off: no preview at all — the edit is sent straight away, as today", async () => {
  const g = loadGate({ features: { typePreview: false }, respond: okHook });
  assert.equal(g.w.installed(), false);
  assert.equal(await g.w.runDocEdit("fix:a", FIX), true);
  assert.deepEqual(plain(g.w.shown), []);
  assert.deepEqual(g.ops(), ["replace"]);
});

test("the harness never waits on a click unless it opts in", async () => {
  const quietHarness = loadGate({ harness: {}, respond: okHook });
  await quietHarness.w.runDocEdit("fix:a", FIX); // the harness has no editor: it fails as it always has
  assert.deepEqual(plain(quietHarness.w.shown), [], "no preview on a harness that did not ask for one");
  assert.equal(quietHarness.w.state().edit["fix:a"].state, "failed");

  const optedIn = loadGate({ harness: { typePreview: true }, respond: okHook });
  const run = optedIn.w.runDocEdit("fix:a", FIX);
  await tick(10);
  assert.equal(optedIn.w.shown.length, 1, "window.__tracelyHarness.typePreview === true shows it");
  optedIn.w.answer(false);
  assert.equal(await run, false);
});

test("undo never shows a preview, and neither does the in-order retry of an accepted citation", async () => {
  const g = loadGate({ respond: (m) => (m.op === "insertLineBefore" ? { ok: false, reason: "not-applied" } : okHook(m)) });
  const run = g.w.runDocEdit("cite:a", {
    steps: [{ action: "replace", find: "Napoleon was short.", replacement: "Napoleon was short (Lee)." }, { action: "insertLineBefore", line: "Lee, J. A Life. 2021.", before: "Smith, A. Wars. 2020." }],
    retry: [{ action: "replace", find: "Napoleon was short.", replacement: "Napoleon was short (Lee)." }, { action: "appendLine", line: "Lee, J. A Life. 2021." }],
    copy: "Lee, J. A Life. 2021.", doneMsg: "cited (Lee) in doc",
  });
  await tick(10);
  g.w.answer(true);
  assert.equal(await run, true);
  assert.deepEqual(g.ops(), ["replace", "insertLineBefore", "undo", "replace", "appendLine"], "rolled back, then appended — on the one Accept");
  assert.equal(g.w.shown.length, 1, "the retry is the same accepted edit: not asked again");
  assert.equal(await g.w.undoLastDocEdit(), true);
  assert.equal(g.w.shown.length, 1, "Undo takes an edit back without a preview");
  assert.equal(g.ops().at(-1), "undo");
});

test("the gate sits before the steps loop, and the preview is installed only by the switch", () => {
  const run = slice("    async function runDocEdit(key, job) {", "    async function undoLastDocEdit() {");
  const gate = run.indexOf("if (previewDocEdit && prefs.previewEdits !== false && !job.previewed && !editGate.approved.has(key)) {"); // Settings → Checking can turn it off
  assert.ok(gate > 0 && gate < run.indexOf("setEditState(key, { state: \"applying\" });"), "asked before Applying…");
  // "Let Tracely fix these" (ext-fix-all.test.js): while preparing, an edit is only recorded — before docBusy, before any step.
  const collect = run.indexOf("if (editGate.collect && key.startsWith(editGate.collect.prefix)) {");
  assert.ok(collect > 0 && collect < run.indexOf("docBusy = true;") && collect < gate, "recorded before anything is held or sent");
  assert.ok(gate < run.indexOf("for (const step of job.steps)"), "asked before any step is sent");
  assert.match(run, /return runDocEdit\(key, \{ \.\.\.job, steps: job\.retry, retry: null, previewed: true \}\);/);
  const undo = slice("    async function undoLastDocEdit() {", "    // A repeated sentence from the panel");
  assert.ok(!/previewDocEdit|showTypePreview/.test(undo), "undo never previews");
  assert.match(SRC, /\n {4}typePreview: true, {4}\/\/ Docs: every in-doc edit is typed as a private preview first/, "FEATURES carries the switch");
});

test("svgRangeRects groups the visible lines exactly as svgLocate does", () => {
  const locate = slice("    function svgLocate(issues) {", "    function svgRangeRects(");
  const range = slice("    function svgRangeRects(", "    /* Bars are carried by the COMPOSITOR");
  for (const line of ["if (r.width === 0) continue;", "const key = Math.round(r.top / 4) * 4;", "font: node.getAttribute(\"data-font-css\") || \"\""]) {
    assert.ok(locate.includes(line) && range.includes(line), `both group runs the same way: ${line}`);
  }
});

test("Let Tracely fix these never answers a preview, never clicks anything, and approves only what the writer accepted", () => {
  const walk = slice("    /* ── \"Let Tracely fix these\"", "    if (FEATURES.typePreview) {");
  for (const banned of ["data-tracely-type-accept", "data-tracely-type-reject", "finish(", "tpOpen", "resolve(true", ".click()", "showTypePreview", "showDocsPopover"]) {
    assert.ok(!walk.includes(banned), `the batch touches ${banned}`);
  }
  assert.equal((walk.match(/editGate\.approved\.add\(/g) || []).length, 1, "one approval");
  assert.match(walk, /async function acceptFix\(i\) \{[\s\S]*?editGate\.approved\.add\(it\.editKey\);/, "…in acceptFix, the writer's Accept");
  // The switch off: nothing on offer.
  assert.match(SRC, /const walkOffered = \(\) => Boolean\(FEATURES\.typePreview && previewDocEdit && canEditDoc\(\)/);
  assert.match(SRC, /function hoverHit\(\) \{\n\s+hoverRafBusy = false;\n/);
});

/* ── the preview itself, in a fake DOM ──────────────────────────────────── */

class FakeEl {
  constructor(doc, tag) {
    this.ownerDocument = doc;
    this.tagName = String(tag).toUpperCase();
    this.style = { setProperty(k, v) { this[k] = v; } };
    this.attrs = new Map();
    this.children = [];
    this.parentNode = null;
    this.own = "";
    this.listeners = {};
    this.id = "";
    this.rect = null;
  }
  get isConnected() { for (let n = this; n; n = n.parentNode) if (n === this.ownerDocument.documentElement) return true; return false; }
  appendChild(c) { c.remove(); c.parentNode = this; this.children.push(c); return c; }
  append(...cs) { for (const c of cs) this.appendChild(c); }
  insertBefore(c, ref) { c.remove(); c.parentNode = this; const i = this.children.indexOf(ref); this.children.splice(i < 0 ? this.children.length : i, 0, c); return c; }
  remove() { const p = this.parentNode; if (!p) return; p.children.splice(p.children.indexOf(this), 1); this.parentNode = null; }
  contains(n) { for (; n; n = n.parentNode) if (n === this) return true; return false; }
  get firstChild() { return this.children[0] ?? null; }
  set textContent(v) { for (const c of this.children) c.parentNode = null; this.children = []; this.own = String(v); }
  get textContent() { return this.own + this.children.map((c) => c.textContent).join(""); }
  setAttribute(k, v) { this.attrs.set(k, String(v)); }
  getAttribute(k) { return this.attrs.has(k) ? this.attrs.get(k) : null; }
  removeAttribute(k) { this.attrs.delete(k); }
  hasAttribute(k) { return this.attrs.has(k); }
  addEventListener(t, fn) { (this.listeners[t] ??= []).push(fn); }
  removeEventListener(t, fn) { const l = this.listeners[t] ?? []; const i = l.indexOf(fn); if (i >= 0) l.splice(i, 1); }
  click() { if (!this.disabled) for (const fn of [...(this.listeners.click ?? [])]) fn({ type: "click", target: this }); }
  focus() { this.ownerDocument.activeElement = this; }
  blur() { if (this.ownerDocument.activeElement === this) this.ownerDocument.activeElement = this.ownerDocument.body; }
  getBoundingClientRect() { const r = this.rect ?? { left: 0, top: 0, width: 0, height: 0 }; return { ...r, right: r.left + r.width, bottom: r.top + r.height }; }
  get offsetWidth() { return 260; }
  get offsetHeight() { return 120; }
  // The preview's fixed layer is the viewport less a 15px page scrollbar (innerWidth is 1280).
  get clientWidth() { return this.hasAttribute("data-tracely-type-preview") ? 1265 : 0; }
  get clientHeight() { return this.hasAttribute("data-tracely-type-preview") ? 800 : 0; }
  closest() { return null; }
  querySelectorAll(sel) {
    const out = [];
    const walk = (n) => { for (const c of n.children) { if (c.tagName === sel.toUpperCase()) out.push(c); walk(c); } };
    walk(this);
    return out;
  }
  // A canvas: its 2d context records what is drawn; a character is half the font's px size wide.
  getContext() { return (this.ctx2d ??= recordingContext(this.drawn = [])); }
}
function recordingContext(log) {
  const stack = [];
  const KEYS = ["font", "fillStyle", "shadowBlur", "shadowColor", "shadowOffsetY", "wordSpacing"];
  return {
    font: "16px Georgia", fillStyle: "#000", textBaseline: "alphabetic", shadowBlur: 0, shadowColor: "transparent", shadowOffsetY: 0, wordSpacing: "0px",
    measureText(s) {
      const size = parseFloat(String(this.font).match(/(\d+(?:\.\d+)?)px/)?.[1] ?? "16");
      return { width: s.length * size * 0.5, fontBoundingBoxAscent: size * 0.8, fontBoundingBoxDescent: size * 0.2 };
    },
    setTransform() {}, beginPath() {}, rect() {}, clip() {},
    save() { stack.push(Object.fromEntries(KEYS.map((k) => [k, this[k]]))); },
    restore() { Object.assign(this, stack.pop() ?? {}); },
    clearRect() { log.length = 0; },
    // drawImage(img, sx, sy, sw, sh, x, y, w, h): the page copied from Docs' canvas.
    drawImage(node, sx, sy, sw, sh, x, y, w, h) { log.push({ op: "image", node, sx, sy, sw, sh, x, y, w, h }); },
    fillRect(x, y, w, h) { log.push({ op: "rect", fill: this.fillStyle, x, y, w, h, shadow: this.shadowBlur }); },
    // maxWidth would draw letters narrower than they measure: never since the motion PR.
    fillText(text, x, y, maxWidth) { log.push({ op: "text", fill: this.fillStyle, font: this.font, text, x, y, ...(parseFloat(this.wordSpacing) ? { wordSpacing: this.wordSpacing } : {}), ...(maxWidth === undefined ? {} : { maxWidth }) }); },
  };
}
const CHAR_W = 8; // "16px Georgia": 8px a character at 100% zoom

/* The whole block, over the helpers it really uses (geometry, barTextRect,
 * the popover's element recipes, the reference-list reader) and stand-ins for
 * what the walkthrough reads (flags, bars, the card). `lines`: the simulated
 * annotation layer, one rect per visual line. `page`: the page they are on and
 * the canvas Docs paints it on (null: neither). `bars`: Tracely's underlines. Timers and frames run only on
 * pump(ms), which advances the clock and runs whatever is due. */
function loadPreview({ reduced = true, lines = [], harness = null, docText = "", zoom = 1, features = { typePreview: true }, env = {}, width = 1280, page = { left: 4, top: 20, width: 528, height: 700 }, bars = [] } = {}) {
  let clock = 1000;
  const queue = new Map();
  let seq = 0;
  const doc = {
    activeElement: null, hidden: false,
    createElement: (t) => new FakeEl(doc, t),
    createElementNS: (ns, t) => new FakeEl(doc, t),
    querySelector: () => null,
    querySelectorAll: (sel) => (sel.includes("rect[aria-label]") ? svg.filter((n) => n.isConnected)
      : sel.includes("data-tracely-bar") ? bars.map((b) => { const n = new FakeEl(doc, "rect"); n.setAttribute("fill", b.fill); n.rect = b; return n; })
        : sel.includes("canvas") && page ? [canvas] : []),
    addEventListener() {}, removeEventListener() {},
  };
  doc.documentElement = new FakeEl(doc, "html");
  doc.body = doc.documentElement.appendChild(new FakeEl(doc, "body"));
  doc.activeElement = doc.body;
  const svg = [];
  const pageRect = page ? { ...page } : null; // live: a scroll moves it
  const pageEl = { getBoundingClientRect: () => ({ ...pageRect, right: pageRect.left + pageRect.width, bottom: pageRect.top + pageRect.height }) };
  const canvas = { width: page?.width ?? 0, height: page?.height ?? 0, closest: () => null, getBoundingClientRect: pageEl.getBoundingClientRect };
  // `width`: a run Docs drew wider than its words, as it does each line of a justified paragraph but the last.
  const addLine = (text, left, top, font = "16px Georgia", width = text.length * CHAR_W) => {
    const n = doc.body.appendChild(new FakeEl(doc, "rect"));
    n.setAttribute("aria-label", text);
    n.setAttribute("data-font-css", font);
    n.rect = { left, top, width: width * zoom, height: 18 * zoom };
    n.closest = (sel) => (page && sel === ".kix-page-paginated" ? pageEl : null);
    svg.push(n);
    return n;
  };
  for (const l of lines) addLine(l.text, l.left ?? 100, l.top, undefined, l.width);
  const winListeners = [];
  const win = {
    addEventListener: (type, fn) => winListeners.push({ type, fn }),
    removeEventListener: (type, fn) => { const i = winListeners.findIndex((l) => l.type === type && l.fn === fn); if (i >= 0) winListeners.splice(i, 1); },
  };
  const fire = (type, init = {}) => {
    const ev = { type, stopped: false, prevented: false, preventDefault() { this.prevented = true; }, stopImmediatePropagation() { this.stopped = true; }, ...init };
    for (const l of winListeners.filter((x) => x.type === type)) { l.fn(ev); if (ev.stopped) break; }
    return ev;
  };
  const sent = []; // what reached the hook
  const RealDate = Date;
  const ctx = vm.createContext({
    Date: class extends RealDate { static now() { return clock; } }, sent,
    window: win, document: doc, location: { pathname: "/document/d/abc/edit" }, innerWidth: width, innerHeight: 800, devicePixelRatio: 1,
    performance: { now: () => clock }, console: quiet, env,
    requestAnimationFrame: (fn) => { queue.set(++seq, { fn, due: 0 }); return seq; }, cancelAnimationFrame: (id) => { queue.delete(id); },
    setTimeout: (fn, ms = 0) => { queue.set(++seq, { fn, due: clock + ms }); return seq; }, clearTimeout: (id) => { queue.delete(id); },
    matchMedia: () => ({ matches: reduced }),
  });
  const code = `
    const harness = ${harness === null ? "null" : JSON.stringify(harness)};
    const FEATURES = ${JSON.stringify(features)};
    const APP = { font: "Test Sans" };
    let orphaned = false, popEl = null, previewDocEdit = null, docsScroller = null; // no editor box: the document's is the window
    let docText = ${JSON.stringify(docText)};
    let popEnd = null, lastTextChangeAt = 0;
    const POP_CARET = 24, SHOW_WAIT_MS = 120, SHOW_TRIES = 6, SHOW_NUDGES = [0, 0.7, -0.7];
    const openPanelRect = () => env.panel ?? null;
    const smoothScrollBy = async (box, dy) => { box.scrollTop += dy; };
    const docsEdit = async (op, args) => { sent.push({ op, ...args }); return { ok: true }; };
    const reducedMotion = () => { try { return matchMedia("(prefers-reduced-motion: reduce)").matches; } catch { return false; } };
    // What the walkthrough reads, stood in for (env, from the test).
    let docBusy = false, popCard = null, popHash = null, popPinned = false, docsBars = [], segments = [];
    const docEditState = new Map(), sourcesMap = new Map(), cache = new Map(), popSteps = new Map(), tipMarkById = new Map();
    const stepOf = (h) => popSteps.get(h) ?? { step: "problem", selected: null };
    const setStep = (h, p) => { popSteps.set(h, { ...stepOf(h), ...p }); env.paint?.(h); };
    const canEditDoc = () => Boolean(env.canEdit);
    const currentIssues = () => env.issues?.() ?? [];
    const canDeleteTip = () => false, anyTipById = () => null, tipById = () => null, deleteLabel = () => "Delete this";
    let renders = 0;
    const render = () => { renders++; };
    function showDocsPopover(hash) { popHash = hash; popEl = popCard = env.card(hash); document.documentElement.appendChild(popEl); }
    function hideDocsPopover() { if (popEl) popEl.remove(); popEl = popCard = popHash = null; popPinned = false; }
    async function fakeRunDocEdit(key, job) { // runDocEdit's gate, as far as the walkthrough can see it
      if (docBusy) return false;
      docBusy = true;
      const ok = await previewDocEdit(key, job);
      if (ok) docEditState.set(key, { state: "applied" });
      docBusy = false;
      return ok;
    }
    ${HELPERS()}
    ${slice("    const nrm = (s) =>", "    /* Bars are carried by the COMPOSITOR")}
    ${slice("    function barTextRect(b) {", "    // A sentence we just rewrote")}
    ${slice("    const DM = { // index.css .docmark-*", "    /* A hint-styled control")}
    ${slice("    const TP_GLIDE_MS", "    // ── widget UI ──")}
    ({
      showTypePreview, previewDocEdit: (k, j) => previewDocEdit(k, j),
      setPop: (p) => { popEl = p; }, setOrphaned: (v) => { orphaned = v; },
      press: (r) => { tpPress = { rect: r, at: Date.now() }; },
      hold: () => tpHold, popEnd: () => popEnd, applied: (job, undo) => tpNoteApplied(job, undo), text: () => tpText(),
      spacesBefore: (job) => tpSpacesBefore(job), keepSpaces: (was) => { tpKeepSpaces(was); }, typing: () => { lastTextChangeAt = Date.now(); },
      walk: () => tracelyWalk(), walkEnd: () => walkEnd(), strip: () => walkStripHtml(), offered: () => walkOffered(),
      walking: () => Boolean(tcWalk), walkDone: () => tcWalkDone, run: (k, j) => fakeRunDocEdit(k, j),
      setBars: (b) => { docsBars = b; }, sources: sourcesMap, edits: docEditState, steps: popSteps, busy: () => docBusy,
      setCard: (c) => { popEl = popCard = c; },
      setScroller: (s) => { docsScroller = s; }, // the editor's box (docClip)
      POP_COPY,
    })`;
  const w = vm.runInContext(code, ctx, { filename: "content-type-preview.js" });
  // Advance the clock; run the frames, and every timer now due (those can schedule more).
  const pump = (ms = 16) => {
    clock += ms;
    for (let round = 0; round < 20; round++) {
      const due = [...queue.entries()].filter(([, q]) => q.due <= clock);
      if (!due.length) break;
      for (const [id, q] of due) {
        if (!queue.has(id)) continue; // cancelled by the one that ran first
        queue.delete(id);
        q.fn();
      }
      if (due.every(([, q]) => q.due === 0)) break; // frames run once a pump
    }
  };
  // Pump and let the walkthrough's awaits run between pumps.
  const settle = async (n = 1, ms = 16) => { for (let i = 0; i < n; i++) { pump(ms); await new Promise((r) => setImmediate(r)); } };
  const all = function* (n) { for (const c of n.children) { yield c; yield* all(c); } };
  const find = (pred) => { for (const n of all(doc.documentElement)) if (pred(n)) return n; return null; };
  const findAll = (pred) => [...all(doc.documentElement)].filter(pred);
  const layer = () => find((n) => n.hasAttribute("data-tracely-type-preview"));
  const bubble = () => find((n) => n.getAttribute("role") === "dialog");
  const byAttr = (a) => find((n) => n.hasAttribute(a));
  const px = (v) => Math.round(parseFloat(v) * 1000) / 1000; // fractions of a run: float noise only
  const outside = doc.body.appendChild(new FakeEl(doc, "div"));
  const clickOutside = () => fire("pointerdown", { target: outside, composedPath: () => [outside, doc.body, doc.documentElement] });
  const pressBubble = () => { const b = bubble(); return fire("pointerdown", { target: b.children[0], composedPath: () => [b.children[0], b, layer(), doc.documentElement] }); };
  const drawn = () => byAttr("data-tracely-type-flow")?.drawn ?? [];
  // Does the parked cursor cover a word (a run of Docs text, or a line the re-flow drew)? Its pill counts only while shown.
  const covers = () => {
    const c = byAttr("data-tracely-cursor");
    if (!c) return false;
    const [x, y] = c.style.transform.match(/translate\(([-\d.]+)px, ([-\d.]+)px\)/).slice(1).map(Number);
    const boxes = [{ left: x - 1, top: y - 1, right: x + 15, bottom: y + 21 }];
    if (c.children[2].style.opacity !== "0") boxes.push({ left: x + 13, top: y + 19, right: x + 73, bottom: y + 37 });
    const words = svg.filter((n) => n.isConnected).map((n) => n.getBoundingClientRect());
    // A run's drawn width: its letters, less what a tightened space gives up (canvas wordSpacing).
    const runW = (d) => { const t = d.text.trimEnd(); return t.length * CHAR_W * zoom + (t.match(/ /g)?.length ?? 0) * parseFloat(d.wordSpacing ?? "0"); };
    const txt = drawn().filter((d) => d.op === "text" && d.text.trim()).map((d) => ({ left: d.x, top: d.y - 14, right: d.x + runW(d), bottom: d.y + 4 }));
    return [...words, ...txt].some((r) => boxes.some((b) => b.left < r.right && b.right > r.left && b.top < r.bottom && b.bottom > r.top));
  };
  return { w, doc, svg, addLine, fire, pump, settle, find, findAll, layer, bubble, byAttr, px, outside, clickOutside, pressBubble, winListeners, drawn, covers, now: () => clock, sent, pageRect };
}

const SENTENCE = "Napoleon was famously short, standing well under five feet tall.";
const FIXED = "Napoleon was of average height, standing well under five feet tall.";
const TWO_LINES = [
  { text: "Napoleon was famously short, standing well", top: 100 },
  { text: "under five feet tall. The human body has 206 bones.", top: 130 },
];
const TWO_DOC = `${SENTENCE} The human body has 206 bones.\n`;
const fixJob = (extra = {}) => ({ steps: [{ action: "replace", find: SENTENCE, replacement: FIXED, hint: { occurrence: 0, occurrences: 1 } }], ...extra });
const cursorOf = (t) => t.byAttr("data-tracely-cursor");
const at = (el) => el.style.transform.match(/translate\(([-\d.]+)px, ([-\d.]+)px\)/).slice(1).map((v) => Math.round(Number(v) * 100) / 100);
const r1 = (v) => Math.round(v * 10) / 10;
// The preview's lines as drawn: [text, x, line top].
const linesOf = (t) => t.drawn().filter((x) => x.op === "text").map((x) => [x.text, r1(x.x), r1(x.y - 13.8)]);

/* A paragraph mid-document, in the last read and on screen whole: typed in the line. */
const PARA = "The human body has 206 bones. Napoleon was famously short, standing well under five feet tall. Pizza is delicious and everyone agrees on that point here.";
const PARA_LINES = [
  { text: "The human body has 206 bones. Napoleon was", top: 100 },
  { text: "famously short, standing well under five", top: 130 },
  { text: "feet tall. Pizza is delicious and everyone", top: 160 },
  { text: "agrees on that point here.", top: 190 },
  { text: "Next paragraph.", top: 230 },
];
const PARA_DOC = `Title\n${PARA}\nNext paragraph.\n`;
// What Docs draws once it has the fix.
const PARA_AFTER = [
  { text: "The human body has 206 bones. Napoleon was", top: 100 },
  { text: "of average height, standing well under", top: 130 },
  { text: "five feet tall. Pizza is delicious and", top: 160 },
  { text: "everyone agrees on that point here.", top: 190 },
  { text: "Next paragraph.", top: 230 },
];

/* Owner, 2026-12-22: "I want it to always rewrite directly on the doc, never
 * this overlay thing. Even if it's really long … Make sure, though, that it
 * looks smooth and clean." */
test("inline: the new words are typed IN the line, in the document's font, the paragraph re-flows after them, and what is below moves down for it", async () => {
  const t = loadPreview({ lines: PARA_LINES, docText: PARA_DOC, bars: [{ left: 100, top: 246, width: 60, height: 2.5, fill: "#d93636" }] });
  const p = t.w.showTypePreview("fix:a", fixJob());
  assert.equal(t.layer().getAttribute("data-tracely-type-mode"), "inline");
  const d = t.drawn();
  // The strike ends after "short" (x = 100 + 14·8 = 212); a small gap (0.6 of a space), then the new words.
  const startX = 212 + 0.6 * CHAR_W;
  const first = d.find((x) => x.op === "text");
  assert.deepEqual([first.fill, first.font, first.text, r1(first.x), r1(first.y)], ["#1c1c1c", "16.000px Georgia", "of average height", r1(startX), 143.8],
    "same font and size as the run; baseline = (box − (ascent + descent)) / 2 + ascent");
  // With the old words still shown it needs a line more than the paragraph has: 30px, one pitch.
  assert.deepEqual(linesOf(t), [
    ["of average height", 216.8, 130], [", standing ", r1(startX + 17 * CHAR_W), 130],
    ["well under five feet tall. Pizza is ", 100, 160],
    ["delicious and everyone agrees on that ", 100, 190],
    ["point here.", 100, 220],
  ]);
  assert.ok(d.every((x) => x.op !== "text" || (x.wordSpacing === undefined && x.maxWidth === undefined)), "spaces and letters as they are: nothing closed up, nothing squeezed");
  assert.equal(d.filter((x) => x.op === "text")[1].fill, "#000", "the kept words in the page's ink");
  // What is below the paragraph: copied from Docs' canvas, 30px lower, its underline with it.
  const img = d.find((x) => x.op === "image");
  assert.deepEqual([img.x, img.y, img.w, img.h, img.sx, img.sy], [4, 209 + 30, 528, 720 - 209, 0, 209 - 20], "the page from under the paragraph to its end, pixel for pixel, a line lower");
  assert.ok(d.some((x) => x.op === "rect" && x.fill === "#d93636" && x.x === 100 && x.y === 246 + 30 && x.h === 2.5), "a flagged sentence keeps its underline as it moves");
  // The bitmap is the layer's own size, not innerWidth's: a squeezed canvas puts every x a little off.
  assert.deepEqual([t.byAttr("data-tracely-type-flow").width, t.byAttr("data-tracely-type-flow").height], [1265, 800]);
  // Owner, 2026-10-13: "please highlight what tracely writes before I accept" — Tracely's orange, not the faint ink wash.
  assert.ok(d.some((x) => x.op === "rect" && x.fill === "rgba(249,115,22,0.24)" && r1(x.x) === r1(startX)), "the inserted words are highlighted");
  assert.deepEqual(at(t.byAttr("data-tracely-type-caret")), [r1(startX + 17 * CHAR_W), 130], "the text caret at the end of what was typed");
  // The bar in the right margin — the column's right edge (436) + 16 — level with the first changed line. Buttons only.
  const bar = t.bubble();
  assert.deepEqual([t.px(bar.style.left), t.px(bar.style.top)], [436 + 16, 130]);
  assert.deepEqual([bar.style.background, bar.style.opacity], ["#fff", "1"], "opaque: nothing shows through it");
  assert.doesNotMatch(bar.textContent, /Only you can see this/);
  assert.equal(t.byAttr("data-tracely-type-typed").style.clip, "rect(0 0 0 0)", "the new words are never shown in the bar");
  assert.equal(t.covers(), false, "the cursor parks off every word");
  assert.equal(t.doc.activeElement, t.byAttr("data-tracely-type-accept"));
  t.fire("keydown", { key: "Escape" });
  assert.equal(await p, false);
  assert.ok(!t.layer());
});

test("Accept: the paragraph stays as Docs will draw it — no struck words, no highlight — until Docs has drawn it, so nothing flashes back", async () => {
  const t = loadPreview({ lines: PARA_LINES, docText: PARA_DOC });
  const p = t.w.showTypePreview("fix:a", fixJob());
  t.fire("keydown", { key: "Enter" });
  assert.equal(await p, true, "the edit goes ahead at once: the picture waits on its own");
  assert.equal(t.bubble(), null, "the bar is gone");
  assert.equal(cursorOf(t), null);
  assert.ok(t.layer(), "the picture is still up: Docs has not drawn the change yet");
  assert.deepEqual(linesOf(t), [
    ["of average height, standing well under ", 100, 130],
    ["five feet tall. Pizza is delicious and ", 100, 160],
    ["everyone agrees on that point here.", 100, 190],
  ], "from the first struck letter, with no gap: exactly Docs' own lines after the edit");
  const d = t.drawn();
  assert.ok(d.every((x) => x.op !== "rect" || x.fill === "#fff"), "no highlight, no strike's wash");
  assert.equal(d.some((x) => x.op === "image"), false, "as many lines as before: what is below is back in its place");
  assert.equal(t.byAttr("data-tracely-type-strike").style.display, "none");
  t.pump(400);
  assert.ok(t.layer(), "still waiting");
  // Docs draws it.
  for (const n of t.svg.splice(0)) n.remove();
  for (const l of PARA_AFTER) t.addLine(l.text, 100, l.top);
  t.pump(40); // seen
  t.pump(80); // and drawn for a frame or two
  assert.ok(!t.layer(), "handed over");
});

test("Accept: the held picture goes after 2.5 s even if the change is never found, when its edit fails, and when another preview opens", async () => {
  const t = loadPreview({ lines: PARA_LINES, docText: PARA_DOC });
  let p = t.w.showTypePreview("fix:a", fixJob());
  t.fire("keydown", { key: "Enter" }); await p;
  for (let i = 0; i < 80 && t.layer(); i++) t.pump(50);
  assert.ok(t.now() - 1000 <= 2500 + 200, `gone by ${t.now() - 1000} ms`);
  assert.ok(!t.layer());
  p = t.w.showTypePreview("fix:a", fixJob());
  t.fire("keydown", { key: "Enter" }); await p;
  assert.ok(t.layer());
  t.w.hold().drop(); // what runDocEdit does when the edit was refused
  assert.ok(!t.layer(), "the old words show at once: they are what is in the Doc");
  // Wired: a refused edit and a scroll both drop it.
  assert.match(SRC, /if \(typeof tpHold === "object"\) tpHold\?\.drop\(\); \/\/ it isn't in the Doc/);
  assert.match(slice("    function noteDocScroll(", "    function docSettle("), /tpHold\?\.drop\(\)/);
});

test("Reject with motion: what moved down slides back up, then nothing is left", async () => {
  const t = loadPreview({ reduced: false, lines: PARA_LINES, docText: PARA_DOC });
  const p = t.w.showTypePreview("fix:a", fixJob());
  for (let i = 0; i < 80; i++) t.pump(25);
  assert.equal(t.drawn().find((x) => x.op === "image").y, 239, "open");
  t.fire("keydown", { key: "Escape" });
  assert.equal(await p, false);
  assert.equal(t.bubble(), null);
  t.pump(110);
  const mid = t.drawn().find((x) => x.op === "image")?.y;
  assert.ok(mid > 209 && mid < 239, `on its way back (${mid})`);
  assert.deepEqual(linesOf(t), [], "no new words on the way out");
  for (let i = 0; i < 10; i++) t.pump(40);
  assert.ok(!t.layer());
});

test("the space a line broke at is not part of the column: no line of a fix runs past the words around it", async () => {
  // On the stand-in a new line ran 8px past the margin: Docs' boxes hold the space at each line's end.
  const t = loadPreview({ lines: PARA_LINES.map((l, i) => (i < 3 && !/ $/.test(l.text) ? { ...l, text: `${l.text} ` } : l)), docText: PARA_DOC });
  const words = Math.max(...PARA_LINES.map((l) => l.text.trimEnd().length)) * CHAR_W;
  const p = t.w.showTypePreview("fix:a", fixJob());
  const ends = t.drawn().filter((x) => x.op === "text").map((x) => x.x + x.text.trimEnd().length * CHAR_W);
  assert.ok(ends.length > 0);
  assert.ok(Math.max(...ends) <= 100 + words + 0.6, `${Math.max(...ends)} is within ${100 + words}`);
  t.fire("keydown", { key: "Escape" });
  assert.equal(await p, false);
});

test("inline, justified: the font is the line's true size, and each re-flowed line but the last reaches the right edge (2026-12-17)", async () => {
  // Owner, 2026-12-17: "the justified alignment issue that streches spaces". The run the flow continues in
  // ("famously short, …", 40 characters) is stretched to the 336px of its neighbours; measured alone it gave
  // a 16.8px font, so the preview's words were a size the line never had.
  const JUST = PARA_LINES.map((l, i) => (i < 3 ? { ...l, width: 336 } : l));
  const t = loadPreview({ lines: JUST, docText: PARA_DOC });
  const p = t.w.showTypePreview("fix:a", fixJob());
  assert.equal(t.layer().getAttribute("data-tracely-type-mode"), "inline");
  const texts = t.drawn().filter((x) => x.op === "text");
  assert.ok(texts.length > 0);
  assert.ok(texts.every((x) => x.font === "16.000px Georgia"), "the unstretched size, never 16.8px");
  // Each drawn line's right end: its last span, its letters, and its spaces at the line's own word spacing.
  const ends = new Map();
  for (const x of texts) {
    const body = x.text.trimEnd();
    const end = x.x + body.length * CHAR_W + (body.match(/ /g)?.length ?? 0) * parseFloat(x.wordSpacing ?? "0");
    ends.set(x.y, Math.max(ends.get(x.y) ?? 0, end));
  }
  const rows = [...ends.entries()].sort((a, b) => a[0] - b[0]);
  assert.ok(rows.length >= 3);
  // The first line shares its row with the struck words: two spaces are all it has, and none gains more than three spaces' width (lineStretch).
  assert.equal(r1(rows[0][1]), r1(100 + (14 / 40) * 336 + 0.6 * CHAR_W + 18 * CHAR_W + 2 * 3 * CHAR_W));
  for (const [y, end] of rows.slice(1, -1)) assert.ok(Math.abs(end - 436) < 0.6, `the line at ${y} reaches the edge (${end})`);
  assert.ok(rows.at(-1)[1] < 436 - CHAR_W, "the paragraph's last line is left as it is");
  t.fire("keydown", { key: "Escape" });
  assert.equal(await p, false);
});

test("inline: at another zoom the font is scaled by the run's drawn width over its measured width", async () => {
  const t = loadPreview({ lines: PARA_LINES.map((l) => ({ ...l, top: l.top * 1.25 })), docText: PARA_DOC, zoom: 1.25, page: { left: 0, top: 20, width: 620, height: 700 } });
  const p = t.w.showTypePreview("fix:a", fixJob());
  const first = t.drawn().find((x) => x.op === "text");
  assert.equal(first.font, "20.000px Georgia", "16px drawn 25% wider is 20px");
  assert.equal(r1(first.x), 100 + 14 * 10 + 0.6 * 10, "after the strike, in the zoomed run's own units");
  assert.equal(first.y, 130 * 1.25 + ((22.5 - 20) / 2 + 16), "baseline from the zoomed box");
  t.fire("keydown", { key: "Escape" });
  await p;
});

test("however long the fix, it is typed in the document: the page opens by every line it adds", async () => {
  const long = "Napoleon was of a perfectly ordinary height for a grown man living in France in his era, and he only looked small beside the tall soldiers of the guard he kept around him wherever he went, standing well under five feet tall.";
  const t = loadPreview({ lines: PARA_LINES, docText: PARA_DOC });
  const p = t.w.showTypePreview("fix:a", { steps: [{ action: "replace", find: SENTENCE, replacement: long, hint: { occurrence: 0, occurrences: 1 } }] });
  assert.equal(t.layer().getAttribute("data-tracely-type-mode"), "inline");
  const rows = linesOf(t);
  const tops = [...new Set(rows.map((r) => r[2]))];
  assert.ok(tops.length >= 6, `${tops.length} lines`);
  tops.forEach((y, i) => assert.equal(y, 130 + 30 * i, "each a line apart"));
  const down = (tops.length - 3) * 30; // the paragraph had three from here
  const img = t.drawn().find((x) => x.op === "image");
  assert.deepEqual([img.y, img.sy], [209 + down, 189], "what is below, lower by exactly the lines added");
  assert.ok(rows.at(-1)[2] + 18 < 230 + down, "and the last of them clears it");
  // Text is drawn over the page it moved, never under it.
  const d = t.drawn();
  assert.ok(d.findIndex((x) => x.op === "image") < d.findIndex((x) => x.op === "text"));
  assert.equal(t.covers(), false);
  t.fire("keydown", { key: "Enter" });
  assert.equal(await p, true);
  assert.equal(t.drawn().find((x) => x.op === "image").y > 209, true, "accepted, it stays open: Docs is about to draw those lines");
});

test("the bar goes under the paragraph, in room made for it, when the right margin is too narrow or Tracely's panel is open there", async () => {
  const under = async (opts) => {
    const t = loadPreview({ lines: PARA_LINES, docText: PARA_DOC, ...opts });
    const p = t.w.showTypePreview("fix:a", fixJob());
    const bar = t.bubble();
    // The paragraph ends at 208; it grows one line (30), then 8.
    assert.deepEqual([t.px(bar.style.left), t.px(bar.style.top)], [100, 208 + 30 + 8]);
    assert.equal(t.drawn().find((x) => x.op === "image").y, 209 + 30 + 120 + 14, "the text below starts under the bar (120 high here)");
    assert.equal(t.covers(), false);
    t.fire("keydown", { key: "Escape" });
    await p;
  };
  await under({ width: 700 });
  await under({ env: { panel: { left: 500, top: 60, right: 900, bottom: 700, width: 400, height: 640 } } });
});

test("inline with motion: the original line stays until the click lands, then letters appear one by one, and the page opens in one eased move", async () => {
  const t = loadPreview({ reduced: false, lines: PARA_LINES, docText: PARA_DOC });
  t.w.press({ left: 600, top: 400, width: 100, height: 30 });
  const p = t.w.showTypePreview("fix:a", fixJob());
  // t = 0: the cursor at the pressed button's centre.
  assert.deepEqual(at(cursorOf(t)), [650, 415]);
  t.pump(500); // arrived (TP_GLIDE_MS, 500 since the motion PR): at the change, mid-line, pressing
  assert.deepEqual(at(cursorOf(t)), [100, 130 + 18 * 0.55]);
  assert.equal(t.drawn().length, 0, "nothing drawn over the page before the click lands");
  t.pump(100); // mid-click: the arrow pressed in, the ring spreading
  assert.match(cursorOf(t).children[1].style.transform, /scale\(0\.9/);
  assert.notEqual(cursorOf(t).children[0].style.opacity, "0");
  t.pump(200); // 800: the click has landed
  assert.equal(t.bubble().style.opacity, "1", "the bar is opaque from its first frame");
  const acts = t.byAttr("data-tracely-type-actions");
  assert.deepEqual([acts.style.opacity, acts.style.pointerEvents], ["0.4", "none"], "Accept is there, dimmed, and can't be pressed before the change has been seen whole");
  const downs = [];
  t.pump(90);  // 890: typing began at 860, 30 ms a letter
  assert.equal(linesOf(t)[0][0], "o");
  for (let i = 0; i < 14; i++) { downs.push(t.drawn().find((x) => x.op === "image")?.y ?? 209); t.pump(20); }
  assert.ok(downs.every((y, i) => !i || y >= downs[i - 1]), "only ever down");
  assert.ok(downs.some((y) => y > 210 && y < 238), "eased, not a jump of a whole line");
  assert.ok(downs.every((y, i) => !i || y - downs[i - 1] <= 9), `no step over 9px (${downs.join(" ")})`);
  assert.equal(downs.at(-1), 239, "open by the whole change's lines while it is still being typed: the text below moves once");
  t.pressBubble(); // a click on the bar skips to the end
  assert.equal(linesOf(t)[0][0], "of average height");
  assert.equal(acts.style.opacity, "1");
  t.fire("keydown", { key: "Escape" });
  assert.equal(await p, false);
});

test("what can't be drawn faithfully is made straight in the document (Undo takes it back) — never shown in a box", async () => {
  const direct = async (opts, job = fixJob()) => {
    const t = loadPreview(opts);
    assert.equal(await t.w.showTypePreview("fix:a", job), "direct");
    assert.ok(!t.layer());
    assert.equal(t.bubble(), null);
    assert.equal(cursorOf(t), null);
  };
  // Two runs on one line, far apart: a table row.
  await direct({ lines: [{ text: SENTENCE, top: 100 }, { text: "Cell two.", left: 1000, top: 100 }], docText: `${SENTENCE} Cell two.` });
  const rtl = "הוא היה נמוך מאוד.";
  await direct({ lines: [{ text: rtl, top: 100 }], docText: rtl }, { steps: [{ action: "replace", find: rtl, replacement: "הוא היה גבוה." }] });
  await direct({ lines: [], docText: PARA_DOC }); // no annotation layer at all
  await direct({ lines: TWO_LINES }); // its paragraph was never read
  await direct({ lines: PARA_LINES, docText: PARA_DOC, page: null }); // it needs a line more, and there is no page to copy
  // A repeated sentence with nothing saying which copy is never guessed at…
  const two = [{ text: "The sky is green.", top: 100 }, { text: "The sky is green.", top: 200 }];
  const job = (hint) => ({ steps: [{ action: "replace", find: "The sky is green.", replacement: "The sky is blue.", hint }] });
  await direct({ lines: two, docText: "The sky is green.\nThe sky is green." }, job({ occurrences: 2 }));
  // …with the underline's rect it is drawn on that copy.
  const t = loadPreview({ lines: two, docText: "The sky is green.\nThe sky is green." });
  const p = t.w.showTypePreview("fix:a", job({ occurrences: 2, rects: [{ left: 110, top: 200, width: 100, height: 18 }] }));
  assert.equal(t.px(t.byAttr("data-tracely-type-strike").style.top), 200);
  t.fire("keydown", { key: "Escape" });
  await p;
});

test("a long paragraph is drawn like any other: sixty lines, not fifteen", async () => {
  const long = Array.from({ length: 20 }, (_, i) => `Line ${String(i).padStart(2, "0")} of a long paragraph that wraps.`);
  long[3] = "Napoleon was famously short in his time.";
  const t = loadPreview({ lines: long.map((text, i) => ({ text, top: 40 + 30 * i })), docText: long.join(" "), page: { left: 4, top: 0, width: 528, height: 790 } });
  const p = t.w.showTypePreview("fix:a", { steps: [{ action: "replace", find: long[3], replacement: "Napoleon was of average height in his time." }] });
  assert.equal(t.layer().getAttribute("data-tracely-type-mode"), "inline");
  t.fire("keydown", { key: "Escape" });
  await p;
});

test("Accept is focused when it appears; Enter accepts, focus goes back, and no listener outlives it", async () => {
  const t = loadPreview({ lines: TWO_LINES, docText: TWO_DOC });
  const before = t.doc.body.appendChild(new FakeEl(t.doc, "button"));
  before.focus();
  const p = t.w.showTypePreview("fix:a", fixJob());
  const b = t.bubble();
  assert.equal(b.getAttribute("role"), "dialog");
  assert.match(b.getAttribute("aria-label"), /private preview, not in the document yet/);
  const desc = t.find((n) => n.id === b.getAttribute("aria-describedby"));
  assert.equal(desc.textContent, "Replaces “famously short” with “of average height”.");
  const accept = t.byAttr("data-tracely-type-accept");
  assert.equal(t.doc.activeElement, accept);
  const ev = t.fire("keydown", { key: "Enter" });
  assert.equal(ev.prevented && ev.stopped, true, "Docs never sees the Enter");
  assert.equal(await p, true);
  assert.equal(cursorOf(t), null);
  assert.equal(t.doc.activeElement, before, "focus goes back where it was");
  // The installer's own stay: Esc to stop a fix-all run (2026-10-16), the press it notes, and the scroll everything Tracely draws steps aside for.
  assert.deepEqual(t.winListeners.map((l) => l.fn.name), ["fixStopKey", "tpNotePress", "tpNotePress", "noteDocScroll", "noteDocScroll"], "no listener of the preview outlives it");
});

test("Esc, a click anywhere else, Reject, and leaving the page all reject", async () => {
  const cases = [
    (t) => t.fire("keydown", { key: "Escape" }),
    (t) => t.clickOutside(),
    (t) => t.byAttr("data-tracely-type-reject").click(),
    (t) => { t.byAttr("data-tracely-type-reject").focus(); t.fire("keydown", { key: "Enter" }); },
    (t) => t.fire("pagehide"),
    // Settled, it is placed every 250 ms rather than every frame (2026-10-15): it notices within one.
    (t) => { t.w.setOrphaned(true); t.pump(300); },
  ];
  for (const [i, act] of cases.entries()) {
    const t = loadPreview({ lines: PARA_LINES, docText: PARA_DOC });
    const p = t.w.showTypePreview("fix:a", fixJob());
    act(t);
    assert.equal(await p, false, `case ${i}`);
    assert.ok(!t.layer(), `case ${i}: removed`);
  }
  // Clicking the bar itself, or Accept, is not a "no".
  const t = loadPreview({ lines: PARA_LINES, docText: PARA_DOC });
  const p = t.w.showTypePreview("fix:a", fixJob());
  t.pressBubble();
  assert.ok(t.layer(), "a click on the bar keeps it");
  t.byAttr("data-tracely-type-accept").click();
  assert.equal(await p, true);
});

test("typing is capped: a long insertion types faster, never longer than ~1.2 s", () => {
  const long = `Napoleon was ${"xxxxxxx ".repeat(25).trim()}, standing well under five feet tall.`; // 199 letters
  const t = loadPreview({ reduced: false, lines: TWO_LINES, docText: TWO_DOC });
  // No press and no underline rect: no glide. The click (300 ms), 60 ms, then 199 characters in 1.2 s.
  t.w.showTypePreview("fix:a", { steps: [{ action: "replace", find: SENTENCE, replacement: long }] });
  t.pump(300 + 60 + 1200 - 7);
  assert.equal(t.byAttr("data-tracely-type-actions").style.pointerEvents, "none");
  assert.equal(t.byAttr("data-tracely-type-typed").textContent.length, 197);
  t.pump(8);
  assert.notEqual(t.byAttr("data-tracely-type-actions").style.pointerEvents, "none");
  assert.equal(t.byAttr("data-tracely-type-typed").textContent.length, 199);
});

test("a deletion: struck, nothing typed, the cursor stays beside the strike; a reference line reads 'Also adds to …' and marks where it goes", async () => {
  const t = loadPreview({
    lines: [{ text: "Off-topic line. Next sentence here.", top: 100 }, { text: "Works Cited", top: 300 }, { text: "Smith, A. Wars. 2020.", top: 330 }],
    docText: "Off-topic line. Next sentence here.\nWorks Cited\nSmith, A. Wars. 2020.\n",
  });
  const p = t.w.showTypePreview("x", { steps: [
    { action: "replace", find: "Off-topic line. Next sentence here.", replacement: "Next sentence here." },
    { action: "insertLineBefore", line: "Lee, J. A Life. 2021.", before: "Smith, A. Wars. 2020." },
  ] });
  assert.equal(t.layer().getAttribute("data-tracely-type-mode"), "strike");
  const b = t.bubble();
  assert.match(b.textContent, /Also adds to Works Cited/);
  assert.match(b.textContent, /Lee, J\. A Life\. 2021\./);
  const strike = t.byAttr("data-tracely-type-strike");
  assert.deepEqual([t.px(strike.style.left), t.px(strike.style.width)], [100, 16 * CHAR_W], "\"Off-topic line. \" struck, up to where \"Next\" starts");
  assert.equal(t.byAttr("data-tracely-type-typed"), null, "nothing typed");
  // The cursor stays, at the strike's end — just under it, between the lines, where there is no word; its name too.
  assert.deepEqual(at(cursorOf(t)), [100 + 16 * CHAR_W + 1, 100 + 18 + 1]);
  assert.equal(cursorOf(t).children[2].style.opacity, "1");
  assert.equal(t.covers(), false);
  const mark = t.byAttr("data-tracely-type-mark");
  assert.deepEqual([mark.style.display, t.px(mark.style.top), t.px(mark.style.left)], ["block", 330 - 4, 100], "a thin line above the entry it goes before");
  assert.deepEqual([t.px(b.style.left), t.px(b.style.top)], [380 + 16, 100], "the bar in the right margin, level with the struck line");
  t.fire("keydown", { key: "Escape" });
  assert.equal(await p, false);
});

test("a Delete across a paragraph break strikes only the doomed paragraph, on its own line", async () => {
  const body = "Trade grew under the Mongols.\n\nPizza is delicious.\n\nSilk moved west.";
  const plan = plain(PURE.deleteEditFor(body, "Pizza is delicious."));
  const t = loadPreview({ lines: [{ text: "Trade grew under the Mongols.", top: 100 }, { text: "Pizza is delicious.", top: 150 }, { text: "Silk moved west.", top: 200 }], docText: body });
  const p = t.w.showTypePreview("del:x", { steps: [{ action: "replace", find: plan.find, replacement: plan.replacement, hint: { occurrence: plan.occurrence, occurrences: plan.occurrences } }] });
  const strike = t.byAttr("data-tracely-type-strike");
  assert.deepEqual([t.px(strike.style.left), t.px(strike.style.top), t.px(strike.style.width)], [100, 150, 19 * CHAR_W]);
  assert.deepEqual(at(cursorOf(t)), [100 + 19 * CHAR_W + 3, 151], "just after the strike's end, on no word");
  assert.equal(t.covers(), false);
  assert.equal(t.find((n) => n.id === t.bubble().getAttribute("aria-describedby")).textContent, "Deletes “Pizza is delicious.”.");
  t.fire("keydown", { key: "Escape" });
  assert.equal(await p, false);
});

/* Off screen, it used to be shown in a box beside the card. */
test("a change off screen is scrolled to first, then typed where it is; one Docs hasn't drawn yet is found by its place in the text", async () => {
  const filler = "Critics and supporters have written about it.";
  const docText = `${`${filler}\n`.repeat(20)}${PARA}\nNext paragraph.\n`;
  const far = async (drawn) => {
    const t = loadPreview({ lines: drawn ? PARA_LINES.map((l) => ({ ...l, top: l.top + 900 })) : [{ text: filler, top: 100 }], docText, page: { left: 4, top: 20, width: 528, height: 2900 } });
    let top = 0;
    const ed = {
      isConnected: true, scrollHeight: 3000, clientHeight: 750,
      getBoundingClientRect: () => ({ left: 0, top: 50, right: 1280, bottom: 800, width: 1280, height: 750 }),
      get scrollTop() { return top; },
      set scrollTop(v) {
        const dy = v - top;
        top = v;
        for (const n of t.svg) n.rect = { ...n.rect, top: n.rect.top - dy };
        t.pageRect.top -= dy;
        if (!drawn && !t.svg.some((n) => /Napoleon/.test(n.getAttribute("aria-label")))) for (const l of PARA_LINES) t.addLine(l.text, 100, l.top + 1900 - top); // Docs draws what comes near
      },
    };
    t.w.setScroller(ed);
    const p = t.w.showTypePreview("fix:a", fixJob());
    assert.ok(!t.layer(), "not before it is in view");
    await t.settle(60, 60);
    assert.ok(t.layer(), "then typed in the document");
    assert.equal(t.layer().getAttribute("data-tracely-type-mode"), "inline");
    const y = t.px(t.byAttr("data-tracely-type-strike").style.top) + 50;
    assert.ok(y > 100 && y < 700, `in view (${y})`);
    t.fire("keydown", { key: "Escape" });
    assert.equal(await p, false);
  };
  await far(true);
  await far(false);
});

test("a change near the bottom edge is brought up first, so its new lines are never out of sight", async () => {
  const t = loadPreview({ lines: PARA_LINES.map((l) => ({ ...l, top: l.top + 560 })), docText: PARA_DOC, page: { left: 4, top: 20, width: 528, height: 1400 } });
  let moved = 0;
  t.w.setScroller({
    isConnected: true, scrollHeight: 3000, clientHeight: 750, getBoundingClientRect: () => ({ left: 0, top: 50, right: 1280, bottom: 800, width: 1280, height: 750 }),
    get scrollTop() { return moved; },
    set scrollTop(v) { const dy = v - moved; moved = v; for (const n of t.svg) n.rect = { ...n.rect, top: n.rect.top - dy }; t.pageRect.top -= dy; },
  });
  const long = `${FIXED.slice(0, -1)} in the ordinary measure of his own day${", and of ours too".repeat(12)}.`;
  const p = t.w.showTypePreview("fix:a", { steps: [{ action: "replace", find: SENTENCE, replacement: long }] });
  await t.settle(40, 60);
  assert.ok(moved > 60, `scrolled ${moved}px`);
  assert.ok(t.layer());
  t.fire("keydown", { key: "Escape" });
  await p;
});

test("a second fix in a paragraph just edited is found in the words that are there now, not the last read's", async () => {
  const t = loadPreview({ lines: PARA_AFTER, docText: PARA_DOC }); // the page has the fix; the export lags
  t.w.applied(fixJob());
  assert.match(t.w.text(), /Napoleon was of average height, standing/);
  const p = t.w.showTypePreview("fix:b", { steps: [{ action: "replace", find: "Pizza is delicious and everyone agrees on that point here.", replacement: "Pizza is popular and everyone agrees on that point here." }] });
  assert.equal(t.layer()?.getAttribute("data-tracely-type-mode"), "inline");
  t.fire("keydown", { key: "Escape" });
  assert.equal(await p, false);
  const job = fixJob();
  t.w.applied(job); t.w.applied(job, true);
  assert.equal((t.w.text().match(/of average height/g) ?? []).length, 1, "taken back once undone (the first job still stands)");
});

test("it follows the text as Docs scrolls, and finds it again when Docs recycles the tile", async () => {
  const t = loadPreview({ lines: PARA_LINES, docText: PARA_DOC });
  const p = t.w.showTypePreview("fix:a", fixJob());
  const strike = () => t.byAttr("data-tracely-type-strike");
  // Docs scrolls: everything Tracely drew steps aside at once, and nothing is measured while it moves
  // (owner, 2026-10-15: "really laggy … clips out of frame").
  for (const n of t.svg) n.rect = { ...n.rect, top: n.rect.top - 40 };
  t.fire("scroll");
  assert.deepEqual([t.layer().style.opacity, t.bubble().style.opacity, t.layer().inert], ["0", "0", true], "out of the way while the page moves");
  t.pump(60);
  assert.equal(t.px(strike().style.top), 130, "not placed mid-scroll");
  // Still: placed once where its words now are, and back.
  t.pump(160);
  assert.deepEqual([t.layer().style.opacity, t.layer().inert], ["1", false]);
  assert.equal(t.px(strike().style.top), 90);
  assert.equal(linesOf(t)[0][2], 90, "the typed line follows");
  // Docs drops the tile's rects and paints new ones further down.
  for (const n of t.svg.splice(0)) n.remove();
  PARA_LINES.forEach((l) => t.addLine(l.text, 100, l.top + 300));
  t.pump(300);
  assert.equal(t.px(strike().style.top), 430);
  t.fire("keydown", { key: "Escape" });
  assert.equal(await p, false);
});

test("the popover steps aside while the change is drawn in the document, and comes back after — under the lines the sentence takes now", async () => {
  const t = loadPreview({ lines: PARA_LINES, docText: PARA_DOC });
  const pop = t.doc.body.appendChild(new FakeEl(t.doc, "div"));
  pop.style.visibility = "visible";
  pop.style.left = "100px";
  t.w.setPop(pop);
  let p = t.w.showTypePreview("fix:a", fixJob());
  assert.equal(pop.style.visibility, "hidden");
  t.fire("keydown", { key: "Escape" });
  await p;
  assert.equal(pop.style.visibility, "visible");
  assert.equal(t.w.popEnd(), null, "rejected: it hangs from its line as before");
  p = t.w.showTypePreview("fix:a", fixJob());
  t.fire("keydown", { key: "Enter" });
  await p;
  assert.equal(pop.style.visibility, "visible");
  // The fixed sentence ends on the third line ("five feet tall."): the card goes under it, not over it.
  const e = plain(t.w.popEnd());
  assert.deepEqual([e.top, e.bottom], [130, 160 + 18 + 3]);
});

test("one preview at a time: a second one closes the first as rejected", async () => {
  const t = loadPreview({ lines: TWO_LINES, docText: TWO_DOC });
  const first = t.w.showTypePreview("fix:a", fixJob());
  const second = t.w.showTypePreview("fix:b", fixJob());
  assert.equal(await first, false);
  assert.equal(t.doc.documentElement.children.filter((n) => n.hasAttribute("data-tracely-type-preview")).length, 1);
  t.fire("keydown", { key: "Escape" });
  assert.equal(await second, false);
});

test("the harness's gate: no opt-in, no preview; opted in, the preview", async () => {
  const off = loadPreview({ harness: {}, lines: TWO_LINES, docText: TWO_DOC });
  assert.equal(await off.w.previewDocEdit("fix:a", fixJob()), true, "goes straight on, as before");
  assert.equal(off.layer(), null);
  const on = loadPreview({ harness: { typePreview: true }, lines: TWO_LINES, docText: TWO_DOC });
  const p = on.w.previewDocEdit("fix:a", fixJob());
  assert.ok(on.layer());
  on.fire("keydown", { key: "Escape" });
  assert.equal(await p, false);
});

/* ── plain spaces after an edit ────────────────────────────────────────────
 * Owner, 2026-12-22: "Tracely fixes it, and I click accept, it makes the
 * spaces extra large for some reason". Justified text stretches every line
 * but a paragraph's last, so a one-line paragraph the fix made two lines had
 * its first one stretched. */
const PLAIN = { typePreview: true, plainSpaces: true };
const ONE = "Octopuses have nine arms.";
const ONE_NEW = "Octopuses have eight arms, which is one of the best known facts about them.";
const oneJob = { steps: [{ action: "replace", find: ONE, replacement: ONE_NEW }] };
const redraw = (t, lines) => { for (const n of t.svg.splice(0)) n.remove(); for (const l of lines) t.addLine(l.text, 100, l.top, undefined, l.width); };

test("plain spaces: a one-line paragraph a fix made longer is set to left when Docs draws it stretched", async () => {
  const t = loadPreview({ features: PLAIN, lines: [{ text: ONE, top: 100 }], docText: `${ONE}\n` });
  const was = t.w.spacesBefore(oneJob);
  assert.deepEqual(plain(was).map((w) => [w.text, w.find]), [[ONE_NEW, ONE_NEW]]);
  redraw(t, [{ text: "Octopuses have eight arms, which is one", top: 100, width: 380 }, { text: "of the best known facts about them.", top: 130 }]);
  t.w.keepSpaces(was);
  await t.settle(6, 80);
  assert.deepEqual(plain(t.sent), [{ op: "alignLeft", find: ONE_NEW }], "once");
});

test("plain spaces: nothing is touched when the lines aren't stretched, or the paragraph was already the writer's own two lines", async () => {
  const ragged = loadPreview({ features: PLAIN, lines: [{ text: ONE, top: 100 }], docText: `${ONE}\n` });
  const was = ragged.w.spacesBefore(oneJob);
  redraw(ragged, [{ text: "Octopuses have eight arms, which is one", top: 100 }, { text: "of the best known facts about them.", top: 130 }]);
  ragged.w.keepSpaces(was);
  await ragged.settle(20, 80);
  assert.deepEqual(ragged.sent, []);
  // A justified paragraph of several lines is the writer's layout.
  const JUST = PARA_LINES.map((l, i) => (i < 3 ? { ...l, width: 336 } : l));
  const own = loadPreview({ features: PLAIN, lines: JUST, docText: PARA_DOC });
  assert.deepEqual(plain(own.w.spacesBefore(fixJob())), []);
  // The switch off: never looked at.
  const off = loadPreview({ lines: [{ text: ONE, top: 100 }], docText: `${ONE}\n` });
  assert.deepEqual(plain(off.w.spacesBefore(oneJob)), []);
});

test("plain spaces: a Works Cited entry far from the view is looked at once the writer scrolls to it, and not while they type", async () => {
  const line = "Gerlich, Michael. “AI Tools in Society.” Societies, 2025, www.mdpi.com/2075-4698/15/1/6.";
  const t = loadPreview({ features: PLAIN, lines: [{ text: ONE, top: 100 }], docText: `${ONE}\nWorks Cited\n` });
  let top = 0;
  t.w.setScroller({ isConnected: true, scrollHeight: 3000, clientHeight: 750, get scrollTop() { return top; }, getBoundingClientRect: () => ({ left: 0, top: 50, right: 1280, bottom: 800, width: 1280, height: 750 }) });
  t.w.keepSpaces(t.w.spacesBefore({ steps: [{ action: "appendLine", line }] }));
  await t.settle(70, 100);
  assert.deepEqual(plain(t.sent), [], "it isn't on the page yet");
  redraw(t, [{ text: "Gerlich, Michael. “AI Tools in Society.” Societies,", top: 300, width: 470 }, { text: "2025, www.mdpi.com/2075-4698/15/1/6.", top: 330 }]);
  await t.settle(30, 100);
  assert.deepEqual(plain(t.sent), [], "nothing until the view moves");
  top = 900;
  t.w.typing();
  await t.settle(12, 100);
  assert.deepEqual(plain(t.sent), [], "never under the writer's hands");
  await t.settle(50, 100);
  assert.deepEqual(plain(t.sent), [{ op: "alignLeft", find: line }]);
});

/* ── "Let Tracely fix these": what it offers (the batch itself: ext-fix-all.test.js) ── */

test("walkthrough: not offered with the switch off, without an editable Doc, or with nothing it can do", () => {
  const off = loadPreview({ features: { typePreview: false }, env: { canEdit: true, issues: () => [{ seg: { hash: "s1", start: 0, text: SENTENCE }, f: { verdict: "false", revision: FIXED } }] } });
  assert.equal(off.w.offered(), false);
  assert.equal(off.w.strip(), "");
  const ro = loadPreview({ env: { canEdit: false, issues: () => [{ seg: { hash: "s1", start: 0, text: SENTENCE }, f: { verdict: "false", revision: FIXED } }] } });
  assert.equal(ro.w.offered(), false);
  const none = loadPreview({ env: { canEdit: true, issues: () => [{ seg: { hash: "s1", start: 0, text: SENTENCE }, f: { verdict: "questionable" } }] } });
  assert.equal(none.w.offered(), false);
});

/* Owner, 2026-10-15: "when you scroll up and down when tracely is typing
 * suggestions, it is really laggy and the cursor and stuff clips out of frame". */
test("after a scroll the bar, the strike and the cursor stay in the document's box; settled, it is placed every 250 ms, not every frame", async () => {
  const t = loadPreview({ lines: PARA_LINES, docText: PARA_DOC });
  const p = t.w.showTypePreview("fix:a", fixJob());
  assert.equal(t.px(t.bubble().style.top), 130, "level with the struck line");
  // Docs scrolls the change up under a 50px toolbar: the editor's box now starts at 50.
  t.w.setScroller({ isConnected: true, getBoundingClientRect: () => ({ left: 0, top: 50, right: 1280, bottom: 800 }) });
  for (const n of t.svg) n.rect = { ...n.rect, top: n.rect.top - 160 };
  t.fire("scroll");
  t.pump(200);
  const layer = t.layer();
  assert.deepEqual([layer.style.top, layer.style.height, layer.style.overflow], ["50px", "750px", "hidden"], "the layer is the document's box");
  assert.equal(t.byAttr("data-tracely-type-strike").style.display, "none", "its line is under the toolbar: not drawn over it");
  assert.equal(t.px(t.bubble().style.top), 50 + 8, "the bar waits at the box's top edge, never over the toolbar (it was clamped to the window's: 8)");
  assert.equal(cursorOf(t).style.visibility, "hidden", "and so does the cursor");
  // Settled: a move with no scroll is followed within 250 ms, not on the next frame.
  for (const n of t.svg) n.rect = { ...n.rect, top: n.rect.top + 300 };
  t.pump(16);
  assert.equal(t.byAttr("data-tracely-type-strike").style.display, "none", "no frame loop once it has settled");
  t.pump(260);
  assert.deepEqual([t.byAttr("data-tracely-type-strike").style.display, t.px(t.byAttr("data-tracely-type-strike").style.top)], ["block", 270 - 50], "placed again: 130 − 160 + 300 = 270, less the box's top");
  t.fire("keydown", { key: "Escape" });
  assert.equal(await p, false);
  assert.equal(t.bubble(), null, "the bar goes with it");
});

// Owner, 2026-12-16: "when we click delete this copy, nothing happens": the preview sat under Tracely's own panel.
test("the Accept bar stacks above Tracely's panel", () => {
  const i = SRC.indexOf('      bubble.setAttribute("data-tracely-type-bubble", "");');
  assert.match(SRC.slice(i - 1200, i), /zIndex: "2147483647"/);
});
