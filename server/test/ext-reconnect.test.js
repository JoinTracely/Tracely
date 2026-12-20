/* "Tracely is offline" that wasn't (owner, 2026-12-17: "find ways to
   minimize errors a lot"). background.js probes the server and, failing,
   answered every call with "offline" for the next minute. The hosted server
   had the local one's 1.5 s, so a slow network or a server waking up was
   an outage; and a call whose connection dropped once was too. */
import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { sliceBetween } from "./helpers/anchors.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const BG = readFileSync(path.join(HERE, "..", "..", "extension", "background.js"), "utf8").replace(/\r\n/g, "\n");
const CONTENT = readFileSync(path.join(HERE, "..", "..", "extension", "content.js"), "utf8");

function world(answers) {
  const asked = [];
  const ctx = vm.createContext({
    Date,
    // An unpacked build: only it asks the local server first (security review, 2026-12-20; extension-beta.test.js).
    chrome: { management: { getSelf: async () => ({ installType: "development" }) } },
    AbortSignal: { timeout: (ms) => ({ ms }) },
    fetch: async (url, { signal }) => {
      asked.push({ url, ms: signal.ms });
      const a = answers.shift();
      if (a === "down") throw new TypeError("Failed to fetch");
      return { ok: true };
    },
  });
  const code = `
    const LOCAL_SERVER = "http://localhost:4477", HOSTED_SERVER = "https://api.jointracely.com";
    let SERVER = HOSTED_SERVER;
    ${sliceBetween(BG, "const PROBE_INTERVAL_MS = 60_000;", "/* A hand copy of lib/llm.js's MODEL_TIERS")}
    ${sliceBetween(BG, "let serverUp = null; // null = never probed", "probeServer(); // top level")}
    ({ probeServer, serverReachable, state: () => ({ serverUp, lastProbeAt, SERVER }), set: (o) => { if ("serverUp" in o) serverUp = o.serverUp; if ("lastProbeAt" in o) lastProbeAt = o.lastProbeAt; } })`;
  return { X: vm.runInContext(code, ctx), asked };
}

test("the hosted server gets 5 s to answer the probe; the local one 1.5 s", async () => {
  const { X, asked } = world(["down", "up"]);
  assert.equal(await X.probeServer(), true);
  assert.deepEqual(asked.map((a) => [a.url.replace(/\/api\/status$/, ""), a.ms]), [["http://localhost:4477", 1500], ["https://api.jointracely.com", 5000]]);
  assert.equal(X.state().SERVER, "https://api.jointracely.com");
});

test("down, it is asked again after 10 s, not a minute; up, once a minute", async () => {
  const { X, asked } = world([]);
  X.set({ serverUp: false, lastProbeAt: Date.now() - 11_000 });
  await X.serverReachable();
  assert.equal(asked.length, 1, "re-probed after PROBE_RETRY_MS");
  const up = world([]);
  up.X.set({ serverUp: true, lastProbeAt: Date.now() - 11_000 });
  await up.X.serverReachable();
  assert.equal(up.asked.length, 0, "a server that answered is trusted for the interval");
  const fresh = world([]);
  fresh.X.set({ serverUp: false, lastProbeAt: Date.now() - 2_000 });
  await fresh.X.serverReachable();
  assert.equal(fresh.asked.length, 0, "not on every call while it is down");
});

test("wired: a call whose connection dropped probes again and is sent once more; offline says it is reconnecting", () => {
  assert.match(BG, /serverUp = null;\n\s+if \(await probeServer\(\)\) \{\n\s+try \{\n\s+const \{ authToken \} = await getAuth\(\);\n\s+sendResponse\(await relay\(msg\.path, msg\.body, \{ token: authToken \}\)\);\n\s+return;\n\s+\} catch \{ serverUp = false; lastProbeAt = Date\.now\(\); \}/);
  assert.equal(BG.split('message: "Reconnecting to Tracely. Checks resume on their own."').length - 1, 2, "the one-shot relay and the stream");
  assert.doesNotMatch(BG, /Tracely is offline — the server did not answer/);
  // The panel: the same words, never red (content.js failureStatus, .status.error).
  assert.match(CONTENT, /if \(err\?\.kind === "no_engine" \|\| offlineError\(err\)\) return "Reconnecting\. Checks resume on their own\.";/);
  assert.match(CONTENT, /\.status\.error \{ color: var\(--w-faint\); \}/);
});
