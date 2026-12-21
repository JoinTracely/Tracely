/* "Find a source" always does what it says. Owner, 2026-10-13: "find a source
 * action button doesnt work properly". Three things made it look dead:
 *   - a press while Tracely's own "Needs evidence" search ran (EVIDENCE_FIRST)
 *     found the one search slot taken and was refused without a word: the
 *     card flipped back, the panel button did nothing;
 *   - a search that failed said so only in the panel's status line, never in
 *     the card that asked (production's OpenAI key was rejected that day, so
 *     every search failed);
 *   - on a "Needs evidence" sentence whose own search found nothing, the
 *     button opened that same empty answer instead of searching again.
 * Both modes' fetchSources run here as they are in content.js. */
import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { sliceBetween } from "./helpers/anchors.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SRC = readFileSync(path.join(HERE, "..", "..", "extension", "content.js"), "utf8");
const fn = (from) => `${sliceBetween(SRC, from, "\n  }\n")}\n  }\n`;
const HELPERS = `${fn("  function offlineError(err) {")}${fn("  function searchFailureNote(err) {")}${fn('  function failureStatus(err, what = "check") {')}`;

// The search the page would make, held open until the test settles it.
const STUBS = `
  const sourceFailures = new Map(), sourcesMap = new Map(), cache = new Map();
  let sourcesInflight = 0, statusKind = "idle", statusMsg = "", searchesOut = false;
  const needsSignIn = () => false; // signed in (content.js tier): ext-search-gates.test.js has the signed-out half
  const segments = [{ hash: "a", text: "Sleep improves memory." }, { hash: "b", text: "Teenagers sleep less than adults." }];
  const docText = "doc", fieldText = "field", CHECK_MODEL = "m";
  const searchContext = (text) => text; // shared helpers; ext-search-context.test.js tests the real one
  const render = () => {}, renderPopSources = () => {}, persistCaches = () => {}, noteSourcesReady = () => {};
  const backingSources = (s) => ({ list: s ?? [], unbacked: 0, unread: [], partial: null });
  const calls = [];
  const searchSources = (body) => new Promise((resolve, reject) => calls.push({ body, resolve, reject }));
  const api = (p, body) => searchSources(body);
  ${sliceBetween(SRC, "  /* ── the live search, drawn", "  /* ── the widget's chrome, from Figma")}
`;
const EXPORTS = `({ fetchSources, sourcesMap, sourceFailures, calls, state: () => ({ sourcesInflight, statusKind, statusMsg }) })`;

function docs() {
  const body = sliceBetween(SRC, "    async function fetchSources(hash, auto = false, { batch = false } = {}) {", '    /* "Keep writing": a search goes on with its card closed');
  return vm.runInContext(`${STUBS}${HELPERS}${body}${EXPORTS}`, vm.createContext({ setTimeout, requestAnimationFrame: setTimeout }));
}
function field() {
  const body = sliceBetween(SRC, "    async function fetchSources(hash, auto = false) {", "    // Auto-sources — same toggle and rolling-hour guard as docs mode.");
  return vm.runInContext(`${STUBS}${HELPERS}${body}${EXPORTS}`, vm.createContext({ setTimeout }));
}
const settle = () => new Promise((r) => setTimeout(r, 0));
const NO_KEY = Object.assign(new Error("OpenAI rejected the API key."), { kind: "no_key", status: 503 });

for (const [mode, make] of [["Docs", docs], ["field", field]]) {
  test(`${mode}: a press while Tracely's own search runs starts its own search`, async () => {
    const X = make();
    X.fetchSources("a", true); // the automatic "Needs evidence" search
    assert.equal(X.calls.length, 1);
    const started = X.fetchSources("b"); // the writer's press on another sentence
    assert.equal(X.calls.length, 2, "the press was refused while the automatic search ran");
    assert.equal(X.sourcesMap.get("b")?.loading, true, "the card has nothing to show while it searches");
    assert.notEqual(await Promise.race([started, settle().then(() => "pending")]), false);
    X.calls[1].resolve({ sources: [{ url: "https://x.org", title: "X" }] });
    X.calls[0].resolve({ sources: [] });
    await settle();
    assert.equal(X.sourcesMap.get("b").list.length, 1);
    assert.equal(X.state().sourcesInflight, 0);
  });

  test(`${mode}: an automatic search waits for the writer's, never the other way round`, async () => {
    const X = make();
    X.fetchSources("a");
    const auto = await Promise.race([X.fetchSources("b", true), settle().then(() => "pending")]);
    assert.equal(X.calls.length, 1, "the automatic search ran beside the writer's");
    assert.notEqual(auto, "pending", "it gave way at once (autoFindSources waits and tries again)");
    X.fetchSources("b"); // a second press runs too
    assert.equal(X.calls.length, 2);
  });

  test(`${mode}: a failed search says why, in the card that asked, until the next search`, async () => {
    const X = make();
    X.fetchSources("a");
    X.calls[0].reject(NO_KEY);
    await settle();
    assert.equal(X.sourcesMap.has("a"), false);
    const f = X.sourceFailures.get("a");
    assert.equal(f?.auto, false);
    assert.equal(f.note, "Searching is slow right now. Try again in a moment.", "calm, and what to do (2026-12-17)");
    assert.equal(X.state().sourcesInflight, 0, "a failure left the count up");
    X.fetchSources("a"); // Search again
    assert.equal(X.sourceFailures.has("a"), false, "the old reason is gone once the new search starts");
  });

  test(`${mode}: an automatic search's failure is kept, marked, and not reported in the status line`, async () => {
    const X = make();
    X.fetchSources("a", true);
    X.calls[0].reject(NO_KEY);
    await settle();
    assert.equal(X.sourceFailures.get("a")?.auto, true);
    assert.equal(X.state().statusKind, "idle");
  });
}

test("Docs: a found list is never searched twice", async () => {
  const X = docs();
  X.sourcesMap.set("a", { loading: false, list: [{ url: "https://x.org" }] });
  assert.equal(await X.fetchSources("a"), true);
  assert.equal(X.calls.length, 0);
});

test("field: a found list is never searched twice (it used to pay again)", async () => {
  const X = field();
  X.sourcesMap.set("a", { loading: false, list: [{ url: "https://x.org" }] });
  await X.fetchSources("a");
  assert.equal(X.calls.length, 0);
});

test("the reason in calm words: the plan's limit as the server says it, everything else what to do next (2026-12-17)", () => {
  // Owner, 2026-12-17: "get rid of red text errors … generate better error messages for everything".
  const X = vm.runInContext(`${HELPERS} ({ searchFailureNote, failureStatus })`, vm.createContext({}));
  const note = (e) => X.searchFailureNote(e);
  assert.equal(note({ kind: "plan_limit", message: "You've used today's 5 source searches." }), "You've used today's 5 source searches.", "it says when they come back");
  assert.equal(note({ kind: "rate_limit", message: "Slow down a moment — too many requests in the last minute." }), "Lots of searches right now. Try again in a few minutes.");
  assert.equal(note({ kind: "budget", message: "x" }), "Searching is paused for today. Fact-checking still works.");
  assert.equal(note(new TypeError("Failed to fetch")), "You're offline. Search again when you're back.");
  assert.equal(note({ kind: "no_engine", offline: true }), "You're offline. Search again when you're back.");
  for (const e of [{ kind: "no_key", message: "OpenAI rejected the API key." }, { kind: "server", message: "x" }, { status: 502, message: "Bad gateway" }, { kind: "bad_request", message: "claim is required" }, null]) {
    assert.equal(note(e), "Searching is slow right now. Try again in a moment.", JSON.stringify(e));
  }
  // The panel's status line: never the provider's words ("try a smaller portion of text"), never red.
  const st = (e, w) => X.failureStatus(e, w);
  assert.equal(st({ kind: "timeout", message: "The model took too long to answer — try a smaller portion of text." }), "Still checking. Long passages take a moment.");
  assert.equal(st({ kind: "truncated", message: "The fact check response was truncated — try a smaller portion of text." }), "Still checking. Long passages take a moment.");
  assert.equal(st({ kind: "no_engine", offline: true }), "Reconnecting. Checks resume on their own.");
  assert.equal(st(new Error("Extension context invalidated — the extension was reloaded.")), "Tracely updated. Refresh this page to keep going.");
  assert.equal(st({ kind: "plan_limit", message: "You've used today's checks." }), "You've used today's checks.");
  assert.equal(st({ kind: "budget" }), "Paused for now. Checks resume soon.");
  assert.equal(st({ kind: "server" }, "search"), "Searching is slow right now. Try again in a moment.");
});

test("the cards say it: the hover card's failed state and both panels read the reason", () => {
  // (Between them since 2.21.65: signed out, or out of searches, says that instead — ext-search-gates.test.js.)
  assert.match(SRC, /const failed = !s && st\.searched \? sourceFailures\.get\(hash\) : null;\n\s+\/\/ Signed out, or out of searches:[\s\S]{0,1600}?\n\s+if \(failed \|\| \(!s && !sourcesInflight && st\.searched\)\) \{\n\s+put\(dmHead\(DM\.hint, POP_COPY\.searchFailed\), dmBody\(failed\?\.note \|\| POP_COPY\.searchSlow\)/, "grey: colour means a finding");
  // The panels show the writer's own failures, not an automatic one nobody asked for.
  assert.equal((SRC.match(/const failed = st \? null : sourceFailures\.get\(seg\.hash\);\n\s+if \(failed && !failed\.auto\) \{/g) || []).length, 2);
});

test("a 'Needs evidence' card whose own search found nothing searches again on Find a source", () => {
  assert.match(SRC, /const evEmpty = evDone && !evOpen;/);
  assert.match(SRC, /if \(ev && !evEmpty\) \{ setStep\(hash, \{ step: "sources", searched: true \}\); return; \}\n\s+if \(evEmpty && sourcesMap\.get\(hash\) === ev\) sourcesMap\.delete\(hash\);\n\s+\/\/ The search marks itself in flight/);
});
