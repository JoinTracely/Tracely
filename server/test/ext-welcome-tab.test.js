/* What opens when the extension is installed. 2.21.98 to 2.21.105 opened
 * jointracely.com/welcome, and 2.21.106 to 2.21.126 nothing. Since 2.21.127 a
 * first install opens the extension's own first page, once (owner, 2026-12-25;
 * ext-onboarding.test.js), and an update or Chrome updating itself still opens
 * nothing. Since 2.21.129 it shows at jointracely.com/welcome, which frames
 * that page, and opens by itself when the site doesn't. The install still
 * drops a cached entitlement, so a switch between a store copy and a test build
 * never waits out the other build's plan. */
import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const EXT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "extension");
const SRC = readFileSync(path.join(EXT, "background.js"), "utf8");

function loadWorker({ closed = false } = {}) {
  let installed = null, heard = null, late = null;
  const opened = [];
  const moved = [];
  const writes = [];
  const chrome = {
    runtime: { id: "x", getURL: (p) => `chrome-extension://x/${p}`, onMessage: { addListener: (fn) => { heard = fn; } }, onInstalled: { addListener: (fn) => { installed = fn; } } },
    storage: { local: { async get() { return {}; }, async set(v) { writes.push(v); }, async remove() {} } },
    management: { async getSelf() { return { id: "x", installType: "normal" }; } },
    identity: {},
    tabs: {
      create(opts) { opened.push(opts.url); return Promise.resolve({ id: 7 }); },
      update(id, { url }) { moved.push([id, url]); return closed ? Promise.reject(new Error("No tab with id: 7.")) : Promise.resolve({ id }); },
    },
  };
  const ctx = vm.createContext({ chrome, fetch: async () => ({ ok: true, status: 200, json: async () => ({}) }), console, URL, URLSearchParams, AbortSignal, crypto: globalThis.crypto, setInterval: () => 0, setTimeout: (fn, ms, ...a) => { if (ms === 4000) late = () => fn(...a); return 1; }, clearTimeout });
  vm.runInContext(SRC, ctx, { filename: "background.js" });
  return { fire: (details) => installed(details), hear: (url, id) => heard({ type: "tracely-welcome-here" }, { url, tab: { id } }, () => {}), giveUp: () => late(), opened, moved, writes };
}
const settle = () => new Promise((r) => setImmediate(r));
const PAGE = "chrome-extension://x/onboarding.html";

test("a first install opens the first page at jointracely.com/welcome, once", async () => {
  const w = loadWorker();
  w.fire({ reason: "install" });
  await settle();
  w.hear(PAGE, 7);
  await settle();
  w.giveUp();
  await settle();
  assert.deepEqual(w.opened, ["https://www.jointracely.com/welcome"]);
  assert.deepEqual(w.moved, [], "it is up, so the tab stays where it is");
});

test("the page opens by itself when the website doesn't show it", async () => {
  const w = loadWorker();
  w.fire({ reason: "install" });
  await settle();
  w.hear("https://evil.example/", 7); // only the page itself can say it is up
  w.hear(PAGE, 8); // and only in that tab
  w.giveUp();
  await settle();
  assert.deepEqual(w.opened, ["https://www.jointracely.com/welcome"]);
  assert.deepEqual(w.moved, [[7, PAGE]]);
});

test("a tab closed before then stays closed", async () => {
  const w = loadWorker({ closed: true });
  w.fire({ reason: "install" });
  await settle();
  w.giveUp();
  await settle();
  assert.equal(w.opened.length, 1);
});

test("only Tracely's website can frame the page, and nothing else is open to a site", () => {
  const m = JSON.parse(readFileSync(path.join(EXT, "manifest.json"), "utf8"));
  assert.deepEqual(m.web_accessible_resources, [{ resources: ["onboarding.html"], matches: ["https://www.jointracely.com/*"] }]);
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
