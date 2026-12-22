/**
 * The pill: a search the writer asked for goes on beside its line after the
 * pointer leaves its card (content.js notePill, pillState, syncPills). Owner,
 * 2026-12-21: "still searching, still open, kind of a minimized concise little
 * strip, like a little pill ... and it tells you when it's done". Figma
 * "Tracely extension UI", Proposals 2026-12-21, section A.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import { sliceBetween } from "./helpers/anchors.js";

const SRC = fs.readFileSync(new URL("../../extension/content.js", import.meta.url), "utf8");
const PILL = sliceBetween(SRC, "    const PILL_COPY = {", "    function pillEl(p) {");

function load() {
  const ctx = vm.createContext({ console, setTimeout: () => 0 });
  return vm.runInContext(`
    const segments = [{ hash: "h1", text: "Octopuses have nine arms." }, { hash: "h2", text: "Mars has three moons." }];
    let popEl = null, popHash = null, popAnchor = null, docsOn = true, quiet = false, docsPanelHash = null, readyPing = null;
    const popSteps = new Map(), replaceMap = new Map(), sourcesMap = new Map(), sourceFailures = new Map(), docsBars = [];
    const stepOf = (h) => popSteps.get(h) ?? { step: "problem" };
    const NOT_FOUND_COPY = { head: "Not found online" };
    const docQuiet = () => quiet, reducedMotion = () => true, paintDocsActive = () => {}, performance = { now: () => 0 };
    let frames = 0, renders = 0; const requestAnimationFrame = () => ++frames; const render = () => { renders++; };
    const painted = []; const paintPill = (p, st) => { p.mode = st.mode; p.el ??= { style: {}, remove() {} }; painted.push(p.key + ":" + st.long); };
    ${PILL}
    ({ pills, pillState, notePill, syncPills, clearPills, pillShowing, replaceMap, sourcesMap, sourceFailures, segments, painted, popSteps,
       open: (h, anchor = null) => { popEl = {}; popHash = h; popAnchor = anchor; }, close: () => { popEl = popHash = popAnchor = null; },
       off: () => { docsOn = false; }, quiet: () => { quiet = true; }, get readyPing() { return readyPing; }, get frames() { return frames; } })`
    .replace("${PILL}", () => PILL), ctx);
}

test("leaving a card whose fix is being found leaves a pill; leaving any other card leaves none", () => {
  const X = load();
  X.open("h1");
  assert.equal(X.notePill(), null, "nothing is searching");
  X.replaceMap.set("h1", { loading: true });
  const p = X.notePill();
  assert.equal(p.kind, "fix");
  assert.equal(X.notePill(), p, "one pill for one card, however often it is asked");
  X.close();
  X.syncPills();
  assert.deepEqual([...X.painted], ["h1:Finding a source to fix it"]);
  assert.equal(X.frames, 1, "and one frame loop places it");
});

test("a source search has a pill only when the writer asked for it", () => {
  const X = load();
  X.open("h1");
  X.sourcesMap.set("h1", { loading: true, live: { asked: false } });
  assert.equal(X.notePill(), null, "Tracely's own lookup stays quiet");
  X.sourcesMap.set("h1", { loading: true, live: { asked: true } });
  assert.equal(X.notePill().kind, "src");
});

test("it says what the search came to, and never more than that", () => {
  const X = load();
  const fix = { key: "h1", hash: "h1", kind: "fix" }, src = { key: "h1", hash: "h1", kind: "src" };
  const say = (p) => { const s = X.pillState(p); return s && [s.mode, s.long]; };
  X.replaceMap.set("h1", { loading: true, fixing: true });
  assert.deepEqual([...say(fix)], ["working", "Making the smallest fix"]);
  X.replaceMap.set("h1", { text: "Octopuses have eight arms.", src: { url: "https://noaa.gov/x" } });
  assert.deepEqual([...say(fix)], ["ready", "Fix ready"]);
  X.replaceMap.set("h1", { none: true });
  assert.deepEqual([...say(fix)], ["none", "No fix found"]);
  X.replaceMap.set("h1", { failed: "offline" });
  assert.deepEqual([...say(fix)], ["none", "Try again"], "a search that didn't finish never says there is no fix");
  X.replaceMap.delete("h1");
  assert.equal(say(fix), null, "fixed or forgotten: nothing left to say");
  X.sourcesMap.set("h1", { loading: false, list: [{ url: "a" }, { url: "b" }] });
  assert.deepEqual([...say(src)], ["ready", "2 sources ready"]);
  X.sourcesMap.set("h1", { loading: false, list: [] });
  assert.deepEqual([...say(src)], ["none", "Not found online"]);
  X.sourcesMap.set("h1", { loading: false, list: [{ url: "a" }], citedUrl: "a" });
  assert.equal(say(src), null, "cited: done");
  X.segments.length = 0;
  X.replaceMap.set("h1", { loading: true });
  assert.equal(say(fix), null, "its sentence was edited away");
});

test("it goes once its answer has been seen, and stays through anything else", () => {
  const X = load();
  X.open("h1");
  X.replaceMap.set("h1", { loading: true });
  const p = X.notePill();
  X.close();
  X.syncPills();
  X.open("h2"); // another card
  X.syncPills();
  assert.equal(X.pills.size, 1);
  X.open("h1"); // its own underline, still searching: the card shows the search, and leaving it brings the pill back
  X.syncPills();
  assert.equal(p.el, null);
  assert.equal(X.pills.size, 1);
  X.close();
  X.replaceMap.set("h1", { text: "fixed", src: { url: "u" } });
  X.syncPills();
  assert.equal(p.mode, "ready");
  X.open("h1", { pill: p }); // pressed: the card hangs from it
  X.syncPills();
  assert.equal(X.pills.size, 1, "still there while its card is open");
  X.close();
  X.syncPills();
  assert.equal(X.pills.size, 0);
});

test("a fix found with its line out of view is said over Tracely's button, once", () => {
  const X = load();
  X.open("h1");
  X.replaceMap.set("h1", { loading: true });
  const p = X.notePill();
  X.close();
  X.syncPills();
  p.shown = false;
  X.replaceMap.set("h1", { text: "fixed", src: { url: "u" } });
  X.syncPills();
  assert.equal(X.readyPing.what, "Fix ready");
  assert.equal(X.readyPing.hash, "h1");
});

test("Tracely off, or paused, takes the pills with it", () => {
  for (const how of ["off", "quiet"]) {
    const X = load();
    X.open("h1");
    X.replaceMap.set("h1", { loading: true });
    X.notePill();
    X.close();
    X[how]();
    X.syncPills();
    assert.equal(X.pills.size, 0, how);
  }
});

test("wiring: closing a card, each search event, and the pointer's rules all know the pill", () => {
  assert.match(SRC, /const pill = popEl && typeof notePill === "function" \? notePill\(\) : null;/);
  assert.match(SRC, /function forgetPopStep\(\) \{\n\s+if \(!popHash\) return;\n\s+if \(typeof notePill === "function"\) notePill\(\);/, "noted before the card's step is forgotten");
  assert.match(SRC, /function renderPopSources\(hash\) \{ [^\n]*syncPills\(\); \}/);
  assert.match(SRC, /\[data-tracely-type-bubble\], \[data-tracely-pill\]"/, "the pointer on a pill is on Tracely, not on the line under it");
  const drawn = sliceBetween(SRC, "    function pillEl(p) {", "    // A press: the card at its answer, hanging from the pill.");
  assert.match(drawn, /trustedOnly\(wrap\);/, "a page can't press it");
  assert.match(drawn, /img\.src = faviconUrl\(src\?\.url\)/, "always the site's icon");
  assert.doesNotMatch(drawn, /\.focus\(/, "it never takes the caret");
});
