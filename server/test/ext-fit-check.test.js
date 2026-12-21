/* Lines that don't fit, and claims a lookup couldn't decide (2.21.105).
 *
 * Owner, 2026-12-20, after "Fortnite readded the pirate token in its latest
 * update." sat at the end of a physics lab report unmarked: "For these types
 * of stuff that dont match, never underline it. highlight it with a light
 * orange that says it doesnt fit into the rest of the doc." Switched on
 * without a measurement ("On right away"). The model names the lines
 * (POST /api/off-topic, server/test/off-topic.test.js); the extension asks
 * about each sentence once (askFit), keeps the answer with the Doc, and
 * shades the line instead of underlining it.
 *
 * Then: "when I plugged in this into an empty document, it was never flagged
 * as false". The check called it "Needs evidence", and its one name is its
 * first word, which isGeneralStatement doesn't count ("Napoleon was a
 * brilliant but reckless leader." is general, on purpose), so it was never
 * looked up. A general statement is now looked up, last, and drawn only when
 * a source says otherwise. And a specific claim no lookup could reach
 * (signed out, lookups spent, a failure, pages it couldn't open) was never
 * drawn either: it now shows as the check called it, saying why. */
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
const SHADE = SRC.match(/  const SHADE_KINDS = [^\n]+\n  const SHADE_ALPHA = [^\n]+\n/)?.[0] ?? "";

const SHARED = (features) => `const CHECK_INTERVAL_MS = 10000; const FEATURES = ${JSON.stringify(features)}; function hashText(s) { return "h" + String(s).length + ":" + String(s).slice(0, 12); }
  ${sliceBetween(SRC, "  const ISSUE_VERDICTS =", "  /* Card titles")}
  ${between("  /* Card titles", "  const MARK_PENDING")}
  ${SHADE}
  ${between("  const MARK_PATTERN =", "  const MARK_ICON_RANK")}
  ${between("  /* ── Settings → the widget", '  /* ── "Explain in depth" (2.20.0)')}
  ${sliceBetween(SRC, "  // Bibliography block", "  function wireChrome(")}`;

function load(features = { lookupFirst: true, fitCheck: true, quoteTips: true }) {
  const clock = { t: 1_000_000 };
  class FakeDate extends Date { static now() { return clock.t; } }
  const X = vm.runInContext(`${SHARED(features)}
    ({ askFit, fitTips, seedFit, fitSaved, fitCandidates, FIT_ASK_GAP_MS, FIT_MIN_WORDS, SHADE_KINDS, SHADE_ALPHA, SHADE_LIT_ALPHA,
       MARK_COLORS, MARK_PATTERN, MARK_ICON, TALLY, TALLY_ICON, TAB_LABEL, TIP_LABEL, tipCat, tallyOf, tipsSectionHtml, DELETE_LABEL,
       flagShown, lookupHides, lookupStuck, heldNote, HELD_NOTE, holdLookups, lookedUp, LOOKUP_FIRST, isGeneralStatement, lookupRank, lookupPicks })`, vm.createContext({
    URL, Date: FakeDate, localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    setTimeout: (fn, ms = 0) => { clock.t += ms; fn(); return 0; }, clearTimeout() {},
    storageGet: () => {}, storageSet() {}, storageOnChanged() {}, extCall: () => null,
  }));
  return { X, clock };
}
const plain = (v) => JSON.parse(JSON.stringify(v));

// A lab report, as the owner's: the working, then a line about something else.
const LAB_LINES = [
  "Conservation of Momentum and Energy",
  "To observe objects undergoing elastic and inelastic collisions on a track with two carts.",
  "Momentum of cart 1 initially is its mass times velocity, which is 0.282 times 0.953, or 0.269 kgm/s.",
  "In all three of the trials, the final momentum was close to the initial momentum, so momentum is conserved.",
  "Kinetic energy is not conserved, because when the carts stick together some of it turns into heat and sound.",
  "The pendulum would reach a higher maximum height if the bullet dropped out instead of sticking to it.",
  "Fortnite readded the pirate token in its latest update.",
];
const LAB = LAB_LINES.join("\n");
const segsOf = (lines) => lines.map((text, i) => ({ hash: `s${i}`, text }));

test("the ask: the document and the sentences not asked about yet, once each, and what came back is kept", async () => {
  const { X, clock } = load();
  const sent = [];
  const ask = async (route, body) => { sent.push({ route, body: plain(body) }); return { lines: [{ id: "s6", reason: "This is about a Fortnite update; the rest is a physics lab on collisions." }] }; };
  const segs = segsOf(LAB_LINES);
  let then = 0;
  await X.askFit(LAB, segs, ask, () => then++, "Lab report");
  assert.equal(sent.length, 1);
  assert.equal(sent[0].route, "/api/off-topic");
  assert.equal(sent[0].body.text, LAB, "a short document goes whole");
  assert.equal(sent[0].body.kind, "Lab report");
  assert.deepEqual(sent[0].body.sentences.map((s) => s.id), ["s0", "s1", "s2", "s3", "s4", "s5", "s6"], "four words or more, in reading order");
  assert.equal(then, 1);
  const tips = X.fitTips(segs, new Set());
  assert.equal(tips.length, 1);
  assert.deepEqual([tips[0].hash, tips[0].kind, tips[0].markKind, tips[0].mark], ["s6", "offtopic", "offtopic", LAB_LINES[6]]);
  assert.match(tips[0].message, /^This is about a Fortnite update; the rest is a physics lab on collisions\. If it doesn't belong, delete it\.$/);
  assert.equal(X.fitTips(segs, new Set([tips[0].id])).length, 0, "dismissed: it belongs");
  // Asked once: nothing new, nothing sent; a new sentence is the only one asked about, after the gap.
  clock.t += X.FIT_ASK_GAP_MS + 1;
  await X.askFit(LAB, segs, ask, null);
  assert.equal(sent.length, 1, "no new sentences: no ask");
  const more = [...LAB_LINES, "The track was leveled with a bubble level before every trial."];
  await X.askFit(more.join("\n"), segsOf(more), ask, null);
  assert.equal(sent.length, 2);
  assert.deepEqual(sent[1].body.sentences.map((s) => s.id), ["s7"]);
  // Kept with the Doc: a reopened Doc reads its answers and asks nothing again.
  const saved = plain(X.fitSaved());
  const again = load();
  again.X.seedFit(saved);
  assert.equal(again.X.fitTips(segs, new Set()).length, 1, "the stray line is still shaded");
  let asked = 0;
  await again.X.askFit(LAB, segs, async () => { asked++; return { lines: [] }; }, null);
  assert.equal(asked, 0);
});

test("when it asks: a document of some length, at most once every 20 s, never again on an older server", async () => {
  const { X, clock } = load();
  let asked = 0;
  const ask = async () => { asked++; return { lines: [] }; };
  await X.askFit("Too short to judge. Three short sentences here. Nothing more.", segsOf(["Too short to judge.", "Three short sentences here.", "Nothing more."]), ask, null);
  assert.equal(asked, 0, `under ${X.FIT_MIN_WORDS} words`);
  await X.askFit(LAB, segsOf(LAB_LINES.slice(0, 2)), ask, null);
  assert.equal(asked, 0, "fewer than three sentences");
  const segs = segsOf(LAB_LINES);
  await X.askFit(LAB, segs.slice(0, 4), ask, null);
  await X.askFit(LAB, segs, ask, null);
  assert.equal(asked, 1, "the second waits out the gap");
  clock.t += X.FIT_ASK_GAP_MS + 1;
  await X.askFit(LAB, segs, ask, null);
  assert.equal(asked, 2);
  // An older server (404) or a spent day: not again on this page.
  const old = load();
  let calls = 0;
  await old.X.askFit(LAB, segs, async () => { calls++; throw Object.assign(new Error("gone"), { kind: "not_found" }); }, null);
  old.clock.t += old.X.FIT_ASK_GAP_MS + 1;
  await old.X.askFit(LAB, segs, async () => { calls++; return { lines: [] }; }, null);
  assert.equal(calls, 1);
  // Switched off: nothing asked, nothing shaded.
  const off = load({ lookupFirst: true, fitCheck: false });
  let none = 0;
  await off.X.askFit(LAB, segs, async () => { none++; return { lines: [{ id: "s6", reason: "r" }] }; }, null);
  assert.equal(none, 0);
  assert.deepEqual(plain(off.X.fitTips(segs, new Set())), []);
});

test("an answer can shade only what was asked about; the reference list is never asked about", async () => {
  const { X } = load();
  const essay = [
    "Later school start times help teenagers sleep enough to learn well in their first classes.",
    "Students who start at 8:30 or later sleep about forty minutes more on school nights.",
    "Districts that changed their schedules also saw fewer car crashes among teen drivers.",
    "Critics worry about buses and sports, but those costs are small next to the gains in health.",
    "Works Cited",
    "Wahlstrom, Kyla. \"Changing Times.\" NASSP Bulletin, vol. 86, no. 633, 2002, pp. 3-21.",
  ];
  let body = null;
  await X.askFit(essay.join("\n") + " " + "word ".repeat(40), segsOf(essay), async (_, b) => { body = plain(b); return { lines: [{ id: "s0", reason: "r" }, { id: "zz", reason: "never asked" }] }; }, null);
  assert.ok(!body.sentences.some((s) => /Wahlstrom/.test(s.text)), "an entry is not a line of the essay");
  assert.deepEqual(plain(X.fitTips(segsOf(essay), new Set()).map((t) => t.hash)), ["s0"]);
});

test("the shade: light orange, never a line; its own kind, tab and icon in the panel", () => {
  const { X } = load();
  assert.equal(X.MARK_COLORS.offtopic, "#ff7a1a", "light orange: the brand orange's lighter cousin, never the red of an error");
  assert.ok(X.SHADE_KINDS.has("offtopic") && X.SHADE_ALPHA < X.SHADE_LIT_ALPHA && X.SHADE_LIT_ALPHA < 0.5);
  assert.equal(X.MARK_PATTERN.offtopic, "solid");
  assert.equal(X.MARK_ICON.offtopic, "fit");
  assert.ok(X.TALLY.some(([k, mark]) => k === "fit" && mark === "offtopic"));
  assert.ok(X.TALLY_ICON.fit && X.TALLY_ICON.fit !== X.TALLY_ICON.writing);
  assert.equal(X.TAB_LABEL.fit, "Doesn't fit");
  assert.equal(X.TIP_LABEL.offtopic, "Doesn't fit the rest of your document", "the card says it in words");
  assert.equal(X.DELETE_LABEL.offtopic, "Delete this line");
  assert.equal(X.tipCat({ kind: "offtopic" }), "fit");
  assert.deepEqual(plain(X.tallyOf(["false"], [{ kind: "offtopic" }])), { wrong: 1, check: 0, cite: 0, fit: 1, writing: 0 });
  assert.match(X.tipsSectionHtml("T", [{ id: "tip:1", kind: "offtopic", quote: "Fortnite readded the pirate token.", message: "m", suggestion: "" }], "", null), /class="kico k-fit"/);
  // Drawn in Docs: the line stays (hovering and the card work as for any mark) but is clear, and the wash is always on.
  assert.match(SRC, /const shade = SHADE_KINDS\.has\(lastVerdictByHash\.get\(sb\.hash\)\); \/\/ shaded, never underlined/);
  assert.match(SRC, /bar\.setAttribute\("fill", shade \? "transparent" : svgMarkFill\(color, pattern\)\);/);
  assert.match(SRC, /wash\.setAttribute\("fill", withAlpha\(color, shade \? SHADE_ALPHA : MARK_BAND_ALPHA\)\);/);
  assert.match(SRC, /if \(b\.shade\) \{ \/\/ always shaded; deeper while hovered or open[\s\S]{0,260}continue;\n\s+\}/, "paintDocsActive never fades a shade out");
  assert.match(SRC, /const shade = SHADE_KINDS\.has\(verdict\); \/\/ a band over the line's words, never a line under them/, "the canvas fallback shades too");
});

test("wired in Docs: never underlined, carded or looked up as a claim; first among the marks; asked after each read; not in text boxes", () => {
  assert.match(SRC, /fitCheck: true, /, "on (owner, 2026-12-20: \"On right away\")");
  assert.match(SRC, /const stray = typeof fitHashesNow === "function" \? fitHashesNow\(\) : new Set\(\); \/\/ shaded as not fitting instead/);
  assert.match(SRC, /if \(!seg\.checkable \|\| seen\.has\(seg\.hash\) \|\| stray\.has\(seg\.hash\)\) continue;/, "currentIssues: no underline, no claim card, not counted as one");
  assert.match(SRC, /const stray = typeof fitHashesNow === "function" \? fitHashesNow\(\) : new Set\(\); \/\/ a line that doesn't fit is never looked up/);
  assert.match(SRC, /sourcesMap\.get\(seg\.hash\)\?\.loading \|\| stray\.has\(seg\.hash\)\) continue;/);
  assert.match(SRC, /const allTips = \[\.\.\.fitLines, /);
  assert.equal((SRC.match(/askFit\(/g) || []).length, 2, "defined once, called once: Docs only");
  assert.match(SRC, /requestReview\(docText\);[^\n]*\n[^\n]*\n\s+if \(FEATURES\.fitCheck && isArgumentGenre\(docGenre\)\) askFit\(docText, segments, api, \(\) => \{ keepFit\(\); render\(\); requestDocsMarks\(\); \}, WRITING_KINDS\[docKind\]\?\.title \?\? ""\);/);
  assert.match(SRC, /const FIT_KEY = `tracely\.widget\.fit\.\$\{DOC_ID\}`;\n\s+seedFit\(jsonParse\(lsGet\(FIT_KEY\) \?\? "null", null\)\);/, "kept with the Doc");
  assert.match(SRC, /\?\? \(typeof fitTipsNow === "function" \? fitTipsNow\(\)\.find\(\(t\) => t\.id === id\) : null\)/, "its card and its Delete find it (tipById, anyTipById)");
});

test("a claim no lookup could decide is drawn as the check called it, and says why", () => {
  const { X } = load();
  const f = { verdict: "questionable", explanation: "The claim depends on a current update." };
  const text = "Epic Games readded the pirate token to Fortnite in its latest update.";
  assert.equal(X.isGeneralStatement(text), false, "precondition: names something specific");
  assert.equal(X.lookupHides("questionable"), true, "waiting on its lookup: not drawn");
  assert.equal(X.flagShown(f, {}, "prose", text), false);
  for (const why of ["signin", "spent", "failed"]) {
    const held = { ...f, held: why };
    assert.equal(X.lookupHides("questionable", held), false, why);
    assert.equal(X.flagShown(held, {}, "prose", text), true, `${why}: drawn`);
    assert.equal(X.heldNote(held), X.HELD_NOTE[why]);
  }
  const unread = X.lookedUp(f, "unread", []);
  assert.equal(unread.lookup, "unread");
  assert.equal(X.flagShown(unread, {}, "prose", text), true, "its pages wouldn't open: drawn");
  assert.match(X.heldNote(unread), /couldn't open them/);
  // A lookup that decides takes the hold off.
  const backed = X.lookedUp({ ...f, held: "signin" }, "backed", []);
  assert.ok(!("held" in backed));
  assert.equal(X.flagShown(backed, {}, "prose", text), false, "a source backs it: no flag, as before");
  const refuted = X.lookedUp({ ...f, held: "spent" }, "refuted", [{ stance: "refutes", verified: true, quote: "Epic has not announced it.", publisher: "VICE", url: "https://www.vice.com/x" }]);
  assert.equal(refuted.verdict, "refuted");
  assert.ok(!("held" in refuted));
  assert.equal(X.heldNote(refuted), "", "a decided claim says nothing about holds");
  // holdLookups marks each one once, and never one a lookup decided.
  const cache = new Map([["a", { ...f }], ["b", { ...f, lookup: "backed" }], ["c", { ...f, held: "signin" }]]);
  assert.equal(X.holdLookups([{ hash: "a" }, { hash: "b" }, { hash: "c" }, { hash: "zz" }], cache, "signin"), 1);
  assert.equal(cache.get("a").held, "signin");
  assert.ok(!("held" in cache.get("b")));
  // Lookups switched off in Settings: the claims show as they always did, with no word about holds.
  assert.equal(load({ lookupFirst: false, fitCheck: true }).X.heldNote({ ...f, held: "signin" }), "");
});

test("a general statement is looked up, last, and drawn only when a source says otherwise", () => {
  const { X } = load();
  const FORTNITE = "Fortnite readded the pirate token in its latest update.";
  const NAPOLEON = "Napoleon was a brilliant but reckless leader.";
  assert.equal(X.isGeneralStatement(FORTNITE), true, "the first word is never counted as a name");
  const q = { verdict: "questionable", explanation: "Depends on a current update." };
  assert.equal(X.flagShown(q, {}, "prose", FORTNITE), false, "not drawn while it waits");
  assert.equal(X.flagShown(q, {}, "prose", FORTNITE, false, "", true), true, "but it is a lookup candidate");
  assert.equal(X.flagShown(q, {}, "prose", NAPOLEON, false, "", true), true);
  const refuted = X.lookedUp(q, "refuted", [{ stance: "refutes", verified: true, quote: "Epic has not announced the token's return.", publisher: "Beebom", url: "https://beebom.com/x" }]);
  assert.equal(X.flagShown(refuted, {}, "prose", FORTNITE), true, "a source says otherwise: red");
  const none = X.lookedUp(q, "unverified", []);
  assert.equal(none.verdict, "unverified");
  assert.equal(X.flagShown(none, {}, "prose", NAPOLEON), false, "nothing online says it word for word: no flag on a general statement");
  assert.equal(X.flagShown(X.lookedUp(q, "unread", []), {}, "prose", NAPOLEON), false, "pages it couldn't open: nothing");
  assert.equal(X.flagShown({ ...q, held: "signin" }, {}, "prose", NAPOLEON), false, "a lookup it couldn't run: nothing, not a blue line on an opinion");
  assert.equal(X.flagShown({ verdict: "false" }, {}, "prose", NAPOLEON), true, "a false verdict was always drawn");
  // Last among the picks, so a check's five lookups go to specific claims first.
  assert.equal(X.lookupRank(FORTNITE), 4);
  assert.equal(X.lookupRank("Epic Games readded the pirate token to Fortnite in its latest update."), 3);
  const picks = X.lookupPicks([{ text: FORTNITE }, { text: "Spending fell by 73% between 2010 and 2023." }, { text: "Epic Games readded the pirate token to Fortnite in its latest update." }], 2).map((x) => x.text);
  assert.ok(!picks.includes(FORTNITE));
  // Lookups off (Settings, or the switch): as before, a general statement is never a candidate.
  assert.equal(load({ lookupFirst: false, fitCheck: true }).X.flagShown(q, {}, "prose", FORTNITE, false, "", true), false);
});

test("wired: both modes hold what they can't look up, and the cards and panels say why", () => {
  assert.equal((SRC.match(/if \(typeof holdLookups === "function" && holdLookups\(lookupCandidates\(\), cache, lookupsOut \? "spent" : "signin"\)\)/g) || []).length, 2, "signed out or spent");
  assert.equal((SRC.match(/if \(typeof holdLookups === "function" && holdLookups\(\[\{ hash \}\], cache, lookupsOut \? "spent" : "failed"\)\)/g) || []).length, 2, "a lookup that failed");
  assert.match(SRC, /&& \(beforeLookup \|\| typeof lookupHides !== "function" \|\| !lookupHides\(f\.verdict, f\)\)/, "flagShown asks about this verdict, not just its kind");
  assert.match(SRC, /if \(typeof heldNote === "function" && heldNote\(f\)\) put\(dmBody\(heldNote\(f\)\)\);/, "the Docs card");
  assert.match(SRC, /typeof heldNote === "function" && heldNote\(f\) \? `<div class="expl">\$\{esc\(heldNote\(f\)\)\}<\/div>`/, "the Docs panel");
});
