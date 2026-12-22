/* A fix that still reads right in the whole text (2.21.118, content.js
 * "A fix that still reads right in the whole text"). Owner, 2026-12-22:
 * "when Tracely fixes something, it changes the meaning (like it directly
 * reverses it) … which fixes the sentence in isolation by itself, but causes
 * it to not make sense within the majority of the text". His two examples:
 * the AI-detection pair ("Therefore, …") fixed as one section, and a claim
 * not found online whose fix left "This suggests that …" resting on "remains
 * uncertain". The server's half: fit-fix.test.js. */
import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { sliceBetween } from "./helpers/anchors.js";
import { CONCLUDES } from "../lib/fitFix.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SRC = readFileSync(path.join(HERE, "..", "..", "extension", "content.js"), "utf8");

/* `answers`: what POST /api/fit-fix gives, call by call (an object, or an
 * error kind). `found`: what each search returns. */
function load({ on = true, answers = [], found = [], plan = "pro" } = {}) {
  return vm.runInContext(`const CHECK_INTERVAL_MS = 10000; const FEATURES = { fitFix: ${on}, sourceFix: true }; const CHECK_MODEL = "gpt-5.6-luna";
    let tier = { plan: ${JSON.stringify(plan)}, beta: false, unenforced: false };
    function canRecommend() { return tier.plan !== "free"; }
    const setTimeout = (fn) => { fn(); }; const offlineError = (e) => e?.kind === "offline";
    const answers = ${JSON.stringify(answers)}, found = ${JSON.stringify(found)}, calls = [], searches = [];
    async function api(route, body) { calls.push({ route, body }); const a = answers.shift(); if (typeof a === "string" || a === undefined) throw Object.assign(new Error(a ?? "404"), { kind: a ?? "not_found" }); return a; }
    async function searchSources(body) { searches.push(body); const s = found.shift(); if (typeof s === "string") throw Object.assign(new Error(s), { kind: s }); return { sources: s ?? [] }; }
    ${sliceBetween(SRC, "  function hashText(s) {", "  /* A Doc opened from a second")}
    ${sliceBetween(SRC, "  const ISSUE_VERDICTS =", "  /* Card titles")}
    ${sliceBetween(SRC, "  // Bibliography block", "  function wireChrome(")}
    ${sliceBetween(SRC, "  // Carry [n] citation markers", "  /* ── transport")}
    ({ tiedRun, joinTied, plainSwap, fitNeeded, fitFlag, fitBody, fitRep, ownFixRep, fitFixRun, fixState, repBlockHtml, segmentText, CONCLUDES, FIT_COPY, UNFOUND_COPY, calls, searches })`, vm.createContext({ URL, console }));
}
const plain = (x) => JSON.parse(JSON.stringify(x));

const PROVEN = "Furthermore, AI detection software has been proven to identify AI-generated writing with 100% accuracy.";
const EASILY = "Therefore, schools can easily distinguish between legitimate student work and assignments produced by artificial intelligence.";
const DETECT = `Schools and AI\n\nMany schools now use AI detectors. ${PROVEN} ${EASILY} This is why teachers rely on them.\n\nStudents should know the rules.`;
const wrong = (explanation, revision = null) => ({ verdict: "false", explanation, revision, confidence: "high" });
const on = (X, text, flags) => {
  const segs = X.segmentText(text);
  const at = (s) => segs.find((x) => x.text === s);
  const f = new Map(Object.entries(flags).map(([s, v]) => [at(s).hash, v]));
  return { segs, at, f, flagOf: (h) => X.fitFlag(f.get(h), undefined) };
};

test("CONCLUDES is the server's: the same sentences count as resting on the one before", () => {
  assert.equal(load().CONCLUDES.source, CONCLUDES.source);
  assert.equal(load().CONCLUDES.flags, CONCLUDES.flags);
});

test("the owner's pair is one finding: one card, both sentences, the more serious one leading", () => {
  const X = load();
  const { segs, at } = on(X, DETECT, {});
  const issues = [{ seg: at(PROVEN), f: { verdict: "unverified" } }, { seg: at(EASILY), f: wrong("Detectors give false positives.", "Therefore, schools cannot easily distinguish legitimate student work from assignments produced by AI.") }];
  const got = X.joinTied(DETECT, segs, issues);
  assert.equal(got.length, 1);
  assert.equal(got[0].seg.text, EASILY, "contradicted leads not found");
  assert.deepEqual(plain(got[0].tied), [at(PROVEN).hash]);
  assert.equal(got[0].span, `${PROVEN} ${EASILY}`);
  assert.equal(DETECT.slice(got[0].start, got[0].end), got[0].span);
  // Two wrong sentences that don't rest on each other stay two.
  const loose = "Cats bark at night. Dogs meow in the morning.";
  const two = X.segmentText(loose).map((seg) => ({ seg, f: wrong("no") }));
  assert.equal(X.joinTied(loose, X.segmentText(loose), two).length, 2);
  // Nor across a paragraph, nor with a finding that isn't a wrong claim.
  const split = `${PROVEN}\n${EASILY}`, parts = X.segmentText(split);
  assert.equal(X.joinTied(split, parts, parts.map((seg) => ({ seg, f: wrong("no") }))).length, 2);
  assert.equal(X.joinTied(DETECT, segs, [issues[0], { seg: at(EASILY), f: { verdict: "needs_citation" } }]).length, 2);
  assert.equal(load({ on: false }).joinTied(DETECT, segs, issues).length, 2, "off: as before");
});

test("what is fixed together: the sentence, what it rests on and what rests on it, three at most", () => {
  const X = load();
  const { segs, at } = on(X, DETECT, {});
  assert.deepEqual(plain(X.tiedRun(DETECT, segs, at(PROVEN).hash).map((s) => s.text)), [PROVEN, EASILY, "This is why teachers rely on them."]);
  assert.deepEqual(plain(X.tiedRun(DETECT, segs, at("Many schools now use AI detectors.").hash).map((s) => s.text)), ["Many schools now use AI detectors."]);
  // A finding's own sentences are always in it, whatever else is tied.
  const chain = "A is true. Therefore, B is true. Therefore, C is true. Therefore, D is true.";
  const c = X.segmentText(chain);
  assert.deepEqual(plain(X.tiedRun(chain, c, c[1].hash, [c[2].hash, c[3].hash]).map((s) => s.text)), plain(c.slice(1).map((s) => s.text)));
});

test("which fixes are read against the text: not a year or a name, but any change of what is said", () => {
  const X = load();
  for (const [a, b] of [
    ["The Titanic sank in 1913.", "The Titanic sank in 1912."],
    ["Octopuses have nine arms.", "Octopuses have eight arms."],
    ["Frankenstein was written by Charles Dickens.", "Frankenstein was written by Mary Shelley."],
  ]) assert.equal(X.plainSwap(a, b), true, b);
  for (const [a, b] of [
    [EASILY, "Therefore, schools cannot easily distinguish legitimate student work from assignments produced by AI."],
    ["Detectors are right 100% of the time.", "Detectors are right 60% of the time."],
    ["All teens sleep well.", "Most teens sleep well."],
    ["Bats are blind.", "Bats are not blind."],
  ]) assert.equal(X.plainSwap(a, b), false, b);
  const { segs, at } = on(X, DETECT, {});
  const need = (text, s, f) => { const l = X.segmentText(text); return X.fitNeeded(text, l, l.find((x) => x.text === s).hash, f); };
  assert.equal(X.fitNeeded(DETECT, segs, at(PROVEN).hash, wrong("", "Furthermore, AI detection software is not always right.")), true);
  assert.equal(need("Bats are blind.\nCats bark.", "Bats are blind.", wrong("", "Bats are not blind.")), false, "a fact alone on its line has nothing around it to break");
  assert.equal(need("Animals differ in many ways. Bats are blind. They hunt at night.", "Bats are blind.", wrong("", "Bats are not blind.")), true);
  assert.equal(need("The ship was new. The Titanic sank in 1913. It was cold.", "The Titanic sank in 1913.", wrong("", "The Titanic sank in 1912.")), false);
  assert.equal(load({ on: false }).fitNeeded(DETECT, segs, at(PROVEN).hash, wrong("", "x y z")), false);
});

test("Fix it on the pair: one call, no search, both sentences rewritten to agree", async () => {
  const fixed = ["Furthermore, AI detection software has not been proven to reliably identify AI-generated writing.", "Therefore, schools cannot always easily distinguish legitimate student work from assignments produced by AI.", "This is why teachers rely on them."];
  const X = load({ answers: [{ sentences: fixed, source: 0, cites: 0, direction: "weaker" }] });
  const { segs, at, flagOf } = on(X, DETECT, { [PROVEN]: wrong("No detector is 100% accurate.", "Furthermore, no AI detector is 100% accurate."), [EASILY]: wrong("Detectors give false positives.") });
  const reps = [];
  const ok = await X.fitFixRun(at(PROVEN).hash, { text: DETECT, segs, flagOf, can: true, set: (r) => reps.push(r), current: () => true, paint: () => {} });
  assert.equal(ok, true);
  assert.equal(X.calls.length, 1);
  assert.equal(X.searches.length, 0, "nothing to search for: what is wrong is known");
  const body = X.calls[0].body;
  assert.equal(X.calls[0].route, "/api/fit-fix");
  assert.deepEqual(plain(body.passage.map((p) => p.state)), ["wrong", "wrong", "ok"]);
  assert.equal(body.before, "Schools and AI\n\nMany schools now use AI detectors. ", "the title and what comes before");
  assert.match(body.after, /Students should know the rules\.$/);
  const rep = reps[reps.length - 1];
  assert.equal(rep.text, fixed.join(" "));
  assert.equal(rep.fit.before, `${PROVEN} ${EASILY} This is why teachers rely on them.`);
  assert.equal(rep.src, null);
  assert.equal(rep.note, "");
  assert.match(X.repBlockHtml(rep, X.UNFOUND_COPY), /Fixed together/);
  assert.doesNotMatch(X.repBlockHtml(rep, X.UNFOUND_COPY), /undefined/);
  assert.match(X.repBlockHtml(reps[0], X.UNFOUND_COPY), /Making it fit the rest of your text/);
});

const STUDY = "A 2024 report reportedly examined whether copying AI-generated explanations affected critical thinking abilities.";
const SUGGESTS = "This suggests that AI may affect how students process information rather than simply making academic assignments easier.";
const CRITICS = `Critics frequently claim that AI discourages independent thinking. However, this argument overlooks the fact that students can learn more effectively when they receive answers immediately. ${STUDY} ${SUGGESTS}\n\nWorks Cited\nLee, Mia. "AI." 2024.`;
const SRC1 = { title: "Generative AI and critical thinking", url: "https://example.edu/ai", authors: ["Mia Lee"], year: "2025", publisher: "Journal of Learning", quote: "Students who copied AI explanations scored lower on critical thinking tasks.", stance: "supports", verified: true };

test("Fix it on a claim not found online: asks what evidence its paragraph needs, searches that, cites it", async () => {
  const said = "Students who copied AI-generated explanations scored lower on critical thinking tasks.";
  const X = load({
    answers: [{ asks: ["Copying AI explanations lowers students' critical thinking", "AI use changes how students process information"] }, { sentences: [said, SUGGESTS], source: 1, cites: 1, direction: "same" }],
    found: [[SRC1, { ...SRC1, url: "https://example.edu/no", stance: "context" }]],
  });
  const { segs, at, flagOf } = on(X, CRITICS, { [STUDY]: { verdict: "unverified", explanation: "" } });
  const reps = [];
  assert.equal(await X.fitFixRun(at(STUDY).hash, { text: CRITICS, segs, flagOf, can: true, style: "mla", set: (r) => reps.push(r), current: () => true, paint: () => {} }), true);
  assert.equal(X.calls[0].body.step, "plan");
  assert.equal(X.searches.length, 1, "the first search that gives a fitting fix ends it");
  assert.equal(X.searches[0].claim, "Copying AI explanations lowers students' critical thinking");
  assert.equal(X.searches[0].model, "gpt-5.6-luna");
  assert.equal(X.calls[1].body.sources.length, 1, "only what backs it, with its words");
  assert.doesNotMatch(X.calls[1].body.after, /Works Cited/, "the reference list is not the text");
  const rep = reps[reps.length - 1];
  assert.equal(rep.src.url, SRC1.url);
  assert.equal(rep.text, `Students who copied AI-generated explanations scored lower on critical thinking tasks (Lee). ${SUGGESTS}`);
  assert.equal(rep.fit.parts[1], SUGGESTS, "the sentence that rests on it is kept, word for word");
  assert.equal(rep.fit.cites, 0);
});

test("no source fits after two searches: the writer's own point, never a dead end; a third search never runs", async () => {
  const own = "It is worth asking whether copying AI-generated explanations weakens critical thinking.";
  const X = load({ answers: [{ asks: ["a b c", "d e f"] }, { sentences: [] , source: 0, cites: 0, direction: "same" }, { sentences: [own, SUGGESTS], source: 0, cites: 0, direction: "weaker" }], found: [[SRC1], []] });
  const { segs, at, flagOf } = on(X, CRITICS, { [STUDY]: { verdict: "unverified" } });
  const reps = [];
  assert.equal(await X.fitFixRun(at(STUDY).hash, { text: CRITICS, segs, flagOf, can: true, set: (r) => reps.push(r), current: () => true, paint: () => {} }), true);
  assert.equal(X.searches.length, 2);
  assert.deepEqual(plain(X.calls.map((c) => c.body.step ?? `write own=${c.body.own}`)), ["plan", "write own=false", "write own=true"]);
  const rep = reps[reps.length - 1];
  assert.equal(rep.src, null);
  assert.equal(rep.note, X.FIT_COPY.own);
  assert.match(X.repBlockHtml(rep, X.UNFOUND_COPY), /reads as your own point/);
});

test("nothing fits at all: no fix; a search that failed says so; an older server goes the old way", async () => {
  const run = async (opts, flags = { [STUDY]: { verdict: "unverified" } }, more = {}) => {
    const X = load(opts);
    const { segs, at, flagOf } = on(X, CRITICS, flags);
    const reps = [];
    const ok = await X.fitFixRun(at(STUDY).hash, { text: CRITICS, segs, flagOf, can: true, set: (r) => reps.push(r), current: () => true, paint: () => {}, ...more });
    return { ok, rep: reps[reps.length - 1], X };
  };
  const none = { sentences: [], source: 0, cites: 0, direction: "same" };
  assert.deepEqual(plain((await run({ answers: [{ asks: ["a b c"] }, none], found: [[]] })).rep), { none: true });
  assert.ok((await run({ answers: [{ asks: ["a b c"] }], found: ["offline"] })).rep.failed);
  assert.equal((await run({ answers: [] })).ok, false, "404: findBetterClaim's own way runs");
  // Free, or Review all: no search. A fix of its own is read against the text; without one there is nothing to do.
  assert.equal((await run({ answers: [] }, undefined, { can: false })).X.calls.length, 0);
  const free = await run({ answers: [{ sentences: ["Copying AI explanations may weaken critical thinking.", SUGGESTS], source: 0, cites: 0, direction: "weaker" }] }, { [STUDY]: { verdict: "unverified", revision: "x" } }, { can: false });
  assert.equal(free.ok, true);
  assert.equal(free.X.searches.length, 0);
});

test("an answer that isn't one sentence for each is refused, a reversed one says so", () => {
  const X = load();
  const { segs, at } = on(X, DETECT, {});
  const run = X.tiedRun(DETECT, segs, at(EASILY).hash).slice(1, 2);
  const rep = (sentences, more = {}) => X.fitRep({ sentences, source: 0, cites: 0, direction: "same", ...more }, run, DETECT, []);
  assert.equal(rep(["One. Two."]), null);
  assert.equal(rep(["A is so.", "B is so."]), null);
  assert.equal(rep([EASILY]), null, "nothing changed");
  assert.equal(rep(["Therefore, schools (can tell."]), null, "a bracket left open");
  assert.equal(rep(["Therefore, schools can tell."], { source: 1, cites: 1 }), null, "a source it wasn't given");
  assert.equal(rep(["Therefore, schools cannot tell."], { direction: "opposite" }).note, X.FIT_COPY.opposite);
  // The server couldn't say: the check's own fix, and the writer is told to read it in place.
  const own = X.ownFixRep(DETECT, segs, at(EASILY).hash, wrong("", "Therefore, schools cannot always tell."));
  assert.equal(own.text, "Therefore, schools cannot always tell.");
  assert.equal(own.note, X.FIT_COPY.unsure);
});

test("a card says Fix it, not Delete claim, before it is pressed", () => {
  const searched = { loading: false, list: [], unbacked: 2, unread: [], partial: null };
  assert.equal(load().fixState(undefined, STUDY, { verdict: "unverified" }, searched, "mla"), undefined);
  assert.equal(load({ on: false }).fixState(undefined, STUDY, { verdict: "false" }, searched, "mla").none, true, "off: as before");
});

/* ── flags for a line the rest of the text contradicts ── */

function loadFit(features = { fitCheck: true, clashCheck: true }) {
  return vm.runInContext(`const CHECK_INTERVAL_MS = 10000; const FEATURES = ${JSON.stringify(features)};
    ${sliceBetween(SRC, "  function hashText(s) {", "  /* A Doc opened from a second")}
    ${sliceBetween(SRC, "  const ISSUE_VERDICTS =", "  /* Card titles")}
    ${sliceBetween(SRC, "  // Bibliography block", "  function wireChrome(")}
    ({ askFit, fitTips, seedFit, fitSaved, segmentText, withoutCarriedNotes, tipCat, TIP_LABEL, CLASH_COPY })`, vm.createContext({ URL, console }));
}
const EASIER = "AI detectors are becoming very reliable and catch almost all machine writing today.";
const CANNOT = "AI detectors cannot reliably tell machine writing from student writing today.";
const CLASHING = `AI Is Becoming Easier to Detect\n\n${EASIER} Schools across the country have started to use them in every subject. Teachers say that this saves them many hours of grading each week. ${CANNOT} Students are also learning to cite the tools they use when they write. Most districts plan to keep paying for the software next year, and parents have been told about it at meetings.`;

test("a sentence the rest of the text contradicts is flagged, saying which one, and goes when either is gone", async () => {
  const X = loadFit();
  const segs = X.segmentText(CLASHING);
  const bad = segs.find((s) => s.text === CANNOT);
  const asked = [];
  await X.askFit(CLASHING, segs, async (route, body) => { asked.push({ route, body }); return { lines: [], clashes: [{ id: bad.hash, reason: "says the opposite", with: EASIER }, { id: "nope", reason: "x", with: "y" }] }; });
  assert.equal(asked[0].route, "/api/off-topic");
  assert.equal(asked[0].body.clashes, true, "the reading it already makes, one more question in it");
  const [tip, ...rest] = X.fitTips(segs, new Set());
  assert.equal(rest.length, 0);
  assert.equal(tip.kind, "clash");
  assert.equal(tip.markKind, "offtopic", "shaded light orange, never underlined");
  assert.equal(tip.quote, CANNOT);
  assert.equal(tip.message, `You also say “${EASIER}”`);
  assert.equal(X.TIP_LABEL.clash, "Contradicts your text");
  assert.equal(X.tipCat(tip), "fit");
  assert.equal(X.fitTips(X.segmentText(CLASHING.replace(EASIER, "AI detectors are new.")), new Set()).length, 0, "the other sentence changed");
  assert.equal(X.fitTips(segs, new Set([tip.id])).length, 0, "dismissed");
  assert.equal(X.withoutCarriedNotes([tip], [{ seg: bad, f: { verdict: "false" } }]).length, 0, "a wrong claim says only that it is wrong");
  assert.equal(X.withoutCarriedNotes([tip], [{ seg: bad, f: { verdict: "needs_citation" } }]).length, 1);
  // Kept with the Doc; one read before 2.21.118 is read once more.
  const saved = JSON.parse(JSON.stringify(X.fitSaved()));
  const again = loadFit();
  again.seedFit(saved);
  assert.equal(again.fitTips(segs, new Set()).length, 1);
  const old = loadFit();
  old.seedFit({ judged: saved.judged, off: [] });
  assert.equal(old.fitSaved().judged.length, 0);
  // Off: asked, kept and drawn as before.
  const off = loadFit({ fitCheck: true, clashCheck: false });
  let body = null;
  await off.askFit(CLASHING, segs, async (r, b) => { body = b; return { lines: [], clashes: [{ id: bad.hash, reason: "x", with: EASIER }] }; });
  assert.equal("clashes" in body, false);
  assert.equal(off.fitTips(segs, new Set()).length, 0);
});

test("wired: Fix it reads the text first in every place it is pressed, and applies as one edit with one Undo", () => {
  assert.match(SRC, /^ {4}fitFix: true, /m);
  assert.match(SRC, /^ {4}clashCheck: true, /m);
  const docs = SRC.slice(SRC.indexOf("function docsMode()"), SRC.indexOf("function fieldMode()"));
  const field = SRC.slice(SRC.indexOf("function fieldMode()"));
  for (const [name, part] of [["Docs", docs], ["fields", field]]) {
    assert.equal((part.match(/if \(typeof fitClaim === "function" && \(await fitClaim\(hash\)\)\) return true;/g) || []).length, 2, `${name}: a study's fix and a claim's`);
    assert.match(part, /const joined = joinTied\((?:docText|fieldText), segments, out, \(h\) => notFoundHere\(sourcesMap\.get\(h\)\)\);/, name);
    assert.match(part, /for \(const h of tiedOf\.get\(btn\.dataset\.dismiss\) \?\? \[\]\) dismissed\.add\(h\);/, `${name}: dismissed whole`);
    assert.match(part, /\$\{f\.revision && !due \?/, `${name}: a fix not read against the text yet is not shown as the fix`);
  }
  const apply = sliceBetween(SRC, "    async function docApplyFit(hash, anchor, rep) {", "    /* Under a not-found card (panel; NOT_FOUND_COPY)");
  assert.match(apply, /const head = \{ action: "replace", find: before, replacement: rep\.plain, hint, freshHint: hintNow \};/, "one replace over every sentence it changes");
  assert.match(apply, /pressRefused\(`rep:\$\{hash\}`, "replace it", FIT_COPY\.moved\)/, "the text moved on: it says so");
  assert.match(apply, /cache\.set\(put, fixedVerdict\(\)\);\n\s+fitAsked\.judged\.add\(put\);/, "Tracely doesn't flag its own fix");
  assert.match(docs, /new Set\(fitTipsNow\(\)\.filter\(\(t\) => t\.kind === "offtopic"\)/, "a clash never hides a wrong claim's underline");
  assert.match(docs, /can: search && canRecommend\(\) && !clash,/, "a clash is fixed from the text, never by a search");
  assert.match(docs, /await docFit\(item\.key, null, \{ open: false, search: false \}\);/, "Review all never searches for it");
});
