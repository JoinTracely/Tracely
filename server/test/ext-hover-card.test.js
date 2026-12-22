/* The hover card keeps its size and its place (extension 2.21.34). Owner,
 * 2026-10-09: "its glitchy in the fact that the underline overlay compacts
 * when it is under the screen … when I hover over underline and go to click
 * the action button such as delete this, it jumps around."
 *
 * The card was measured AFTER its own height cap: near the bottom of the
 * screen it was squeezed to the room below its line, then judged by the
 * squeezed size — so it stayed squeezed, or flipped above and back as its
 * content changed, moving away from a pointer on its way to a button. Run
 * here: Docs mode's own placement, over a card whose list shrinks when the
 * card is capped (as .docmark-scroll does). */
import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { sliceBetween } from "./helpers/anchors.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SRC = readFileSync(path.join(HERE, "..", "..", "extension", "content.js"), "utf8");

function load({ panel = null } = {}) {
  const card = {
    natural: 300, style: {},
    get offsetHeight() { const cap = parseFloat(this.style.maxHeight); return Math.min(this.natural, Number.isFinite(cap) ? cap : Infinity); },
    get clientHeight() { return this.offsetHeight - 4; },
    get scrollHeight() { return this.clientHeight; }, // the list shrinks; the card itself never overflows
    // Its row of buttons (dmActions) when asked for it; otherwise the list.
    querySelectorAll: (sel) => (sel.includes("data-dm-actions") ? [actions] : [list]),
  };
  // The list that scrolls: whatever the cap hides is in it.
  const list = { style: { overflowY: "auto" }, get clientHeight() { return 100; }, get scrollHeight() { return 100 + (card.natural - card.offsetHeight); } };
  const actions = { style: {} };
  const tail = { style: {}, remove() {} };
  const pop = { style: {}, querySelector: () => tail, appendChild() {}, insertBefore() {}, addEventListener() {} };
  // The widget's open panel, where a test puts one (openPanelRect reads the page's #tracely-host).
  const document = panel ? { getElementById: (id) => (id === "tracely-host" ? { shadowRoot: { querySelector: (q) => (q === ".panel" ? { getBoundingClientRect: () => panel } : null) } } : null) } : undefined;
  const ctx = vm.createContext({ innerWidth: 1200, innerHeight: 800, document });
  const X = vm.runInContext(`
    ${sliceBetween(SRC, "    const POP_WIDTH = 320", "\n")}
    ${sliceBetween(SRC, "    const MIN_CARD =", "\n")}
    let popEl = null, popCard = null, popAbove = false, popWidth = POP_WIDTH;
    const DM = { surface: "#fff" };
    let popStepShown = "s|problem|"; const popSteps = new Map();
    const dmTail = () => ({ style: {}, remove() {} });
    ${sliceBetween(SRC, "    let popSide = null;", "    /* Follow loop")}
    ({ place: (r) => placeDocsPopover(r), open: (el, c) => { popEl = el; popCard = c; popSide = null; popHeld = false; popAbove = false; popPlanned = false; },
       repaint: () => { popPlanned = false; }, // what paintPop does when the card's content changes
       side: () => popSide, hold: (v) => { popHeld = v; } })`, ctx);
  return { X, card, pop, actions };
}
const line = (top) => ({ left: 300, top, bottom: top + 4, centerX: 400 });
const topOf = (pop) => parseFloat(pop.style.top);

test("near the bottom of the screen the card goes above at its full size — never squeezed below", () => {
  const { X, card, pop } = load();
  card.natural = 400;
  X.open(pop, card);
  X.place(line(600)); // 178px below the line, 582 above
  assert.equal(X.side(), "above");
  assert.equal(card.style.maxHeight, "", "not capped: it fits");
  assert.equal(card.offsetHeight, 400);
  assert.equal(topOf(pop), 600 - 10 - 400 - 8, "its bottom (with the tail) just above the line");
  // The owner's bug, measured on main before this change: a tall card (a list of
  // sources) near the bottom first drew squeezed to 180px BELOW the line
  // (top 614px), then jumped above (top 8px) on the next frame.
  const t = load();
  t.card.natural = 600;
  t.X.open(t.pop, t.card);
  const frames = [];
  for (let i = 0; i < 4; i++) { t.X.place(line(600)); frames.push(`${topOf(t.pop)}:${t.card.offsetHeight}`); }
  // Since 2.21.86 (owner, 2026-12-14: "make the overlay as large as it needs to be"):
  // whole, from the first frame, moved down over its own line by the 26px it lacks.
  assert.deepEqual(frames, ["8:600", "8:600", "8:600", "8:600"], "above, whole, from the first frame");
  assert.equal(t.card.style.maxHeight, "", "never capped while the window can show it");
  assert.equal(t.pop.querySelector().style.visibility, "hidden", "over its line, the tail points at nothing");
});

test("it keeps its place frame after frame, and while the pointer is on it — whatever its content does", () => {
  const { X, card, pop } = load();
  card.natural = 400;
  X.open(pop, card);
  const tops = [];
  for (let i = 0; i < 6; i++) { X.place(line(600)); tops.push(topOf(pop)); }
  assert.equal(new Set(tops).size, 1, `no jump: ${tops}`);
  // The pointer reaches the card; its content grows past the room above (a button's note, a list).
  X.hold(true);
  card.natural = 700;
  X.repaint();
  X.place(line(600));
  assert.equal(X.side(), "above", "it does not flip out from under the pointer");
  assert.equal(card.style.maxHeight, "", "whole, not capped (2.21.86): no list to scroll");
  assert.equal(topOf(pop), 8, "it grows down over its line by what the room above lacks, so the part under the pointer is still the card");
  // Back to its size: uncapped again, still above.
  card.natural = 400;
  X.repaint();
  X.place(line(600));
  assert.equal(card.style.maxHeight, "");
  assert.equal(X.side(), "above");
});

test("below when it fits there; the roomier side, over its line, when it fits on neither; capped only past the window", () => {
  const { X, card, pop } = load();
  card.natural = 300;
  X.open(pop, card);
  X.place(line(100));
  assert.equal(X.side(), "below");
  assert.equal(topOf(pop), 100 + 4 + 10);
  const b = load();
  b.card.natural = 900; // taller than either side of a line mid-screen
  b.X.open(b.pop, b.card);
  b.X.place(line(420)); // 358 below, 402 above
  assert.equal(b.X.side(), "above");
  assert.equal(b.card.style.maxHeight, `${800 - 16 - 8}px`, "taller than the window: the window's height, less its margins and the tail");
  assert.equal(topOf(b.pop), 8, "from the top of the window down, over its line");
  // Taller than the room above but not than the window: whole (2.21.86).
  const e = load();
  e.card.natural = 500;
  e.X.open(e.pop, e.card);
  e.X.place(line(420));
  assert.equal(e.X.side(), "above");
  assert.equal(e.card.style.maxHeight, "");
  assert.equal(topOf(e.pop), 8);
  // Repainted (new content) and no longer fitting where it is, it changes side then — never on a scroll.
  const c = load();
  c.card.natural = 300;
  c.X.open(c.pop, c.card);
  c.X.place(line(100));
  c.X.place(line(560)); // scrolled: 222 below now
  assert.equal(c.X.side(), "below", "a scroll carries it; it does not flip");
  c.X.repaint();
  c.X.place(line(560));
  assert.equal(c.X.side(), "below", "a repaint with nothing new in it moves nothing (2.21.116)");
  c.card.natural = 330;
  c.X.repaint();
  c.X.place(line(560));
  assert.equal(c.X.side(), "above", "its content changed and it does not fit below: now it moves");
});

test("one piece: a scroll carries the card with its line, half out of view included — no flip, no squeeze, no pinning", () => {
  // Owner, 2026-10-09: "make the whole overlay move as one piece … so when I scroll it to be half out of frame it moves accordingly".
  const { X, card, pop } = load();
  card.natural = 300;
  X.open(pop, card);
  const at = [];
  for (const y of [400, 300, 150, 40, -60]) { X.place(line(y)); at.push(`${topOf(pop)}:${card.offsetHeight}:${card.style.maxHeight || "-"}`); }
  assert.deepEqual(at, ["414:300:-", "314:300:-", "164:300:-", "54:300:-", "-46:300:-"], "it follows the line up and off the top, its size unchanged");
  assert.equal(X.side(), "below");
  const d = load();
  d.card.natural = 300;
  d.X.open(d.pop, d.card);
  for (const y of [300, 500, 700, 780]) d.X.place(line(y));
  assert.equal(topOf(d.pop), 780 + 4 + 10, "and down past the bottom");
  assert.equal(d.card.style.maxHeight, "", "never squeezed on the way");
});

/* Owner, 2026-10-23: "Tracely overlay sometimes cuts out on the bottom when I
 * click suggest fix". The click is made with the pointer on the card, so it
 * keeps its side (held) while its content grows. It was capped to the room
 * left, and the card's overflow: hidden cut off whatever did not fit, buttons
 * included: only a list of sources had a scroll region of its own. */
test("held while Suggest fix grows it: it keeps its side and grows over its line, whole, its buttons in view", () => {
  const { X, card, pop, actions } = load();
  card.natural = 150;
  X.open(pop, card);
  X.place(line(560)); // 218px below the line: it opens below
  assert.equal(X.side(), "below");
  const top = topOf(pop);
  X.hold(true);
  card.natural = 420; // the fix step: taller than the room below
  X.repaint();
  X.place(line(560));
  assert.equal(X.side(), "below", "it does not move out from under the pointer");
  // Since 2.21.86 (owner, 2026-12-14: "sometimes on different devices I have to scroll on the
  // overlay to see all the sources"): up over its line by the 210px the room below lacks.
  assert.equal(card.style.maxHeight, "", "whole: nothing to scroll");
  assert.equal(card.style.overflowY, "hidden");
  assert.equal(topOf(pop), top - (420 - 210), "moved up by exactly what it lacked");
  assert.equal(topOf(pop) + 420, 800 - 8 - 8, "its bottom, buttons included, at the window's edge less the margin");
  assert.ok(topOf(pop) <= top && topOf(pop) + 420 >= top + 150, "it still covers where it was, so the pointer is still on it");
  // Taller than the window: capped there, and then the card scrolls with its buttons kept in view.
  card.natural = 1200;
  X.repaint();
  X.place(line(560));
  assert.equal(card.style.maxHeight, `${800 - 16 - 8}px`);
  assert.equal(card.style.overflowY, "auto", "capped, the card scrolls: nothing is out of reach");
  assert.equal(actions.style.position, "sticky", "its buttons stay at the bottom while the rest scrolls");
  assert.equal(actions.style.background, "#fff", "over the text scrolling under them");
  // Back to a size that fits: no cap, no scroll, the buttons in the flow again.
  card.natural = 150;
  X.repaint();
  X.place(line(560));
  assert.equal(card.style.maxHeight, "");
  assert.equal(card.style.overflowY, "hidden");
  assert.equal(actions.style.position, "");
});

test("held, but its side can no longer show even a short card: it moves once, to the side with room", () => {
  const { X, card, pop } = load();
  card.natural = 60;
  X.open(pop, card);
  X.place(line(700)); // 78px below the line: a one-line card fits there
  assert.equal(X.side(), "below");
  X.hold(true);
  card.natural = 420;
  X.repaint();
  X.place(line(700));
  assert.equal(X.side(), "above", "70px is less than a card's minimum: staying would push its buttons off the screen");
  assert.equal(card.style.maxHeight, "", "above, it fits whole");
  // A scroll never moves it: only new content does.
  X.place(line(690));
  assert.equal(X.side(), "above");
});

test("a row of buttons wraps instead of being cut off at the card's edge", () => {
  // Owner, 2026-10-09: "Apply revision · Back · Explain in depth PRO" was clipped on both sides.
  const made = [];
  const X = vm.runInContext(`
    ${sliceBetween(SRC, "    function dmActions(...kids) {", "    function dmBtn(")}
    ({ dmActions })`, vm.createContext({ el: (tag, style) => { const n = { tag, style: { ...style }, kids: [], appendChild(k) { this.kids.push(k); } }; made.push(n); return n; } }));
  const row = X.dmActions({ id: "apply" }, { id: "back" }, null, { id: "deep" });
  assert.equal(row.style.flexWrap, "wrap");
  assert.equal(row.style.display, "flex");
  assert.deepEqual(row.kids.map((k) => k.id), ["apply", "back", "deep"], "an absent control leaves no gap");
});

test("wired: a new card starts with no side; the pointer on the card holds it", () => {
  assert.match(SRC, /popAbove = false;\n\s+popSide = null;\n\s+popHeld = false;/);
  assert.match(SRC, /popEl\.addEventListener\("pointerenter", \(\) => \{ popHeld = true; \}\);/);
  assert.match(SRC, /popEl\.addEventListener\("pointerleave", \(e\) => \{ popHeld = false; hoverPt = \{ x: e\.clientX, y: e\.clientY \}; hoverHit\(\); \}\);/);
  assert.ok(!/const cardH = popCard\.offsetHeight;/.test(SRC), "never the capped height");
  assert.match(SRC, /popPlanned = false; \/\/ new content: its side and size are decided again/, "a repaint plans it again; a scroll never does");
  assert.ok(!/topPx = `\$\{Math\.max\(4, top\)\}px`/.test(SRC), "never pinned to the screen's edge");
  const follow = sliceBetween(SRC, "    function popFollowFrame() {", "    /* ── open / paint");
  assert.match(follow, /popLastTop = r\.top;\n\s+placeDocsPopover\(/, "placed with its line even when the line is out of view");
  assert.match(follow, /if \(!clip \|\| \(pb\.bottom > clip\.top \+ 8 && pb\.top < clip\.bottom - 8\)\) \{/, "lost only once the card itself has left the view");
});

test("motion: calm — a fade on open, a cross-fade between cards, fades while a close waits, nothing bounces", () => {
  // Owner, 2026-10-09: "Also add animations for the overlay popups" — then "still keep jumping around":
  // 2.21.36's spring (an overshoot), 8px slide, scale and drift added motion to every open and swap.
  // Since the motion PR (Figma "Tracely motion", section 8, approved 2026-12-16) the 4px rise is gone too:
  // the card only fades in, and its mark nods once.
  assert.match(SRC, /const POP_SPRING = POP_EASE;/, "no overshoot anywhere");
  assert.match(SRC, /const anim = el\.animate\(\n\s+\[\{ opacity: 0 \}, \{ opacity: 1 \}\],\n\s+\{ duration: switching \? 100 : 160, easing: POP_EASE \},/);
  assert.ok(!/translateY\(\$\{popAbove/.test(SRC), "the card itself never moves in");
  const motion = SRC.slice(SRC.indexOf("    function animatePopoverIn(el, switching) {"), SRC.indexOf("    function hideDocsPopover({ instant = false } = {}) {"));
  assert.ok(motion.length > 500 && !/scale\(/.test(motion), "no scaling in or out");
  assert.match(SRC, /if \(!switching\) stepIn\(popCard, 40\);/, "its rows fade in after it");
  assert.match(SRC, /const a = row\.animate\(\[\{ opacity: 0 \}, \{ opacity: 1 \}\]/, "a fade, no slide");
  assert.match(SRC, /if \(popStepShown !== null && popStepShown !== stepNow\) Promise\.resolve\(\)\.then\(\(\) => stepIn\(popCard\)\);/, "and again when what it shows changes — never on a repaint of the same");
  // Leaving: opacity only — it does not move while it waits.
  assert.match(SRC, /popEl\.style\.transition = on \? `opacity \$\{ms\}ms cubic-bezier\(0\.4, 0, 1, 1\)` : "opacity 150ms ease-out";\n\s+popEl\.style\.opacity = on \? "0\.35" : "";\n/);
  assert.ok(!/popEl\.style\.translate/.test(SRC));
  assert.match(SRC, /\[\{ opacity: from \}, \{ opacity: 0 \}\],/, "and goes with a fade");
  assert.match(SRC, /const from = Math\.min\(1, Number\(getComputedStyle\(el\)\.opacity\) \|\| 1\);/, "it leaves from where the fade got to, not from full");
  // Reduced motion: no movement at all, only the dimming that says it is leaving.
  assert.match(SRC, /if \(reducedMotion\(\)\) \{ popEl\.style\.opacity = on \? "0\.6" : ""; return; \}/);
  assert.match(SRC, /function stepIn\(card, delay = 0\) \{\n\s+if \(!card \|\| reducedMotion\(\)\) return;/);
  // The suggestions in the margin slide in once each — 6px, inside the 8 they keep from the document's edge (2026-10-16) —
  // and the notes above the launcher rise in once.
  assert.match(SRC, /if \(!fixCardsShown\.has\(it\.key\)\) \{\n\s+fixCardsShown\.add\(it\.key\);\n(?:\s+\/\/[^\n]*\n)?\s+if \(!reducedMotion\(\) && typeof card\.animate === "function"\) card\.animate\(\[\{ opacity: 0, translate: "6px 0" \}/);
  assert.match(SRC, /\.ready-ping\.enter \{ animation: tracely-ping-in 200ms cubic-bezier\(0\.2, 0\.8, 0\.2, 1\)/);
  assert.match(SRC, /@media \(prefers-reduced-motion: reduce\) \{ \.ready-ping\.enter \{ animation: none; \} \}/);
});

// 2.21.93, the audit after "when we click delete this copy, nothing happens": the open
// panel stacks above the hover card, so a card opened under it hid its buttons.
test("with the panel open, the card opens beside it, never under it", () => {
  const panel = { left: 740, right: 1180, top: 120, bottom: 760, width: 440, height: 640 };
  const { X, card, pop } = load({ panel });
  card.natural = 300;
  X.open(pop, card);
  X.place({ left: 600, top: 300, bottom: 304, centerX: 820 }); // a line that runs on under the panel
  const left = parseFloat(pop.style.left);
  assert.ok(left + 320 <= panel.left, `the card (${left}..${left + 320}) ends before the panel at ${panel.left}`);
  const closed = load();
  closed.card.natural = 300;
  closed.X.open(closed.pop, closed.card);
  closed.X.place({ left: 600, top: 300, bottom: 304, centerX: 820 });
  assert.ok(parseFloat(closed.pop.style.left) + 320 > panel.left, "with the panel closed it hangs from the pointer as before");
});
