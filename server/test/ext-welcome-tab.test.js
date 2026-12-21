/* The extension's first run. 2.21.98 to 2.21.105 opened jointracely.com/welcome
 * on a first install (onboarding, 2026-12-19). Since 2.21.106 nothing opens
 * (owner, 2026-12-20: "when I unpack tracely, completely get rid of this
 * welcome onboarding"): not on an install, an update, or Chrome updating
 * itself. The install still drops a cached entitlement, so a switch between a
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

test("no install, update or Chrome update opens a tab", () => {
  for (const reason of ["install", "update", "chrome_update", "shared_module_update"]) {
    const w = loadWorker();
    w.fire({ reason, previousVersion: "2.21.105" });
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

test("the worker has no welcome page to open", () => {
  assert.doesNotMatch(SRC, /WELCOME_URL/);
  assert.doesNotMatch(SRC, /["'`]https:\/\/www\.jointracely\.com\/welcome/);
});
