/* A new Doc gets its underlines without a refresh (2.21.119). Owner,
 * 2026-12-23: "sometimes when you first type a wrong sentence, it flags but
 * doesnt underline, and you need to refresh the screen for it to underline".
 *
 * docs.new, "Blank document" and New in Drive open /document/create, and
 * Google writes /document/d/<id>/edit over that address with no new page
 * load. docs-hook.js was only registered for /document/d/…, so it was never
 * in that page: no text layer, no underline, until a refresh loaded the Doc
 * at its own address. models.test.js pins the manifest's addresses. */
import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { sliceBetween } from "./helpers/anchors.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SRC = readFileSync(path.join(HERE, "..", "..", "extension", "content.js"), "utf8");
const HOOK = readFileSync(path.join(HERE, "..", "..", "extension", "docs-hook.js"), "utf8");

function page(pathname) {
  let now = 0, id = 0;
  const timers = new Map();
  const ctx = vm.createContext({
    location: { pathname }, Date: { now: () => now },
    setInterval: (fn, ms) => { timers.set(++id, { fn, ms }); return id; },
    clearInterval: (t) => timers.delete(t),
  });
  const { awaitNewDoc } = vm.runInContext(`${sliceBetween(SRC, "  const DOC_PATH =", "  if (harness || IS_DOCS) docsMode();")};({ awaitNewDoc })`, ctx);
  const run = (ms) => { for (let t = 0; t < ms; t += 250) { now += 250; for (const x of [...timers.values()]) x.fn(); } };
  return { awaitNewDoc, run, timers, go: (p) => { ctx.location.pathname = p; } };
}

test("a new Doc: Tracely waits at /create and starts once, when Google gives the Doc its address", () => {
  for (const [from, to] of [["/document/create", "/document/d/1AbC/edit"], ["/document/u/1/create", "/document/u/1/d/1AbC/edit"]]) {
    const p = page(from);
    let started = 0;
    assert.equal(p.awaitNewDoc(() => { started++; }), true);
    p.run(2000);
    assert.equal(started, 0, "no id yet");
    p.go(to);
    p.run(250);
    assert.equal(started, 1);
    assert.equal(p.timers.size, 0, "and stops looking");
    p.run(5000);
    assert.equal(started, 1);
  }
});

test("never on the list of Docs, and it gives up on a page that never becomes a Doc", () => {
  for (const at of ["/document/", "/document/u/0/", "/document/created-by-me"]) {
    const p = page(at);
    p.awaitNewDoc(() => assert.fail(at));
    p.go("/document/d/1AbC/edit");
    p.run(1000);
    assert.equal(p.timers.size, 0, at);
  }
  const p = page("/document/create");
  p.awaitNewDoc(() => assert.fail("no Doc"));
  p.run(121_000);
  assert.equal(p.timers.size, 0);
});

test("wiring: Docs mode waits when the page has no Doc id, and the constants are set before it can start", () => {
  assert.match(SRC, /if \(!DOC_ID\) \{ awaitNewDoc\(docsMode\); return; \}/);
  assert.ok(SRC.indexOf("const DOC_PATH =") < SRC.indexOf("if (harness || IS_DOCS) docsMode();"));
  // The hook asks for Docs' text layer whatever the address: nothing in it reads the Doc's id first.
  const top = HOOK.slice(0, HOOK.indexOf("window._docs_annotate_canvas_by_ext ="));
  assert.doesNotMatch(top.replace(/\/\*[\s\S]*?\*\//g, ""), /location\./);
});
