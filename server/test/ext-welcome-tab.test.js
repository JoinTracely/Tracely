/* The extension's first run (onboarding, 2026-12-19): a first install opens
 * jointracely.com/welcome, where the free month from /start's link is claimed
 * and a first citation shown. An update, or Chrome updating itself, opens
 * nothing: a tab on every release would be noise. */
import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const EXT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "extension");

function loadWorker({ createThrows = false } = {}) {
  let installed = null;
  const opened = [];
  const chrome = {
    runtime: { id: "x", getURL: (p) => `chrome-extension://x/${p}`, onMessage: { addListener() {} }, onInstalled: { addListener: (fn) => { installed = fn; } } },
    storage: { local: { async get() { return {}; }, async set() {}, async remove() {} } },
    management: { async getSelf() { return { id: "x", installType: "normal" }; } },
    identity: {},
    tabs: { create(opts) { if (createThrows) throw new Error("no tabs"); opened.push(opts.url); return Promise.resolve({ id: 1 }); } },
  };
  const ctx = vm.createContext({ chrome, fetch: async () => ({ ok: true, status: 200, json: async () => ({}) }), console, URL, URLSearchParams, AbortSignal, crypto: globalThis.crypto, setInterval: () => 0, setTimeout, clearTimeout });
  vm.runInContext(readFileSync(path.join(EXT, "background.js"), "utf8"), ctx, { filename: "background.js" });
  return { fire: (details) => installed(details), opened };
}

test("a first install opens the welcome page; an update or a Chrome update does not", () => {
  const w = loadWorker();
  w.fire({ reason: "install" });
  assert.deepEqual(w.opened, ["https://www.jointracely.com/welcome/"]);
  for (const reason of ["update", "chrome_update", "shared_module_update"]) {
    const u = loadWorker();
    u.fire({ reason, previousVersion: "2.21.96" });
    assert.deepEqual(u.opened, [], reason);
  }
  const none = loadWorker();
  none.fire(undefined);
  assert.deepEqual(none.opened, []);
});

test("a tab that can't be opened is not an error", () => {
  const w = loadWorker({ createThrows: true });
  assert.doesNotThrow(() => w.fire({ reason: "install" }));
});
