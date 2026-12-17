/* Motion (content.js, "── motion"; the Figma file "Tracely motion"). Owner,
 * 2026-12-15: "make tracely more interactive and animated … the animations
 * shouldnt make tracely less efficient … they should know it was just added
 * somehow", then, after the Figma file: "I love it. Please build all of it
 * into the extension". And 2026-12-16: "when I click through the overlay tabs
 * such as errors and citations, it flicekrs and isnt smooth, and the overlay
 * aspect ratio changes which looks unprofessional. Also, when tracely is
 * rewriting things, the text looks squished".
 * Every render rewrites the widget, so a motion is a shot: its start is kept,
 * and each render inside its length draws it again set back by its age. */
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

// The shots and the launcher, over a clock the test moves.
function load({ reduced = false, features = {} } = {}) {
  const clock = { now: 1000 };
  const ctx = vm.createContext({
    FEATURES: features,
    matchMedia: () => ({ matches: reduced }),
    performance: { now: () => clock.now },
    esc: (s) => String(s),
    setTimeout: () => 0,
  });
  vm.runInContext(`${between("  function motionOn()", "  /* One WAAPI animation")}
    ${between("  const LM_RING_MS =", "  function launcherMotion(")}
    ${between("  function launcherMotion(", "\n  }\n") }\n  }
    this.api = { motionOn, motionShot, motionAge, motionDelay, launcherMotion };`, ctx);
  return { ...ctx.api, clock };
}

test("the badge pops in once, then a new count rolls from the old number", () => {
  const m = load();
  assert.equal(m.launcherMotion("", "3", false).badge, null, "the first render draws what is there: nothing to compare with");
  m.launcherMotion("off", "…", true); // checking: a "…" keeps the number to roll from
  const roll = m.launcherMotion("", "2", false);
  assert.match(roll.badge, /class="count bump"/);
  assert.match(roll.badge, /cn cn-out" aria-hidden="true"[^>]*>3</, "the old number slides out, hidden from screen readers");
  assert.match(roll.badge, /cn cn-in"[^>]*>2</);
  m.clock.now += 120; // a redraw 120ms in: the same roll, set back by its age
  assert.match(m.launcherMotion("", "2", false).badge, /animation-delay:-120ms/);
  m.clock.now += 400; // over: the plain badge again
  assert.equal(m.launcherMotion("", "2", false).badge, null);
});

test("the last problem fixed: the number rolls out, a check draws, sparks, and the badge leaves", () => {
  const m = load();
  m.launcherMotion("", "1", false);
  const clear = m.launcherMotion("ok", "", false).badge;
  assert.match(clear, /class="count clearing"/);
  assert.match(clear, /class="lm-check"/);
  assert.equal((clear.match(/lm-spark/g) || []).length, 3);
});

test("while checking, a ring turns, in phase across redraws; when done, the mark nods once", () => {
  const m = load();
  m.launcherMotion("", "2", false);
  m.clock.now = 1100 * 4 + 250; // the turn is set by the clock, so every redraw agrees
  const ring = m.launcherMotion("off", "…", true).ring;
  assert.match(ring, /class="lm-ring"/);
  assert.match(ring, /class="arc"[^>]*animation-delay:-250ms/, "the arc keeps its place in its 1.1s turn");
  const done = m.launcherMotion("", "2", false);
  assert.match(done.ring, /class="lm-ring out"/, "it lets go");
  assert.equal(done.markCls, " nod");
});

test("reduced motion, or FEATURES.motion off: nothing moves", () => {
  for (const m of [load({ reduced: true }), load({ features: { motion: false } })]) {
    assert.equal(m.motionOn(), false);
    m.launcherMotion("", "3", false);
    const out = m.launcherMotion("off", "…", true);
    assert.deepEqual([out.ring, out.markCls, out.badge], ["", "", null]);
    assert.equal(m.launcherMotion("", "2", false).badge, null);
  }
  assert.equal(load().motionOn(), true, "on by default");
});

test("a shot's delay is negative by its age, after its lead", () => {
  const m = load();
  assert.equal(m.motionDelay(120), "animation-delay:-120ms");
  assert.equal(m.motionDelay(100, 300), "animation-delay:200ms");
});

test("the panel keeps its size from tab to tab, and the new list is whole under the old one's dissolve", () => {
  // Owner, 2026-12-16: "the overlay aspect ratio changes which looks unprofessional". The panel grows up
  // from the launcher, so a shorter list moved the header and the tab just pressed.
  const after = between("  function motionAfter(shadow) {", "    // The citations switch (section 13)");
  assert.match(after, /moListMin = Math\.max\(moListMin, Math\.round\(prev\.listH\)\)/, "a switch holds the list at least as tall as it was");
  assert.match(after, /list\.style\.minHeight = `\$\{moListMin\}px`/);
  assert.match(after, /if \(!list \|\| !list\.querySelector\("\.card\[data-card\]"\)\) moListMin = 0/, "let go when the panel closes or empties");
  assert.ok(after.indexOf("moListMin = Math.max") < after.indexOf("if (!on || !panel)"), "held with motion off too");
  // "it flicekrs": two lists fading at once left the panel nearly blank. The new one never fades.
  assert.match(after, /motionPlay\(list, \[\{ transform: "translateY\(4px\)" \}, \{ transform: "none" \}\]/);
  assert.doesNotMatch(after, /motionPlay\(list, \[\{ opacity: 0/);
  // A redraw inside the switch carries the dissolve on rather than dropping the old list.
  assert.match(after, /const tl = motionAge\("tabList"\);/);
  assert.match(after, /motionPlay\(g\.el, \[\{ opacity: 1 \}, \{ opacity: 0 \}\], \{ duration: 140[^}]*\}, tl\)/);
});

test("the hover card's mark comes in with the card, not as a row stepping in", () => {
  assert.match(between("    function stepIn(card, delay = 0) {", "    function popLeaving("), /filter\(\(row\) => !row\.hasAttribute\?\.\("data-pop-mark"\)\)/);
});

test("the glow says 'Tracely just did this' in green, kept in one place", () => {
  // Owner, 2026-12-16: "Make it green": the green of "Sentence fixed" (DM.green), not a finding's colour.
  assert.match(SRC, /const MOTION_GLOW = "22, 163, 74";/);
  assert.match(SRC, /green: "#16a34a"/, "the same green the hover card says Sentence fixed in");
  assert.match(SRC, /const MOTION_GLOW_INK = "21, 128, 61";/, "the tag a shade darker, so its white words read");
  const page = between("    /* ── motion in the page", "    /* The panel's extras for one card");
  assert.ok(!/rgba?\((22, ?163, ?74|21, ?128, ?61|255, ?89, ?0)/.test(page), "the page's motion reads MOTION_GLOW, never its own copy");
});

test("'Added to your Works Cited' is said wherever the writer is looking, and only when it is true", () => {
  // Owner, 2026-12-17: "just added off screen doesnt exist". The note sat above the launcher, which the open panel covers.
  const page = between("    /* ── motion in the page", "    /* A scroll that glides");
  assert.match(page, /function justStripHtml\(\) \{\n      if \(!justNote \|\| !expanded\) return "";/, "the open panel shows it at the top of its list");
  assert.match(SRC, /\$\{typeof justStripHtml === "function" \? justStripHtml\(\) : ""[^}]*\}\$\{undoStrip\}/);
  assert.match(page, /if \(job\.softFailed\) targets = targets\.filter\(\(t\) => !t\.line\);/, "an entry handed over for pasting was not added");
  assert.match(page, /if \(!glow\) targets = undo \? \[\] : targets\.filter\(\(t\) => t\.line\);/, "motion off: no glow, the note still");
  assert.match(page, /if \(shown\.length && glow\) justGlow\(/);
  assert.doesNotMatch(page, /if \(!justMotion\(\) \|\| !job\) return;/);
  assert.match(page, /JUST_NOTE_MS = 10000/);
  assert.match(page, /return name \? refListTitle\(name\) : "Works Cited";/, "the list named as the writer wrote it");
});
