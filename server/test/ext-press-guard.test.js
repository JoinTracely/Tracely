/* A press is never lost to a redraw, and Show me where (2.21.84).
 *
 * Owner, 2026-12-11: "the all, errors, evidence, and citation buttons on top
 * dont work", and testers before him: "some buttons dont click". Every render
 * replaces the whole panel, and a live search renders on each event it
 * streams; a button replaced between the press and the release never gets its
 * click. So a render waits while a press is down (pressGuard).
 *
 * The same day: "add buttons on each of these that is show me where where it
 * brings you to the underline in the text" (showWhereButtons, showWhere). */
import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SRC = readFileSync(path.join(HERE, "..", "..", "extension", "content.js"), "utf8");

function between(from, to) {
  const a = SRC.indexOf(from);
  const b = SRC.indexOf(to, a);
  assert.ok(a > 0 && b > a, `content.js: could not find ${from} .. ${to}`);
  return SRC.slice(a, b);
}

function world() {
  const timers = [];
  const listeners = { shadow: {}, win: {} };
  const target = (bag) => ({ addEventListener: (type, fn) => { (bag[type] ??= []).push(fn); } });
  const ctx = vm.createContext({
    setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; },
    clearTimeout: (id) => { if (timers[id - 1]) timers[id - 1].fn = null; },
  });
  const X = vm.runInContext(`const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
    ${between("  const PRESS_HOLD_MS =", "  function lsGet(key)")}
    ({ pressGuard, showWhereButtons, SHOW_COPY, PRESS_HOLD_MS })`, ctx);
  const fire = (bag, type, ev = {}) => { for (const fn of listeners[bag][type] ?? []) fn(ev); };
  // Run the timers due within `ms`, oldest first (a cleared one has no fn).
  const run = (ms) => { for (const t of timers.splice(0)) { if (t.ms <= ms) t.fn?.(); else timers.push(t); } };
  return { X, guard: X.pressGuard(target(listeners.shadow), target(listeners.win)), fire, run, timers };
}

test("no press: a render runs at once", () => {
  const { guard } = world();
  assert.equal(guard.defer(() => {}), false);
});

test("a press holds the render until just after its release, so the pressed button still gets its click", () => {
  const { guard, fire, run } = world();
  let renders = 0;
  const render = () => { renders++; };
  fire("shadow", "pointerdown", { button: 0 });
  assert.equal(guard.defer(render), true, "a search's event lands mid-press: the panel is not replaced");
  assert.equal(guard.defer(render), true, "and another");
  assert.equal(renders, 0);
  fire("win", "pointerup");
  assert.equal(guard.held, true, "still held in the release's own task: the click is sent in it");
  assert.equal(renders, 0);
  run(0);
  assert.equal(renders, 1, "one redraw, after the click");
  assert.equal(guard.defer(render), false, "and renders run at once again");
});

test("a release with nothing waiting redraws nothing; a right-click holds nothing", () => {
  const { guard, fire, run } = world();
  fire("shadow", "pointerdown", { button: 0 });
  fire("win", "pointerup");
  run(0);
  assert.equal(guard.held, false);
  fire("shadow", "pointerdown", { button: 2 });
  assert.equal(guard.defer(() => {}), false);
});

test("a press whose release never comes lets go by itself", () => {
  const { X, guard, fire, run } = world();
  let renders = 0;
  fire("shadow", "pointerdown", { button: 0 });
  assert.equal(guard.defer(() => { renders++; }), true);
  run(X.PRESS_HOLD_MS - 1);
  assert.equal(renders, 0);
  run(X.PRESS_HOLD_MS);
  assert.equal(renders, 1);
  assert.equal(guard.held, false);
});

test("a cancelled press (the page took the pointer) lets go like a release", () => {
  const { guard, fire, run } = world();
  let renders = 0;
  fire("shadow", "pointerdown", { button: 0 });
  guard.defer(() => { renders++; });
  fire("win", "pointercancel");
  run(0);
  assert.equal(renders, 1);
});

/* ── Show me where ─────────────────────────────────────────────────────── */

// The least of a card the function touches: its rows, its buttons, a click.
function fakeCard(key, { rows = 1, ev = false } = {}) {
  const added = [];
  const rowEls = Array.from({ length: rows }, () => ({ classList: { contains: (c) => c === "row" }, html: "", insertAdjacentHTML(_, h) { this.html += h; added.push(h); } }));
  let handler = null;
  return {
    dataset: { card: key }, ev, added, rowEls,
    get children() { return [{ classList: { contains: () => false } }, ...rowEls]; },
    insertAdjacentHTML(_, h) { added.push(h); },
    querySelector: (sel) => (sel === "[data-show-where]" && added.length ? { addEventListener: (_, fn) => { handler = fn; } } : null),
    click: () => handler?.({ stopPropagation() {} }),
  };
}
const fakeShadow = (cards) => ({ querySelectorAll: () => cards.filter((c) => !c.ev) });

// 2.21.93, the audit after "when we click delete this copy, nothing happens".
test("each paint asked for during a press runs once on release, whichever asked first", () => {
  const { guard, fire, run } = world();
  const ran = [];
  const a = () => ran.push("a"), b = () => ran.push("b");
  fire("shadow", "pointerdown", { button: 0 });
  guard.defer(a); guard.defer(b); guard.defer(a);
  fire("win", "pointerup");
  run(0);
  assert.deepEqual([...ran], ["a", "b"], "the panel's and the hover card's paints both run; neither twice");
});

test("the window hears a press on the widget first, so a redraw in that task cannot take the button", () => {
  const timers = [];
  const shadowL = {}, winL = {};
  const ctx = vm.createContext({ setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; }, clearTimeout: () => {} });
  const X = vm.runInContext(`${between("  const PRESS_HOLD_MS =", "  function lsGet(key)")}\n({ pressGuard })`, ctx);
  const shadow = { addEventListener: (t, fn) => { (shadowL[t] ??= []).push(fn); } };
  const win = { addEventListener: (t, fn) => { (winL[t] ??= []).push(fn); } };
  const guard = X.pressGuard(shadow, win);
  // A Type preview's own window listener rejects it on this press and renders: the guard must already hold.
  for (const fn of winL.pointerdown) fn({ button: 0, composedPath: () => [{}, shadow, win] });
  assert.equal(guard.held, true, "a press inside the widget, heard on the window");
  const other = X.pressGuard({ addEventListener() {} }, win);
  assert.equal(other.held, false, "a press elsewhere holds nothing");
});

test("a guard on the page holds only for presses on Tracely's own cards", () => {
  const docL = {}, winL = {};
  const ctx = vm.createContext({ setTimeout: () => 1, clearTimeout: () => {} });
  const X = vm.runInContext(`${between("  const PRESS_HOLD_MS =", "  function lsGet(key)")}\n({ pressGuard })`, ctx);
  const doc = { addEventListener: (t, fn) => { (docL[t] ??= []).push(fn); } };
  const win = { addEventListener: (t, fn) => { (winL[t] ??= []).push(fn); } };
  const ours = (e) => Boolean(e.target?.ours);
  const guard = X.pressGuard(doc, win, ours);
  for (const fn of docL.pointerdown) fn({ button: 0, target: { ours: false } });
  assert.equal(guard.held, false, "a press on the writer's own text");
  for (const fn of docL.pointerdown) fn({ button: 0, target: { ours: true } });
  assert.equal(guard.held, true, "a press on the hover card");
});

test("wired: the hover card and the fix cards wait for a press on them, set up before the preview hears it", () => {
  assert.match(SRC, /function paintPop\(\) \{[\s\S]{0,400}if \(typeof pagePress === "function" && pagePress\(\)\?\.defer\(paintPop\)\) return;/);
  assert.match(SRC, /function paintFixCards\([^)]*\) \{\n\s+if \(typeof pagePress === "function" && pagePress\(\)\?\.defer\(paintFixCards\)\) return;/);
  assert.match(SRC, /pressGuard\(doc, globalThis\.window, \(e\) => Boolean\(e\.target\?\.closest\?\.\("\[data-tracely-docs-popover\], \[data-tracely-fix-cards\], \[data-tracely-fix-marks\]"\)\)\)/);
});

test("Show me where only on a card with a place in the text", () => {
  const cards = [];
  const shadow = { querySelectorAll: () => cards };
  for (const key of ["h1", "tip:nolist"]) {
    const row = { classList: { contains: (c) => c === "row" }, html: "", insertAdjacentHTML(_, h) { this.html += h; } };
    cards.push({ dataset: { card: key }, classList: { contains: () => false }, children: [row], row,
      querySelector(sel) { return sel === "[data-show-where]" ? (this.row.html.includes("data-show-where") ? { addEventListener() {} } : null) : null; } });
  }
  const { X } = world();
  X.showWhereButtons(shadow, () => {}, null, (k) => k !== "tip:nolist");
  assert.match(cards[0].row.html, /data-show-where="h1"/);
  assert.equal(cards[1].row.html, "", "No Works Cited quotes nothing: no button that could only say it couldn't find it");
});

test("every card gets one Show me where, at the end of its own row of buttons", () => {
  const { X } = world();
  const shown = [];
  const a = fakeCard("h1"), b = fakeCard("tip:2", { rows: 0 });
  X.showWhereButtons(fakeShadow([a, b]), (k) => shown.push(k));
  assert.match(a.rowEls[0].html, /<button class="act" data-show-where="h1" title="Scroll the page to this sentence">Show me where<\/button>/);
  assert.match(b.added[0], /^<div class="row"><button class="act" data-show-where="tip:2"/, "a card with no buttons gets a row for it");
  a.click(); b.click();
  assert.deepEqual(shown, ["h1", "tip:2"]);
  X.showWhereButtons(fakeShadow([a]), () => {});
  assert.equal(a.added.length, 1, "never a second one");
});

/* "Sources you could cite" (2.21.89). Owner, 2026-12-14, from a tester: "in
 * the popup theres like 5 cite in docs that appear, but no underlines". Those
 * sentences check out, so nothing in the Doc marks them; the button is the
 * way to them. */
test("a Sources you could cite card gets Show me where under its quote; the folded evidence ideas get none", () => {
  const { X } = world();
  const shown = [];
  let asked = null;
  const quote = { html: "", insertAdjacentHTML(where, h) { assert.equal(where, "afterend"); this.html += h; } };
  const card = fakeCard("h9", { rows: 0 });
  card.classList = { contains: (c) => c === "ev-card" };
  const plainQuery = card.querySelector;
  card.querySelector = (sel) => (sel === ".quote" ? quote : plainQuery(sel));
  const shadow = { querySelectorAll: (sel) => { asked = sel; return [card]; } };
  X.showWhereButtons(shadow, (k) => shown.push(k));
  assert.equal(asked, ".list .card[data-card]:not(.ev-card), .list .could-cite .card[data-card]", "claim and note cards, and the could-cite cards: never the evidence ideas");
  assert.match(quote.html, /^<div class="row"><button class="act" data-show-where="h9" title="Scroll the page to this sentence">Show me where<\/button><\/div>$/);
  assert.deepEqual(card.added, [], "not at the card's foot, under its sources");
});

test("wired: a could-cite card is a sentence of the doc, so its key is the one Show me where finds", () => {
  assert.match(SRC, /<div class="card ev-card" data-card="\$\{seg\.hash\}">\n\s+<div class="top"><span class="ctitle">\$\{esc\(LOOKUP_COPY\.backed\)\}/);
  assert.match(SRC, /return `<div class="evidence could-cite">\$\{head\}/);
  assert.match(SRC, /const seg = segments\.find\(\(s\) => s\.hash === key\);\n\s+if \(seg\) return \{ text: seg\.text/, "Docs' showWhereTarget: by the sentence's hash");
});

test("a sentence that could not be found says so on its own card only", () => {
  const { X } = world();
  const a = fakeCard("h1"), b = fakeCard("h2");
  X.showWhereButtons(fakeShadow([a, b]), () => {}, "h2");
  assert.match(a.added[0], />Show me where</);
  assert.match(b.added[0], />Scroll a little, then try again</, "what to do, not that it failed (owner, 2026-12-17)");
});

test("wired: both modes hold their render for a press, add the button, and it never asks for a sign-in", () => {
  assert.match(SRC, /shadow\.__press = pressGuard\(shadow\);\n\s+return \{ host, shadow, root \};/);
  assert.equal(SRC.split("if (shadow.__press?.defer(render)) return;").length - 1, 2, "Docs' render and the field's");
  assert.match(SRC, /function render\(\) \{\n\s+if \(orphaned\) \{ root\.innerHTML = orphanPillHtml\(\); return; \}\n\s+if \(shadow\.__press\?\.defer\(render\)\) return;/, "before Docs' render draws the panel (the orphan line is other tests' anchor)");
  // 2.21.93: only on a card with a place in the text ("No Works Cited" quotes nothing).
  assert.equal(SRC.split("showWhereButtons(shadow, showWhere, showWhereMissed, typeof showWhereTarget === \"function\" ? (k) => Boolean(showWhereTarget(k)) : null);").length - 1, 2);
  assert.match(SRC, /const SIGNED_OUT_OK = "\[data-show-where\],/, "it looks, it changes nothing");
});

test("in a Doc it moves the view only: never the caret, the selection, an edit or a model call", () => {
  const body = between("    let showWhereSeq = 0, showWhereMissed = null;", "    function decorateCard(card, sourcesFor) {");
  assert.doesNotMatch(body, /docsEdit\(|runDocEdit|setSelection|fetchSources|api\(|postMessage/);
  assert.match(body, /ed\.scrollTop = Math\.max\(0, base \+ k \* ed\.clientHeight\);/, "to about where its place in the text says, then either side");
  assert.match(body, /if \(my !== showWhereSeq\) return;/, "a later press wins");
  assert.match(body, /MARK_COLORS\[lastVerdictByHash\.get\(key\)\] \?\? "#9a9ba1"/, "the wash is the finding's own colour");
});
