/* What opens when the extension is installed. 2.21.98 to 2.21.105 opened
 * jointracely.com/welcome, and 2.21.106 to 2.21.126 nothing. Since 2.21.127 a
 * first install opens the extension's own first page, once (owner, 2026-12-25;
 * ext-onboarding.test.js), and an update or Chrome updating itself still opens
 * nothing. The install still drops a cached entitlement, so a switch between a
 * store copy and a test build never waits out the other build's plan. */
import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const EXT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "extension");
const SRC = readFileSync(path.join(EXT, "background.js"), "utf8");

function loadWorker() {
  let installed = null;
  const opened = [];
  const writes = [];
  const chrome = {
    runtime: { id: "x", getURL: (p) => `chrome-extension://x/${p}`, onMessage: { addListener() {} }, onInstalled: { addListener: (fn) => { installed = fn; } } },
    storage: { local: { async get() { return {}; }, async set(v) { writes.push(v); }, async remove() {} } },
    management: { async getSelf() { return { id: "x", installType: "normal" }; } },
    identity: {},
    tabs: { create(opts) { opened.push(opts.url); return Promise.resolve({ id: 1 }); } },
  };
  const ctx = vm.createContext({ chrome, fetch: async () => ({ ok: true, status: 200, json: async () => ({}) }), console, URL, URLSearchParams, AbortSignal, crypto: globalThis.crypto, setInterval: () => 0, setTimeout, clearTimeout });
  vm.runInContext(SRC, ctx, { filename: "background.js" });
  return { fire: (details) => installed(details), opened, writes };
}

test("a first install opens the first page, once", () => {
  const w = loadWorker();
  w.fire({ reason: "install" });
  assert.deepEqual(w.opened, ["chrome-extension://x/onboarding.html"]);
});

test("no update or Chrome update opens a tab", () => {
  for (const reason of ["update", "chrome_update", "shared_module_update"]) {
    const w = loadWorker();
    w.fire({ reason, previousVersion: "2.21.126" });
    assert.deepEqual(w.opened, [], reason);
  }
  const none = loadWorker();
  none.fire(undefined);
  assert.deepEqual(none.opened, []);
});

test("an install still drops the cached entitlement", () => {
  const w = loadWorker();
  w.fire({ reason: "install" });
  assert.ok(w.writes.some((v) => v && "entitlement" in v && v.entitlement === null));
});

test("the worker never opens the website's old welcome page", () => {
  assert.doesNotMatch(SRC, /WELCOME_URL/);
  assert.doesNotMatch(SRC, /["'`]https:\/\/www\.jointracely\.com\/welcome/);
});
