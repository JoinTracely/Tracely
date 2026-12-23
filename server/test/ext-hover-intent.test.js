/* The Docs card stops jumping between underlines (content.js hoverIntent,
 * inSafeTriangle). Owner, 2026-10-06: "right now it jumps too much when there
 * are underlines everywhere … maybe do the triangle method where it ignores
 * everything within a triangle of the mouse and the button on the overlay."
 * A card opened the instant the pointer crossed any underline, and the way
 * down to a card's buttons crossed other sentences' underlines, each of which
 * swapped the card. And the marks themselves: new ones draw in, removed ones
 * fade, the hovered sentence lights up — never on a redraw of marks already
 * on the page, which is the flicker fixed in 2.21.16. */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SRC = readFileSync(path.join(HERE, "..", "..", "extension", "content.js"), "utf8");
const a = SRC.indexOf("  /* Hover intent for the Docs card.");
const b = SRC.indexOf("  function esc(s) {", a);
const X = vm.runInContext(`${SRC.slice(a, b)}
  ({ hoverIntent, inSafeTriangle, isFreshMark, popHangX, lineSpanOf, HOVER_OPEN_MS, HOVER_SWAP_MS, HOVER_REST_MS, HOVER_HIDE_MS, HOVER_TRI_MS })`, vm.createContext({}));

const open = { open: true, popHash: "A", onCard: false, onOwn: false, inTri: false, under: null };

test("a pass across the page opens nothing: a card waits for the pointer to stay", () => {
  assert.ok(a > 0 && b > a, "content.js: the hover helpers moved");
  assert.deepEqual({ ...X.hoverIntent({ open: false, under: "A" }) }, { act: "open", hash: "A", ms: X.HOVER_OPEN_MS });
  assert.equal(X.hoverIntent({ open: false, under: null }).act, "none");
  // Snappy, like Grammarly (owner, 2026-10-09): under a tenth of a second, still past a fly-over.
  // Owner, 2026-10-09: "still keep jumping around" — at 70 ms a pointer crossing a paragraph popped cards.
  assert.ok(X.HOVER_OPEN_MS >= 120 && X.HOVER_OPEN_MS <= 250, "long enough that a pass across the page opens nothing, short enough to feel immediate");
});

test("on the way to the card, other underlines are ignored — unless the pointer stops on one", () => {
  // Stopped in the triangle over empty page, it closes: a still pointer always resolves. But not at
  // once (owner, 2026-12-14: "drag my cursor onto the overlay, it clips away"): a 0.45 s pause on the
  // way closed it at 300 ms.
  assert.deepEqual({ ...X.hoverIntent({ ...open, inTri: true }) }, { act: "hide", ms: X.HOVER_TRI_MS, rest: true });
  assert.ok(X.HOVER_TRI_MS >= 1000 && X.HOVER_TRI_MS <= 2000, `a pause on the way keeps the card: ${X.HOVER_TRI_MS}`);
  const d = X.hoverIntent({ ...open, inTri: true, under: "B" });
  assert.equal(d.act, "swap");
  assert.equal(d.rest, true, "inside the triangle a swap needs the pointer to REST");
  assert.equal(d.ms, X.HOVER_REST_MS);
  assert.ok(X.HOVER_REST_MS > X.HOVER_SWAP_MS);
});

test("on the card or its own sentence the card stays; elsewhere another mark takes over, empty page closes it", () => {
  assert.equal(X.hoverIntent({ ...open, onCard: true, under: "B" }).act, "stay");
  assert.equal(X.hoverIntent({ ...open, onOwn: true, under: "B" }).act, "stay");
  // Snappy (owner, 2026-10-09: "make it as snappy and just like grammarly"): another underline takes
  // over at once, and empty page closes the card at once — no waiting for the pointer to stop.
  assert.deepEqual({ ...X.hoverIntent({ ...open, under: "B" }) }, { act: "swap", hash: "B", ms: X.HOVER_SWAP_MS });
  assert.deepEqual({ ...X.hoverIntent(open) }, { act: "hide", ms: X.HOVER_HIDE_MS });
  assert.ok(X.HOVER_SWAP_MS > X.HOVER_OPEN_MS && X.HOVER_SWAP_MS <= 260, "another underline takes over once the pointer settles on it, not as it passes");
  // The sweet spot (owner, 2026-10-09: "when I go off of it it goes away but not so fast that I cant go
  // back if I suddenly change my mind"): 2.21.35 closed in 140 ms. Long enough to come back, short of a wait.
  assert.ok(X.HOVER_HIDE_MS >= 300 && X.HOVER_HIDE_MS <= 450, `off the card it waits a moment: ${X.HOVER_HIDE_MS}`);
  assert.ok(X.HOVER_REST_MS > X.HOVER_SWAP_MS && X.HOVER_REST_MS <= X.HOVER_HIDE_MS, "a rest in the triangle is no longer than that");
  assert.equal(X.hoverIntent({ ...open, under: "A" }).act, "hide", "its own hash is never a swap");
});

test("it never stays by itself: off the card and off its underline, every state ends in a timer", () => {
  // Owner, 2026-10-09: "when I stop hovering over underline, sometimes it stays". 2.21.34 held the
  // card while the pointer got closer to it, and a hover decision only ran on a mouse move: a pointer
  // that stopped while held left the card up for good (5 s and counting on a Docs stand-in).
  for (const inTri of [false, true]) for (const under of [null, "A", "B"]) for (const approaching of [false, true]) {
    const d = X.hoverIntent({ ...open, inTri, under, approaching, near: true });
    assert.notEqual(d.act, "stay", JSON.stringify({ inTri, under, approaching }));
    assert.ok(d.ms > 0, "a timer");
  }
});

test("the safe zone runs from the pointer to the card, far corners included", () => {
  const card = { left: 100, right: 420, top: 300, bottom: 500 };
  const apex = { x: 150, y: 200 };
  // Card below: straight down, and diagonally toward the far corner.
  assert.equal(X.inSafeTriangle(apex, card, 150, 250), true);
  assert.equal(X.inSafeTriangle(apex, card, 280, 290), true);
  assert.equal(X.inSafeTriangle(apex, card, 152, 201), true, "the first pixel of a move is inside");
  // Away from the card: sideways, back up, or out past its edge.
  assert.equal(X.inSafeTriangle(apex, card, 60, 250), false);
  assert.equal(X.inSafeTriangle(apex, card, 150, 180), false);
  assert.equal(X.inSafeTriangle(apex, card, 470, 290), false);
  // From the end of a long line, the card sits just under it: heading for
  // the card's side is on the way; heading straight down past it is not.
  const near = { left: 13, right: 327, top: 74, bottom: 239 };
  const end = { x: 449, y: 63 };
  assert.equal(X.inSafeTriangle(end, near, 424, 79), true, "measured in the harness: this point swapped cards before");
  assert.equal(X.inSafeTriangle(end, near, 360, 140), true);
  assert.equal(X.inSafeTriangle(end, near, 449, 150), false);
  // Card above its sentence.
  const up = { left: 100, right: 420, top: 0, bottom: 150 };
  assert.equal(X.inSafeTriangle(apex, up, 200, 170), true);
  assert.equal(X.inSafeTriangle(apex, up, 200, 230), false);
  assert.equal(X.inSafeTriangle(null, card, 150, 250), false, "no apex, no zone");
});

test("only a mark new on the page animates — not a redraw, not a sentence being typed in", () => {
  const seen = [{ hash: "A", color: "#d93636", x0: 100, x1: 400, y: 1000 }];
  assert.equal(X.isFreshMark(seen, { hash: "A", color: "#d93636", x0: 100, x1: 400, y: 1600 }), false, "same sentence, scrolled");
  assert.equal(X.isFreshMark(seen, { hash: "A2", color: "#d93636", x0: 100, x1: 410, y: 1002 }), false, "re-hashed by an edit, same spot");
  assert.equal(X.isFreshMark(seen, { hash: "B", color: "#ffb800", x0: 100, x1: 400, y: 1000 }), true, "a new finding on that spot");
  assert.equal(X.isFreshMark(seen, { hash: "C", color: "#d93636", x0: 100, x1: 400, y: 1040 }), true, "another line");
  assert.equal(X.isFreshMark([], { hash: "A", color: "#d93636", x0: 0, x1: 1, y: 0 }), true);
});

test("wired: one hover path, through the intent; motion only via the helpers", () => {
  const hov = SRC.slice(SRC.indexOf("    function hoverHit() {"), SRC.indexOf("    // Scroll/wheel fire at frame rate"));
  assert.match(hov, /const d = hoverIntent\(st\);/);
  assert.match(hov, /if \(again\.act === d\.act && again\.hash === d\.hash\) runHoverDecision\(again, now\);\n(?:\s*\/\/.*\n)?\s+else \{\n\s+if \(pending\.act === "hide" && !pending\.rest\) popLeaving\(false\);\n\s+hoverHit\(\);/, "a decision runs only if it still holds when its timer fires — and else the pointer is judged again, move or no move");
  // While a close waits the card fades, and comes straight back when the pointer does.
  assert.match(hov, /if \(d\.act === "hide" && !d\.rest\) popLeaving\(true, d\.ms\);/);
  assert.match(SRC, /function clearHoverPending\(\) \{\n\s+if \(!hoverPending\) return;\n\s+clearTimeout\(hoverPending\.timer\);\n\s+if \(hoverPending\.act === "hide" && !hoverPending\.rest\) popLeaving\(false\);/);
  // A throw can never leave a card up; moves are heard before the page can stop them.
  assert.match(hov, /try \{ hoverDecide\(\); \} catch \(err\)/);
  assert.match(hov, /window\.addEventListener\("mousemove", onHoverMove, \{ passive: true, capture: true \}\);\n\s+window\.addEventListener\("pointermove", onHoverMove, \{ passive: true, capture: true \}\);/);
  assert.match(SRC, /popEl\.addEventListener\("pointerleave", \(e\) => \{ popHeld = false; hoverPt = \{ x: e\.clientX, y: e\.clientY \}; hoverHit\(\); \}\);/, "leaving the card is heard even if no move follows");
  assert.match(hov, /hoverPending\.rest === Boolean\(d\.rest\)/, "a wait for a rest is not a wait for a blink");
  assert.match(hov, /window\.addEventListener\("mouseout", \(e\) => \{\n\s+if \(e\.relatedTarget\) return;\n\s+hoverPt = \{ x: -1e4, y: -1e4 \};\n\s+hoverHit\(\);/, "out of the window: the card closes, no move needed");
  assert.match(SRC, /const markActive = \(e\) => \{ lastTextChangeAt = Date\.now\(\); if \(e\?\.type === "keydown"\) \{ typingClosesCard\(e\); if \(endsSentence\(e\)\) sentenceDone\(\); \} \};/, "typing closes the card, as Grammarly's does");
  assert.ok(!/approaching|HOVER_NEAR_PX|hoverPrev/.test(SRC.replace(/\/\*[\s\S]*?\*\//g, "")), "nothing holds the card on the pointer's direction any more");
  // Hung from the START of its line — the same place every time — unless the pointer is past the card's reach (popHangX).
  assert.match(SRC, /const hit = \{ \.\.\.st\.hit, centerX: popHangX\(st\.hit, hoverPt\.x, POP_LINE_IN, \(st\.bar\.flow \? POP_WIDTH_FLOW : POP_WIDTH\) - 2 \* POP_CARET\) \};/);
  // A 1px change in its line's measured box is not a move.
  assert.match(SRC, /const moved = \(now, want\) => now === "" \|\| Math\.abs\(\(parseFloat\(now\) \|\| 0\) - want\) >= 1\.5;/);
  assert.match(SRC, /const idealLeft = cx - POP_CARET;/);
  assert.match(SRC, /popAnchorDx = Math\.max\(0, \(rect\.centerX \?\? rect\.left \+ POP_CARET\) - rect\.left\);/);
  assert.match(SRC, /const ln = markLine\(popAnchor, r\);\n\s+popLastTop = r\.top;\n\s+placeDocsPopover\(\{ left: ln\.left, top: r\.top, bottom: r\.bottom, size: popAnchor\.size, centerX: ln\.left \+ Math\.min\(popAnchorDx, ln\.right - ln\.left\) \}\);\n\s+const pb = popEl\.getBoundingClientRect\(\);/, "it follows its LINE from the same spot, whichever piece holds it");
  assert.match(SRC, /if \(\(popEl && popPinned\) \|\| \(bar && overTracelyUi\(x, y\)\)\) bar = null;/, "the panel covers the underlines under it");
  assert.ok(!/showDocsPopover|showFlowPopover/.test(hov.slice(0, hov.indexOf("window.addEventListener"))), "nothing opens a card except runHoverDecision");
  assert.match(SRC, /inTri = inSafeTriangle\(popApex, \(popCard \?\? popEl\)\.getBoundingClientRect\(\), x, y\);/);
  assert.match(SRC, /settleDocsMotion\(leaving, recentBefore\);\n\s+paintDocsActive\(\);/);
  assert.match(SRC, /document\.querySelectorAll\("\[data-tracely-bar\]:not\(\[data-tracely-leaving\]\)"\)/, "a fading bar is not swept mid-fade");
  // Reduced motion: nothing draws in, nothing fades out.
  assert.match(SRC, /function drawMarkIn\(el, delay\) \{\n\s+if \(typeof el\.animate !== "function" \|\| markReducedMotion\(\)\) return;/);
  assert.match(SRC, /if \(!r \|\| replaced \|\| markReducedMotion\(\)/);
});

test("the card opens under the pointer: from its line's start when the pointer is near it, else just far enough right", () => {
  // Owner, 2026-12-14: "when I hover over a underline, and drag my cursor onto the overlay, it clips away
  // from my cursor". On the stand-in the pointer was at x=901 on its line and the card at x=385-705.
  const line = { left: 400, right: 1100 };
  const reach = 320 - 2 * 40; // POP_WIDTH less the caret's inset on both sides
  for (const px of [400, 450, 600, 640]) assert.equal(X.popHangX(line, px, 24, reach), 424, `near the start (x=${px}): the same place every time`);
  for (const px of [700, 901, 1100]) {
    const cx = X.popHangX(line, px, 24, reach);
    const left = cx - 40, right = left + 320;
    assert.ok(px >= left + 40 && px <= right - 40, `x=${px} is over the card (${left}-${right}), with room on both sides`);
  }
  assert.equal(X.popHangX(line, 5000, 24, reach), 1100 - reach, "never past its line's end");
  assert.equal(X.popHangX({ left: 400, right: 420 }, 410, 24, reach), 410, "a short line: its middle");
});

test("a re-match keeps the highlight as it was: a lit wash is rebuilt lit, so it never fades in again", () => {
  // Owner, 2026-12-14: "make the highlight when I hover over unerline not flicker". Underlines are
  // re-matched every 900 ms; each rebuilt the wash at 0 and faded it back (three dips to 0 in 3 s on the stand-in).
  // (docsPanelHash: a card hovered in the panel washes its sentence too, since the motion PR.)
  assert.match(SRC, /wash\.style\.opacity = shade \|\| sb\.hash === popHash \|\| sb\.hash === docsHoverHash \|\| sb\.hash === docsPanelHash \? "1" : "0";/, "a line that doesn't fit is always shaded (ext-fit-check.test.js)");
  assert.match(SRC, /const on = !\(typeof tpOpen === "object" && tpOpen\) && \(b\.hash === popHash \|\| b\.hash === docsHoverHash \|\| b\.hash === docsPanelHash\);\n[\s\S]{0,420}?\n\s+const op = on \? "1" : "0";\n\s+if \(b\.wash\.style\.opacity !== op\) fadeWash\(b\.wash, op\);/, "and paintDocsActive fades only a change");
});

test("the card hangs from its line, not the piece under the pointer, so a re-match never moves it", () => {
  // Owner, 2026-12-21: "why is the overlay jumping again when I drag my mouse to click something on the
  // overlay?" Docs draws a line as several runs, so a sentence's line is several bars. The card hung from
  // the piece under the pointer; the underlines are rebuilt every second or so, the follow loop found its
  // anchor again as the line's FIRST piece, and the card moved by the distance between the two. On a
  // stand-in drawing lines in runs of three words, 4 of 5 paths to the card moved it (115 to 474 px) and
  // 2 closed it before the pointer arrived; with the fix, none moved.
  const line = [{ left: 200, right: 321, top: 356, bottom: 358.5 }, { left: 320, right: 422, top: 356, bottom: 358.5 },
    { left: 422, right: 556, top: 356, bottom: 358.5 }, { left: 674, right: 747, top: 356, bottom: 358.5 }, { left: 555, right: 675, top: 356, bottom: 358.5 }];
  const next = { left: 200, right: 386, top: 378, bottom: 380.5 }; // the sentence's next line
  const pieces = [...line, next];
  for (const at of line) {
    const span = X.lineSpanOf(pieces.filter((r) => r !== at), at);
    assert.deepEqual({ ...span }, { left: 200, right: 747, top: 356, bottom: 358.5 }, `held by ${at.left}-${at.right}: the whole line`);
  }
  // Where it hangs: the same from any piece, at open and after a re-match.
  const reach = 320 - 2 * 40;
  const hang = (at, px) => { const s = X.lineSpanOf(pieces.filter((r) => r !== at), at); return X.popHangX(s, px, 24, reach); };
  const opened = hang(line[3], 720); // opened over the 5th piece
  const dx = opened - 200; // popAnchorDx, from the line's start
  for (const at of line) {
    const s = X.lineSpanOf(pieces.filter((r) => r !== at), at);
    assert.equal(s.left + Math.min(dx, s.right - s.left), opened, `re-found by ${at.left}-${at.right}: not moved`);
  }
  assert.equal(hang(line[0], 230), hang(line[3], 230 + 0), "from the line's start, whichever piece is under the pointer");
  // Another line of the sentence, the same sentence apart on one line, and a lone piece stay their own.
  assert.deepEqual({ ...X.lineSpanOf(pieces, next) }, { left: 200, right: 386, top: 378, bottom: 380.5 });
  assert.deepEqual({ ...X.lineSpanOf([{ left: 600, right: 700, top: 356, bottom: 358.5 }], { left: 200, right: 300, top: 356, bottom: 358.5 }) }, { left: 200, right: 300, top: 356, bottom: 358.5 });
  assert.deepEqual({ ...X.lineSpanOf([], { left: 200, right: 300, top: 356, bottom: 358.5 }) }, { left: 200, right: 300, top: 356, bottom: 358.5 });
  // Wired: the hover's hit is the line's, and every placement reads the line (follow loop and requestPlace).
  assert.match(SRC, /if \(bar && hit\) \{ const ln = markLine\(bar, hit\); hit = \{ \.\.\.hit, left: ln\.left, right: ln\.right, centerX: \(ln\.left \+ ln\.right\) \/ 2 \}; \}\n\s+return \{ open: Boolean\(popEl\)/);
  assert.equal((SRC.match(/centerX: ln\.left \+ Math\.min\(popAnchorDx, ln\.right - ln\.left\) \}\);/g) ?? []).length, 2, "the follow loop and requestPlace");
  assert.ok(!/centerX: r\.left \+ Math\.min\(popAnchorDx, r\.width\)/.test(SRC), "nothing hangs it from a piece any more");
});

test("a shorter repaint under the pointer: the card is only as tall as what is in it, and the box it had keeps it open", () => {
  // A peer session's report (2026-12-21), beside the owner's "the overlay jumping again when I drag my mouse to
  // click something on the overlay": "Find the cited work" turned a 250px card into "Looking up the work you
  // cited", 156px. Its bottom rose 94px, the pointer on the button was below the card, and it closed 0.65 s
  // later. From 2.21.110 to 2.21.115 the card kept its height instead, which left empty space under a shorter
  // step (owner, 2026-12-21: "there are big white gaps in the overlay that buttons don't fill").
  const paint = SRC.slice(SRC.indexOf("    function paintPop() {"), SRC.indexOf("      const hash = popHash;\n      const stepNow"));
  assert.match(paint, /if \(popCard\.isConnected && popUnderPointer\(\)\) \{\n\s+const r = popEl\.getBoundingClientRect\(\);\n\s+if \(r\.height > 0\) popKeep = \{/, "the box it had, taken before the old content goes");
  assert.doesNotMatch(SRC, /popCard\.style\.minHeight/, "the card is never padded");
  // The pointer is on it: it entered it, or the last move was inside its box (a page that swallows pointerenter).
  const under = SRC.slice(SRC.indexOf("    function popUnderPointer() {"), SRC.indexOf("    function popNaturalHeight() {"));
  const on = (held, pt, box) => vm.runInContext(`${under} popUnderPointer()`, vm.createContext({ popHeld: held, hoverPt: pt, popKeep: null, popEl: { getBoundingClientRect: () => box } }));
  const box = { left: 502, right: 822, top: 290, bottom: 540 };
  assert.equal(on(true, { x: -1e4, y: -1e4 }, box), true);
  assert.equal(on(false, { x: 589, y: 505 }, box), true, "on Find the cited work");
  assert.equal(on(false, { x: 589, y: 560 }, box), false, "below it");
  // Shrunk to 156px under a pointer at y 505: still on it, by the box it had.
  const after = (pt) => vm.runInContext(`${under} popUnderPointer()`, vm.createContext({ popHeld: false, hoverPt: pt, popKeep: box, popEl: { getBoundingClientRect: () => ({ ...box, bottom: 446 }) } }));
  assert.equal(after({ x: 589, y: 505 }), true, "in the box it had");
  assert.equal(after({ x: 589, y: 560 }), false, "outside both");
  // The hover reads it the same way, and drops it once the pointer is on the card itself.
  assert.match(SRC, /if \(x >= pb\.left && x <= pb\.right && y >= pb\.top && y <= pb\.bottom\) popKeep = null;\n\s+else if \(!onCard && x >= popKeep\.left && x <= popKeep\.right && y >= popKeep\.top && y <= popKeep\.bottom\) onCard = true;/);
  assert.equal(vm.runInContext(`${under} popUnderPointer()`, vm.createContext({ popHeld: false, popEl: null, popKeep: null })), false, "no card, or before the hover is set up");
  // A new card starts without a hold: openPop makes a new popCard and paints it before it is on the page.
  assert.match(SRC, /popCard = el\("div", \{ display: "flex", flexDirection: "column", gap: "12px"/);
  assert.match(SRC, /paintPop\(\);\n\s+popEl\.style\.visibility = "hidden";\n\s+document\.documentElement\.appendChild\(popEl\);/, "painted before it is on the page, so isConnected is false and nothing is held");
});
