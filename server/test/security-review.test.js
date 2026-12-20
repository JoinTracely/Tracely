/**
 * The security review of 2026-12-20 (owner: "make sure everything is
 * secure"). Each test names the hole it keeps shut.
 *
 * - lib/ipaddr.js: which addresses the page fetcher may connect to, and how a
 *   per-address limit keys an IPv6 caller (by its /64).
 * - The caller's address on Railway is X-Real-IP. Read through the hop count,
 *   every production request got a fresh key, so no per-address limit ever
 *   tripped.
 * - Claims by email trust Google's word only; a password sign-up for someone
 *   else's address gets nothing.
 * - A deployed server: no local web app, no /shared/ code, no test harness, no
 *   Docs bridge; nosniff and HSTS on every answer; the admin page only with
 *   its token, at its own path if one is set; wrong admin tokens are limited;
 *   /api/cite-url is not a free fetch proxy; a caller with no real account is
 *   limited per address.
 */
import test from "node:test";
import assert from "node:assert/strict";
import net from "node:net";
import http from "node:http";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SERVER = path.join(HERE, "..");
const DIR = mkdtempSync(path.join(tmpdir(), "tracely-security-"));
process.env.TRACELY_DATA_DIR = DIR;
process.on("exit", () => { try { rmSync(DIR, { recursive: true, force: true }); } catch {} });

const { isPrivateAddress, addressKey, expandIPv6 } = await import("../lib/ipaddr.js");
const { clientAddress, clientIpHeader, googleVouchedEmail, plausibleSessionToken } = await import("../lib/entitlement.js");
const { isPrivateIp } = await import("../lib/citeMeta.js");

// ── addresses ──────────────────────────────────────────────────────────────

test("isPrivateAddress: every range a fetch must not reach, wrappers of them included, and not a public address", () => {
  for (const ip of ["127.0.0.1", "10.1.2.3", "172.20.0.1", "192.168.0.1", "169.254.169.254", "100.100.100.100", "0.0.0.0",
    "198.18.0.1", "198.19.255.255", "192.0.0.1", "192.0.2.1", "198.51.100.1", "203.0.113.1", "224.0.0.1", "239.1.1.1", "240.0.0.1", "255.255.255.255",
    "::", "::1", "::ffff:127.0.0.1", "::ffff:7f00:1", "::127.0.0.1", "::7f00:1", "64:ff9b::7f00:1", "64:ff9b::10.0.0.1", "64:ff9b:1::1",
    "2002:7f00:1::1", "2002:a9fe:a9fe::1", "2001:0:4136:e378::1", "2001:db8::1", "fc00::1", "fd12:3456::1", "fe80::1", "fec0::1", "ff02::1",
    "[::1]", "fe80::1%eth0", "not an address", ""]) {
    assert.equal(isPrivateAddress(ip), true, ip);
    assert.equal(isPrivateIp(ip), true, `citeMeta: ${ip}`);
  }
  for (const ip of ["93.184.216.34", "8.8.8.8", "1.1.1.1", "172.32.0.1", "100.128.0.1", "198.20.0.1", "2606:4700::1111", "2a00:1450:4001::200e",
    "::ffff:8.8.8.8", "64:ff9b::808:808", "2002:808:808::1"]) {
    assert.equal(isPrivateAddress(ip), false, ip);
  }
});

test("expandIPv6 and addressKey: IPv4 as itself, mapped IPv4 as IPv4, IPv6 by its /64", () => {
  assert.deepEqual(expandIPv6("2001:db8::1"), [0x2001, 0xdb8, 0, 0, 0, 0, 0, 1]);
  assert.deepEqual(expandIPv6("::ffff:1.2.3.4"), [0, 0, 0, 0, 0, 0xffff, 0x102, 0x304]);
  assert.equal(expandIPv6("1.2.3.4"), null);
  assert.equal(addressKey("203.0.113.9"), "203.0.113.9");
  assert.equal(addressKey("::ffff:203.0.113.9"), "203.0.113.9");
  assert.equal(addressKey("2606:4700:10::6814:1"), "2606:4700:10:0::/64");
  assert.equal(addressKey("2606:4700:10:0:ffff:1:2:3"), addressKey("2606:4700:10::9"), "one /64 is one caller");
  assert.notEqual(addressKey("2606:4700:10:1::9"), addressKey("2606:4700:10::9"));
  assert.equal(addressKey(""), "");
});

test("the caller's address on Railway is X-Real-IP, and a caller's own copy of other headers changes nothing", () => {
  const saved = { ...process.env };
  try {
    delete process.env.TRACELY_TRUSTED_PROXY_HOPS;
    delete process.env.TRACELY_CLIENT_IP_HEADER;
    delete process.env.RAILWAY_PROJECT_ID;
    delete process.env.RAILWAY_ENVIRONMENT_ID;
    const req = (headers) => ({ headers, socket: { remoteAddress: "10.250.0.7" } });
    assert.equal(clientIpHeader(), "", "off Railway nothing is read from a header by default");
    assert.equal(clientAddress(req({ "x-real-ip": "198.51.100.7" })), "10.250.0.7");
    process.env.RAILWAY_PROJECT_ID = "p";
    assert.equal(clientIpHeader(), "x-real-ip");
    assert.equal(clientAddress(req({ "x-real-ip": "198.51.100.7", "x-forwarded-for": "1.1.1.1" })), "198.51.100.7");
    assert.equal(clientAddress(req({ "x-real-ip": "2606:4700:10::6814:1" })), "2606:4700:10:0::/64");
    assert.equal(clientAddress(req({ "x-real-ip": "junk" })), "10.250.0.7", "not an address: the socket, never the junk");
    process.env.TRACELY_CLIENT_IP_HEADER = "none";
    assert.equal(clientAddress(req({ "x-real-ip": "198.51.100.7" })), "10.250.0.7", "\"none\" turns the header off");
    process.env.TRACELY_CLIENT_IP_HEADER = "cf-connecting-ip";
    assert.equal(clientAddress(req({ "cf-connecting-ip": "203.0.113.5", "x-real-ip": "198.51.100.7" })), "203.0.113.5");
  } finally {
    for (const k of ["TRACELY_TRUSTED_PROXY_HOPS", "TRACELY_CLIENT_IP_HEADER", "RAILWAY_PROJECT_ID", "RAILWAY_ENVIRONMENT_ID"]) {
      if (k in saved) process.env[k] = saved[k]; else delete process.env[k];
    }
  }
});

// ── who vouches for an email ───────────────────────────────────────────────

test("googleVouchedEmail: a Google sign-in's address, and nothing for a password, email-link or anonymous account", () => {
  const google = { id: "u1", email: "Kid@Example.com", email_confirmed_at: "2026-12-01T00:00:00Z",
    app_metadata: { provider: "google", providers: ["google"] },
    identities: [{ provider: "google", identity_data: { email: "kid@example.com", email_verified: true } }] };
  assert.equal(googleVouchedEmail(google), "kid@example.com");
  assert.equal(googleVouchedEmail({ ...google, email_confirmed_at: null }), null);
  assert.equal(googleVouchedEmail({ ...google, is_anonymous: true }), null);
  const password = { ...google, app_metadata: { provider: "email", providers: ["email"] },
    identities: [{ provider: "email", identity_data: { email: "kid@example.com" } }] };
  assert.equal(googleVouchedEmail(password), null, "a password sign-up proves nothing about the address");
  const linked = { ...google, app_metadata: { provider: "email", providers: ["email", "google"] },
    identities: [...password.identities, ...google.identities] };
  assert.equal(googleVouchedEmail(linked), null, "whoever registered the address first holds a linked account");
  const otherGoogle = { ...google, identities: [{ provider: "google", identity_data: { email: "someone@else.com", email_verified: true } }] };
  assert.equal(googleVouchedEmail(otherGoogle), null, "Google vouched for another address");
  const unverified = { ...google, identities: [{ provider: "google", identity_data: { email: "kid@example.com", email_verified: false } }] };
  assert.equal(googleVouchedEmail(unverified), null);
  const { identities, ...noIdentities } = google;
  assert.equal(googleVouchedEmail(noIdentities), "kid@example.com", "no identities in the answer: the provider list decides");
  assert.equal(googleVouchedEmail({ ...noIdentities, app_metadata: {} }), null);
});

test("plausibleSessionToken: only a JWT with a subject and a live expiry reaches Supabase", () => {
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const now = Date.UTC(2026, 11, 20);
  const jwt = (payload) => `${b64({ alg: "HS256", typ: "JWT" })}.${b64(payload)}.c2lnbmF0dXJl`;
  assert.equal(plausibleSessionToken(jwt({ sub: "u1", exp: now / 1000 + 3600 }), now), true);
  assert.equal(plausibleSessionToken(jwt({ sub: "u1", exp: now / 1000 - 30 }), now), true, "a minute's grace for clocks");
  assert.equal(plausibleSessionToken(jwt({ sub: "u1", exp: now / 1000 - 3600 }), now), false, "long expired");
  assert.equal(plausibleSessionToken(jwt({ exp: now / 1000 + 3600 }), now), false, "no subject");
  assert.equal(plausibleSessionToken(jwt({ sub: "u1" }), now), false, "no expiry");
  for (const junk of ["", "abc", "a.b", "a.b.c.d", "a.b!.c", "x".repeat(9000), `${b64({})}.notjson.sig`]) {
    assert.equal(plausibleSessionToken(junk, now), false, junk.slice(0, 20));
  }
});

// ── a deployed server, over HTTP ───────────────────────────────────────────

const freePort = () => new Promise((resolve, reject) => {
  const probe = net.createServer();
  probe.unref();
  probe.on("error", reject);
  probe.listen(0, "127.0.0.1", () => { const { port } = probe.address(); probe.close(() => resolve(port)); });
});
const SCRUB = ["SUPABASE_URL", "SUPABASE_ANON_KEY", "SUPABASE_SERVICE_ROLE_KEY", "OPENAI_API_KEY", "TRACELY_EXTENSION_ID", "TRACELY_PUBLIC_HOSTS",
  "TRACELY_TRUSTED_PROXY_HOPS", "TRACELY_HOSTED", "TRACELY_BIND", "TRACELY_LLM_PROVIDER", "TRACELY_ADMIN_TOKEN", "TRACELY_ADMIN_PATH",
  "TRACELY_CLIENT_IP_HEADER", "RAILWAY_PROJECT_ID", "RAILWAY_ENVIRONMENT_ID", "GOOGLE_DOCS_BRIDGE_URL", "TRACELY_BRIDGE_TOKEN",
  "TRACELY_BETA_TOKENS", "TRACELY_DEMO_SECRET", "TRACELY_SITE_ORIGINS", "TRACELY_PUBLIC_ORIGIN"];

function send(port, method, pathname, headers = {}, body = null) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: "127.0.0.1", port, path: pathname, method, headers: { Host: `127.0.0.1:${port}`, ...(body ? { "Content-Type": "application/json" } : {}), ...headers } }, (res) => {
      let text = "";
      res.on("data", (c) => { text += c; });
      res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, body: text }));
    });
    req.on("error", reject);
    req.end(body ? JSON.stringify(body) : undefined);
  });
}

// A stand-in Supabase that knows no one, so every caller is signed out but
// metered (enforced), as on production.
let supabase;
let supabaseUrl;
const children = [];
async function boot(extra) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const port = await freePort();
    const env = { ...process.env };
    for (const k of SCRUB) delete env[k];
    let exited = false;
    const child = spawn(process.execPath, [path.join(SERVER, "server.js")], {
      env: { ...env, TRACELY_MOCK: "1", TRACELY_HOSTED: "1", PORT: String(port), TRACELY_DATA_DIR: mkdtempSync(path.join(DIR, "data-")),
        SUPABASE_URL: supabaseUrl, SUPABASE_ANON_KEY: "anon", TRACELY_CLIENT_IP_HEADER: "x-real-ip", ...extra },
      stdio: ["ignore", "pipe", "pipe"],
    });
    child.on("exit", () => { exited = true; });
    for (let i = 0; i < 100 && !exited; i++) {
      try { if ((await send(port, "GET", "/api/status")).status === 200 && !exited) { children.push(child); return port; } } catch { /* not up yet */ }
      await new Promise((r) => setTimeout(r, 50));
    }
    child.kill();
    if (!exited) break;
  }
  throw new Error("server did not start");
}

const ADMIN = "an-admin-token-of-thirty-two-chars";
let hosted;
let hidden;
test.before(async () => {
  supabase = http.createServer((req, res) => { res.writeHead(401, { "Content-Type": "application/json" }); res.end('{"msg":"invalid token"}'); });
  await new Promise((r) => supabase.listen(0, "127.0.0.1", r));
  supabaseUrl = `http://127.0.0.1:${supabase.address().port}`;
  hosted = await boot({ TRACELY_ADMIN_TOKEN: ADMIN, GOOGLE_DOCS_BRIDGE_URL: "https://script.google.com/macros/s/x/exec", TRACELY_BRIDGE_TOKEN: "bridge-secret" });
  hidden = await boot({ TRACELY_ADMIN_TOKEN: ADMIN, TRACELY_ADMIN_PATH: "a-hidden-door-42" });
});
test.after(() => {
  for (const c of children) c.kill();
  supabase?.close();
});

test("a deployed server serves the try-out and nothing of the local install's", async () => {
  for (const p of ["/", "/index.html", "/classic", "/classic/", "/style.css", "/harness.html", "/app/main.js", "/shared/plan.js", "/shared/guards.js", "/assets/index.js.map"]) {
    assert.equal((await send(hosted, "GET", p)).status, 404, p);
  }
  for (const p of ["/try", "/try/", "/try.js", "/try.css"]) {
    assert.equal((await send(hosted, "GET", p)).status, 200, p);
  }
  // The try-out's engine is copied in by the deploy (Dockerfile); in the repo
  // it is "missing on disk", which still shows it is served, not refused.
  const engine = await send(hosted, "GET", "/ext-content.js");
  assert.ok(engine.status === 200 || /missing on disk/.test(engine.body), `/ext-content.js: ${engine.status}`);
});

test("every answer says nosniff, and a deployed server sends HSTS", async () => {
  for (const p of ["/api/status", "/try", "/nope"]) {
    const r = await send(hosted, "GET", p);
    assert.equal(r.headers["x-content-type-options"], "nosniff", p);
    assert.match(String(r.headers["strict-transport-security"] ?? ""), /max-age=\d{7,}/, p);
  }
});

test("the Docs bridge is off on a deployed server, even with its variables set", async () => {
  const status = JSON.parse((await send(hosted, "GET", "/api/status")).body);
  assert.equal(status.docsBridge, false);
  const r = await send(hosted, "POST", "/api/docs/apply", {}, { docId: "x", action: "replace", find: "the", replacement: "x" });
  assert.equal(r.status, 503);
  assert.equal(JSON.parse(r.body).error.kind, "no_bridge", "the answer an installed extension already knows");
});

test("the admin page: at /admin/costs only with a token, at its own path when one is set; wrong tokens are limited per address", async () => {
  assert.equal((await send(hosted, "GET", "/admin/costs")).status, 200);
  assert.equal((await send(hidden, "GET", "/admin/costs")).status, 404, "nobody stumbles on it");
  assert.equal((await send(hidden, "GET", "/admin/a-hidden-door-42")).status, 200);
  assert.equal((await send(hidden, "GET", "/admin/a-hidden-door-43")).status, 404);
  const ip = { "X-Real-IP": "198.51.100.40" };
  for (let i = 0; i < 10; i++) {
    assert.equal((await send(hosted, "GET", "/api/admin/costs", { ...ip, Authorization: `Bearer wrong-${i}` })).status, 401);
  }
  assert.equal((await send(hosted, "GET", "/api/admin/costs", { ...ip, Authorization: `Bearer ${ADMIN}` })).status, 429, "a full window refuses before comparing");
  assert.equal((await send(hosted, "GET", "/api/admin/costs", { "X-Real-IP": "198.51.100.41", Authorization: `Bearer ${ADMIN}` })).status, 200);
  assert.equal((await send(hosted, "GET", "/api/admin/onboarding", { ...ip, Authorization: `Bearer ${ADMIN}` })).status, 429, "one window for both admin routes");
});

test("/api/cite-url is not a free fetch proxy: one window for every caller together", async () => {
  let refused = 0;
  for (let i = 0; i < 125; i++) {
    const r = await send(hidden, "POST", "/api/cite-url", { "X-Real-IP": `203.0.113.${i % 250}` }, { url: "http://127.0.0.1/x" });
    if (r.status === 429) refused += 1;
    else assert.equal(r.status, 400, "a private address, refused before any fetch");
  }
  assert.equal(refused, 5, "120 a minute, all callers");
});

test("a caller with no real account is limited per address, whatever install id it sends", async () => {
  const check = (ip, i) => send(hosted, "POST", "/api/check", { "X-Real-IP": ip, "X-Tracely-Install": `install-${ip}-${i}` }, { text: "The sky is blue.", sentences: [{ text: "The sky is blue.", start: 0 }] });
  let last = null;
  for (let i = 0; i < 600; i++) {
    last = await check("198.51.100.90", i);
    assert.notEqual(last.status, 429, `call ${i + 1} of the hour`);
  }
  const over = await check("198.51.100.90", 600);
  assert.equal(over.status, 429);
  assert.equal(JSON.parse(over.body).error.kind, "rate_limit", "the refusal every shipped client already shows");
  assert.notEqual((await check("198.51.100.91", 0)).status, 429, "another address is not held up");
});
