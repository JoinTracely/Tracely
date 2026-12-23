/* The live check (server 2026-12-23, extension 2.21.121). Owner, 2026-12-23:
 * "is there a way we could have it check faster? Like grammarly does".
 * Measured on a 25-sentence essay: most answers were in at 5 s, and nothing
 * was underlined until 17 s. Pinned:
 *   - the server: a refusal is plain JSON before anything streams; a check
 *     streams checking → findings → done, done carrying /api/check's own body;
 *     the wrong-source answers are in both; the route is metered as a check;
 *   - the content script: each part is drawn as it arrives; what a lookup or a
 *     fix has since decided is not put back by the last answer; an older
 *     server is asked the old way; a check taken on and lost is never asked
 *     twice (it would pay twice);
 *   - a finished sentence or a paste is read at once, not on the timer's turn. */
import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import net from "node:net";
import { spawn } from "node:child_process";
import { readFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { sliceBetween } from "./helpers/anchors.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SRC = readFileSync(path.join(HERE, "..", "..", "extension", "content.js"), "utf8");
const BG = readFileSync(path.join(HERE, "..", "..", "extension", "background.js"), "utf8");
const SERVER = readFileSync(path.join(HERE, "..", "server.js"), "utf8");
const plain = (v) => JSON.parse(JSON.stringify(v));

/* ── the server, for real (mock mode: no model, no key) ─────────────────── */

const freePort = () => new Promise((resolve, reject) => {
  const probe = net.createServer();
  probe.unref();
  probe.on("error", reject);
  probe.listen(0, "127.0.0.1", () => { const { port } = probe.address(); probe.close(() => resolve(port)); });
});
let BASE, child;
test.before(async () => {
  for (let attempt = 0; attempt < 5; attempt++) {
    const port = await freePort();
    BASE = `http://127.0.0.1:${port}`;
    let exited = false;
    child = spawn(process.execPath, [path.join(HERE, "..", "server.js")], {
      env: { ...process.env, TRACELY_MOCK: "1", PORT: String(port), TRACELY_DATA_DIR: mkdtempSync(path.join(tmpdir(), "tracely-livecheck-")), SUPABASE_URL: "https://livecheck-test.invalid", SUPABASE_ANON_KEY: "anon", TRACELY_LLM_PROVIDER: "" },
      stdio: ["ignore", "pipe", "pipe"],
    });
    child.on("exit", () => { exited = true; });
    for (let i = 0; i < 100 && !exited; i++) {
      try { if ((await fetch(`${BASE}/api/status`)).ok && !exited) return; } catch { /* not up yet */ }
      await new Promise((r) => setTimeout(r, 50));
    }
    child.kill();
  }
  throw new Error("server did not start");
});
test.after(() => child?.kill());
const post = (p, body, install) => fetch(`${BASE}${p}`, { method: "POST", headers: { "Content-Type": "application/json", "X-Tracely-Install": install }, body: JSON.stringify(body) });
const { sseEvents } = vm.runInContext(`${sliceBetween(SRC, "  function sseEvents(buffer) {", "  async function apiStream(")} ({ sseEvents })`, vm.createContext({}));

const TEXT = "Tom Wolfe's book follows the first American astronauts (Wolfe). Around 600 million people watched the Moon landing on television (Wolfe). The Moon orbits the Earth.\n\nWorks Cited\nWolfe, Tom. The Right Stuff. Farrar, Straus and Giroux, 1979.";
const SENTENCES = ["Tom Wolfe's book follows the first American astronauts (Wolfe).", "Around 600 million people watched the Moon landing on television (Wolfe).", "The Moon orbits the Earth."].map((text, i) => ({ id: `s${i}`, text }));

test("server: a check streams checking, its findings, then done with /api/check's own body", async () => {
  const body = { text: TEXT, sentences: SENTENCES, citeFit: true };
  const res = await post("/api/check/stream", body, "livecheck-1");
  assert.equal(res.status, 200);
  assert.match(res.headers.get("content-type"), /^text\/event-stream/);
  assert.match(res.headers.get("cache-control"), /no-transform/, "compression must not hold the events back");
  const { events, rest } = sseEvents(await res.text());
  assert.equal(rest, "");
  const types = plain(events).map((e) => e.type);
  assert.equal(types[0], "checking");
  assert.equal(types.at(-1), "done");
  assert.ok(types.slice(1, -1).length > 0 && types.slice(1, -1).every((t) => t === "findings"));
  const old = await (await post("/api/check", body, "livecheck-2")).json();
  const { type, ms, ...done } = plain(events.at(-1));
  const { ms: oldMs, ...was } = old;
  assert.deepEqual(done, was, "the same answer, the same fields");
  const sent = new Map();
  for (const ev of events.slice(1, -1)) for (const f of ev.findings) sent.set(f.id, f);
  assert.deepEqual(plain(SENTENCES.map((s) => sent.get(s.id))), done.findings, "what was sent on the way, the last word on each, is the answer");
});

test("server: a refusal answers as plain JSON with its status; Explain in depth stays on /api/check", async () => {
  for (const body of [{ text: "", sentences: [] }, { text: "The Moon orbits the Earth.", sentences: [{ id: "a", text: "The Moon orbits the Earth." }], deep: true }]) {
    const res = await post("/api/check/stream", body, "livecheck-3");
    assert.equal(res.status, 400);
    assert.match(res.headers.get("content-type"), /json/);
    assert.equal((await res.json()).error.kind, "bad_request");
  }
});

test("server: the route is the extension's, metered, gated and billed as a check", () => {
  for (const set of ["EXTENSION_API", "PAID_ROUTES", "MODEL_ROUTES", "EXTENSION_MODEL_ROUTES"]) {
    const from = SERVER.indexOf(`const ${set} = new Set([`);
    const line = SERVER.slice(from, SERVER.indexOf("]);", from));
    assert.ok(line.includes('"/api/check/stream"') && line.includes('"/api/check"'), set);
  }
  const worst = (r) => SERVER.match(new RegExp(`"${r}": (\\{[^}]+\\})`))[1];
  assert.equal(worst("/api/check/stream"), worst("/api/check"), "the same worst case is held");
  assert.match(BG, /const API_PATHS = new Set\(\[[^\]]*"\/api\/check\/stream"/);
  assert.match(BG, /const STREAM_PATHS = new Set\(\[[^\]]*"\/api\/check\/stream"/);
});

/* ── the content script: stream, fall back, never pay twice ─────────────── */

function streamBody(text) {
  const enc = new TextEncoder().encode(text);
  let sent = false;
  return { getReader: () => ({ read: async () => (sent ? { done: true } : (sent = true, { done: false, value: enc })) }) };
}
const jsonRes = (status, body) => ({ ok: status < 400, status, body: null, json: async () => body });
const wire = (...events) => ({ ok: true, status: 200, body: streamBody(events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join("")), json: async () => ({}) });
function loadTransport(fetchImpl, liveCheck = true) {
  const calls = [];
  const ctx = vm.createContext({
    SERVER: "http://localhost:4477", useRelay: false, chrome: undefined, TextDecoder, TextEncoder, console, FEATURES: { liveCheck },
    fetch: async (url, init) => { calls.push({ url: String(url).replace("http://localhost:4477", ""), body: init?.body ? JSON.parse(init.body) : null }); return fetchImpl(String(url)); },
  });
  const X = vm.runInContext(`${sliceBetween(SRC, "  async function api(path, body) {", '  /* "Find the cited work": one /api/compare-source call')} ({ checkSentences })`, ctx);
  return { X, calls };
}

test("content: each part of the check is heard in order, and its answer is done's body", async () => {
  const a = { id: "a", verdict: "accurate" }, b = { id: "b", verdict: "false" };
  const { X, calls } = loadTransport(() => wire({ type: "checking" }, { type: "findings", findings: [b] }, { type: "findings", findings: [a] }, { type: "done", findings: [a, b], plan: "free" }));
  const heard = [];
  assert.deepEqual(plain(await X.checkSentences({ text: "t" }, (l) => heard.push(l.map((f) => f.id)))), { findings: [a, b], plan: "free" });
  assert.deepEqual(plain(heard), [["b"], ["a"]]);
  assert.deepEqual(calls.map((c) => c.url), ["/api/check/stream"]);
});

test("the two together: the content script reads the real server, one answer for every sentence", async () => {
  const { X, calls } = loadTransport(async (url) => post(new URL(url).pathname, calls.at(-1).body, "livecheck-4"));
  const heard = [];
  const data = await X.checkSentences({ text: TEXT, sentences: SENTENCES, citeFit: true }, (l) => heard.push(...l.map((f) => f.id)));
  assert.deepEqual(calls.map((c) => c.url), ["/api/check/stream"]);
  assert.deepEqual(plain(data.findings.map((f) => f.id)), SENTENCES.map((x) => x.id));
  assert.deepEqual([...new Set(heard)].sort(), SENTENCES.map((x) => x.id));
});

test("content: an older server is asked the old way, once and then always; switched off, always", async () => {
  for (const refusal of [jsonRes(404, { error: { kind: "not_found", message: "Not found" } }), jsonRes(403, { error: { kind: "forbidden", message: "Origin not allowed for this endpoint" } })]) {
    const { X, calls } = loadTransport((url) => (url.endsWith("/stream") ? refusal : jsonRes(200, { findings: [] })));
    await X.checkSentences({ text: "c" });
    await X.checkSentences({ text: "d" });
    assert.deepEqual(calls.map((c) => c.url), ["/api/check/stream", "/api/check", "/api/check"]);
    assert.deepEqual(calls[1].body, { text: "c" }, "the same request");
  }
  const off = loadTransport(() => jsonRes(200, { findings: [] }), false);
  await off.X.checkSentences({ text: "c" });
  assert.deepEqual(off.calls.map((c) => c.url), ["/api/check"]);
});

test("content: a check the server took on and lost, or refused for quota, is an error, never asked again", async () => {
  const lost = wire({ type: "checking" }, { type: "error", status: 502, error: { kind: "truncated", message: "Too long" } });
  const cut = wire({ type: "checking" });
  const quota = jsonRes(429, { error: { kind: "plan_limit", message: "Used up" } });
  for (const [res, kind] of [[lost, "truncated"], [cut, "server"], [quota, "plan_limit"]]) {
    const { X, calls } = loadTransport(() => res);
    await assert.rejects(X.checkSentences({ text: "c" }), (err) => err.kind === kind);
    assert.equal(calls.length, 1, kind);
  }
});

/* ── one read of a Doc, or of a field, with a check that answers in parts ── */

// cycle() with every name it uses answered: the ones given, and a do-nothing function for the rest.
function runCycle(mode, given) {
  const from = mode === "docs" ? "    async function cycle() {\n      if (orphaned || inflight || document.hidden) return;" : "    async function cycle() {\n      if (orphaned || inflight || document.hidden || tracelyPaused()) return;";
  const body = sliceBetween(SRC, from, mode === "docs" ? "    function currentIssues() {" : "\n    }\n") + (mode === "docs" ? "" : "\n    }\n");
  const scope = { orphaned: false, inflight: false, lastCheckFailed: false, sentenceWaiting: false, docsOn: true, editedHashes: new Map(), heldHashes: new Map(), ...given };
  const names = new Proxy(scope, {
    has: (t, k) => typeof k === "string" && k !== "scope" && (k in t || !(k in globalThis)),
    get: (t, k) => (k === Symbol.unscopables ? undefined : k in t ? t[k] : () => undefined),
  });
  return { scope, cycle: new Function("scope", `with (scope) { ${body}\n return cycle; }`)(names) };
}
for (const mode of ["docs", "field"]) {
  test(`${mode}: each part is drawn as it arrives, and the last answer never puts back what has moved on since`, async () => {
    const segs = ["one", "two", "three"].map((h) => ({ hash: h, text: `Sentence ${h}.`, checkable: true }));
    const cache = new Map(), log = [];
    const f = (id, verdict) => ({ id, verdict, explanation: "", revision: "", confidence: "high" });
    const { scope, cycle } = runCycle(mode, {
      cache, FEATURES: {}, WRITING_KINDS: { essay: {} }, docPref: () => ({ kind: "essay" }), settings: {}, LOOKUP: { perCheck: 5 },
      MAX_SENTENCES_PER_CHECK: 40, checkSize: 40, MAX_INPUT_CHARS: 1000, sentencesChecked: 0, docText: "", fieldText: "", CHECK_MODEL: "m",
      document: { hidden: false }, widget: {}, tracked: { isConnected: true }, segments: segs, prevHashes: new Set(),
      siteEnabled: () => true, fieldEligible: () => true, tracelyPaused: () => false, docQuiet: () => false,
      getDocText: async () => "text", readField: () => "text", segmentText: () => segs, uncheckedSegments: () => segs, usableRevision: () => "", askedFit: () => ({}),
      currentIssues: () => [], activeFlowIssues: () => [], nextCheckSize: (n) => n,
      render: () => log.push(`draw ${[...cache.keys()].join(",")}`), autoFindSources: (_l, early) => log.push(early ? "look up statistics" : "look up"),
      checkSentences: async (_body, onFindings) => {
        onFindings([f("two", "questionable")]);
        cache.set("two", { verdict: "unverified", lookup: "unverified" }); // its lookup came back while the rest was checked
        onFindings([f("one", "accurate")]);
        return { findings: [f("one", "wrong_source"), f("two", "questionable"), f("three", "false")] };
      },
    });
    await cycle();
    assert.equal(scope.statusKind, "idle", scope.statusMsg);
    assert.ok(log.indexOf("draw two") >= 0 && log.indexOf("draw two") < log.indexOf("draw two,one"), log.join(" | "));
    assert.equal(log.filter((l) => l === "look up statistics").length, 2);
    assert.equal(log.filter((l) => l === "look up").length, 1, "the rest once, at the end");
    assert.equal(cache.get("two").verdict, "unverified", "what the lookup decided stays");
    assert.equal(cache.get("one").verdict, "wrong_source", "a later answer replaces an earlier one");
    assert.equal(cache.get("three").verdict, "false");
  });
}

/* ── a finished sentence is read at once ────────────────────────────────── */

const T = vm.runInContext(`${sliceBetween(SRC, "  const SENTENCE_READ_MS = {", "\n  }\n")}\n  }\n ({ SENTENCE_READ_MS, READ_FLOOR_MS, endsSentence, inputEndsSentence, sentenceReadIn })`, vm.createContext({}));

test("what counts as finishing a sentence: its mark, Enter, a paste; not a letter, a space or a deletion", () => {
  for (const e of [{ key: "." }, { key: "?" }, { key: "!" }, { key: "Enter" }, { key: "v", ctrlKey: true }, { key: "V", metaKey: true, shiftKey: true }]) assert.equal(!!T.endsSentence(e), true, JSON.stringify(e));
  for (const e of [{ key: "a" }, { key: " " }, { key: "v" }, { key: "Backspace" }, {}]) assert.equal(!!T.endsSentence(e), false, JSON.stringify(e));
  for (const e of [{ inputType: "insertText", data: "." }, { inputType: "insertText", data: ".”" }, { inputType: "insertParagraph" }, { inputType: "insertFromPaste", data: null }]) assert.equal(T.inputEndsSentence(e), true, JSON.stringify(e));
  for (const e of [{ inputType: "insertText", data: "a" }, { inputType: "deleteContentBackward", data: null }, {}]) assert.equal(T.inputEndsSentence(e), false, JSON.stringify(e));
});

test("it is read at once, after a running check, never twice within the floor, and never when reading is off", () => {
  const now = 1_000_000;
  assert.equal(T.sentenceReadIn(now, { inflight: false, blocked: false, lastReadEnd: now - 5000, wait: 0 }), 0);
  assert.equal(T.sentenceReadIn(now, { inflight: true, blocked: false, lastReadEnd: now - 5000, wait: 0 }), "after");
  assert.equal(T.sentenceReadIn(now, { inflight: false, blocked: false, lastReadEnd: now - 200, wait: 0 }), T.READ_FLOOR_MS - 200);
  assert.equal(T.sentenceReadIn(now, { inflight: true, blocked: true, lastReadEnd: 0, wait: 0 }), null, "Google asked us to wait, a failed check, a hidden tab: the timer's turn");
});

test("wired: a Doc's keys and a field's input ask for it, and a check that ends runs the one that waited", () => {
  assert.match(SRC, /if \(inputEndsSentence\(e\)\) sentenceDone\(\);/);
  assert.match(SRC, /blocked: orphaned \|\| document\.hidden \|\| lastCheckFailed \|\| Date\.now\(\) < exportPausedUntil/, "Google's own limit is kept to");
  assert.equal((SRC.match(/if \(sentenceWaiting\) \{ sentenceWaiting = false; sentenceDone\(0, 0\); \}/g) || []).length, 2);
});
