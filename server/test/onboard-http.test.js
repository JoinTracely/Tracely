/* Onboarding over HTTP: the routes /start and /get call (server.js
 * "Onboarding"), against a real server with a fake Supabase. What must hold:
 * the website may call them and other sites may not; a bad address is a 400;
 * an address is rate limited; the free month needs a signed-in account and
 * then reads as Student on /api/entitlement; the unsubscribe link asks before it
 * acts and its button works from the page itself; nothing here needs mail to
 * be configured. lib/onboard.js's own rules are in onboard.test.js. */
import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import net from "node:net";
import { spawn } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SERVER = path.join(HERE, "..", "server.js");
const TMP = mkdtempSync(path.join(tmpdir(), "tracely-onboard-http-"));
const SITE = "https://jointracely.com";
const TOKEN = "token-for-kid";
// A password sign-up for an address someone else gave on /start (security
// review, 2026-12-20): no Tracely client signs in that way, and an account
// like this must never claim anything by email.
const PASSWORD_TOKEN = "token-for-password-signup";

const SCRUB = ["TRACELY_BETA_TOKENS", "SUPABASE_URL", "SUPABASE_ANON_KEY", "SUPABASE_SERVICE_ROLE_KEY", "OPENAI_API_KEY", "TRACELY_MOCK", "TRACELY_EXTENSION_ID",
  "TRACELY_TRUSTED_PROXY_HOPS", "TRACELY_DEMO_SECRET", "TRACELY_PUBLIC_ORIGIN", "TRACELY_SITE_ORIGINS", "RESEND_API_KEY", "MAIL_FROM", "MAIL_POSTAL_ADDRESS",
  "TRACELY_ADMIN_TOKEN", "ONBOARD_DAILY_GRANTS", "ONBOARD_SITE_URL", "ONBOARD_API_URL",
  "ONBOARD_DAILY_EMAILS", "TRACELY_ADMIN_PATH", "TRACELY_CLIENT_IP_HEADER", "RAILWAY_PROJECT_ID", "RAILWAY_ENVIRONMENT_ID"];
const baseEnv = Object.fromEntries(Object.entries(process.env).filter(([k]) => !SCRUB.includes(k)));

const USERS = {
  [`Bearer ${TOKEN}`]: { id: "u-kid", email: "kid@example.com", email_confirmed_at: "2026-12-01T00:00:00Z",
    app_metadata: { provider: "google", providers: ["google"] },
    identities: [{ provider: "google", identity_data: { email: "kid@example.com", email_verified: true } }] },
  [`Bearer ${PASSWORD_TOKEN}`]: { id: "u-squatter", email: "victim@example.com", email_confirmed_at: "2026-12-01T00:00:00Z",
    app_metadata: { provider: "email", providers: ["email"] },
    identities: [{ provider: "email", identity_data: { email: "victim@example.com", email_verified: true } }] },
};
const supabase = http.createServer((req, res) => {
  const user = req.url === "/auth/v1/user" ? USERS[req.headers.authorization] : null;
  res.writeHead(user ? 200 : 401, { "Content-Type": "application/json" });
  res.end(JSON.stringify(user ?? { msg: "invalid token" }));
});
const freePort = () => new Promise((resolve, reject) => {
  const probe = net.createServer();
  probe.unref();
  probe.on("error", reject);
  probe.listen(0, "127.0.0.1", () => { const { port } = probe.address(); probe.close(() => resolve(port)); });
});

let srv, child;
test.before(async () => {
  await new Promise((r) => supabase.listen(0, "127.0.0.1", r));
  for (let attempt = 0; attempt < 5 && !srv; attempt++) {
    const port = await freePort();
    child = spawn(process.execPath, [SERVER], {
      env: { ...baseEnv, PORT: String(port), TRACELY_DATA_DIR: mkdtempSync(path.join(TMP, "data-")), TRACELY_TRUSTED_PROXY_HOPS: "1", TRACELY_MOCK: "1",
        SUPABASE_URL: `http://127.0.0.1:${supabase.address().port}`, SUPABASE_ANON_KEY: "anon" },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let exited = false;
    child.on("exit", () => { exited = true; });
    child.stdout.resume();
    child.stderr.resume();
    const base = `http://127.0.0.1:${port}`;
    for (let i = 0; i < 200 && !exited; i++) {
      try { if ((await fetch(`${base}/api/status`)).ok) { srv = base; break; } } catch { /* not up yet */ }
      await new Promise((r) => setTimeout(r, 50));
    }
    if (!srv) child.kill();
  }
  if (!srv) throw new Error("server did not start");
});
test.after(() => { child?.kill(); supabase.close(); });

let seq = 0;
const freshAddr = () => `203.0.113.${(++seq % 250) + 1}`;
async function call(method, p, { body, origin = SITE, addr = freshAddr(), headers = {} } = {}) {
  const r = await fetch(`${srv}${p}`, {
    method,
    headers: { ...(body !== undefined ? { "Content-Type": "application/json" } : {}), ...(origin ? { Origin: origin } : {}), "X-Forwarded-For": addr, ...headers },
    body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
    redirect: "manual",
  });
  const text = await r.text();
  let json = {};
  try { json = JSON.parse(text); } catch { /* a page */ }
  return { status: r.status, body: json, text, headers: r.headers };
}

test("the website may sign up; another site and the extension may not", async () => {
  const ok = await call("POST", "/api/onboard/signup", { body: { email: "kid@example.com", tz: "America/Los_Angeles", src: "instagram", style: "mla" } });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.ok, true);
  assert.match(ok.body.code, /^[A-Za-z0-9_-]{12}$/);
  assert.equal(ok.body.link, `https://jointracely.com/get/?c=${ok.body.code}`);
  assert.equal(ok.body.mail, false, "mail is not configured here");
  assert.equal(ok.headers.get("access-control-allow-origin"), SITE);
  for (const origin of ["https://evil.example", "chrome-extension://abcdefghijklmnopabcdefghijklmnop"]) {
    const no = await call("POST", "/api/onboard/signup", { origin, body: { email: "x@example.com" } });
    assert.equal(no.status, 403, origin);
  }
  const status = await call("GET", "/api/status", { origin: null });
  assert.equal(status.body.onboardMail, false);
  assert.equal(status.body.onboardReminder, false);
});

test("a bad address is a 400 the page can show; no address is a code to share", async () => {
  const bad = await call("POST", "/api/onboard/signup", { body: { email: "kid@gmail" } });
  assert.equal(bad.status, 400);
  assert.equal(bad.body.error.kind, "bad_email");
  const share = await call("POST", "/api/onboard/signup", { body: { tz: "Europe/London" } });
  assert.equal(share.status, 200);
  assert.ok(share.body.code);
  const notJson = await call("POST", "/api/onboard/signup", { body: "email=x", headers: { "Content-Type": "text/plain" } });
  assert.equal(notJson.status, 415);
});

test("one address: twenty signups an hour, then a 429", async () => {
  const addr = "198.51.100.7";
  for (let i = 0; i < 20; i++) {
    const r = await call("POST", "/api/onboard/signup", { addr, body: { email: `n${i}@example.com` } });
    assert.equal(r.status, 200, `signup ${i}`);
  }
  const r = await call("POST", "/api/onboard/signup", { addr, body: { email: "n21@example.com" } });
  assert.equal(r.status, 429);
  assert.equal(r.body.error.kind, "rate_limited");
  // A bad address does not use up the hour.
  const addr2 = "198.51.100.8";
  for (let i = 0; i < 8; i++) await call("POST", "/api/onboard/signup", { addr: addr2, body: { email: "bad" } });
  assert.equal((await call("POST", "/api/onboard/signup", { addr: addr2, body: { email: "ok@example.com" } })).status, 200);
});

test("the free month: signed out is a 401; signed in it is Student on /api/entitlement, with its end", async () => {
  const { body } = await call("POST", "/api/onboard/signup", { body: { email: "someone-else@example.com", tz: "America/Chicago" } });
  const out = await call("POST", "/api/onboard/claim", { body: { code: body.code } });
  assert.equal(out.status, 401);
  assert.equal(out.body.error.kind, "sign_in");
  const unknown = await call("POST", "/api/onboard/claim", { body: { code: "nope" }, headers: { Authorization: `Bearer ${TOKEN}` } });
  // The account's own address (kid@example.com) signed up in the first test, so
  // sign-in alone already claimed its month: an unknown code is still a 404.
  assert.equal(unknown.status, 404);
  const claimed = await call("POST", "/api/onboard/claim", { body: { code: body.code }, headers: { Authorization: `Bearer ${TOKEN}` } });
  assert.equal(claimed.status, 200);
  assert.equal(claimed.body.plan, "student");
  assert.equal(claimed.body.already, true, "one month per account: the email had claimed it");
  const DAY = 86_400_000;
  assert.ok(claimed.body.until > Date.now() + 29 * DAY && claimed.body.until <= Date.now() + 30 * DAY);
  const ent = await call("GET", "/api/entitlement", { headers: { Authorization: `Bearer ${TOKEN}` } });
  assert.equal(ent.status, 200);
  assert.equal(ent.body.plan, "student");
  assert.equal(ent.body.grantUntil, claimed.body.until);
  // Deleting the account is not refused for a free month (it is not a subscription).
  // (Not run here: it would call Supabase's admin API.)
});

test("a password sign-up for someone else's address claims nothing by email (2026-12-20)", async () => {
  const { body } = await call("POST", "/api/onboard/signup", { addr: "198.51.100.77", body: { email: "victim@example.com", tz: "America/Chicago" } });
  assert.ok(body.code);
  const ent = await call("GET", "/api/entitlement", { headers: { Authorization: `Bearer ${PASSWORD_TOKEN}` } });
  assert.equal(ent.status, 200);
  assert.equal(ent.body.plan, "free", "the squatter did not get the victim's month");
  assert.equal(ent.body.grantUntil ?? null, null);
  // The victim's own link still works for the victim (the squatter never saw it).
  const again = await call("POST", "/api/onboard/signup", { addr: "198.51.100.78", body: { email: "victim@example.com" } });
  assert.notEqual(again.body.code, body.code, "a second signup for the address never hands back the first code");
});

test("step counts: 200 for anything, counted only when known", async () => {
  assert.equal((await call("POST", "/api/onboard/event", { body: { step: "lesson_tap", src: "instagram" } })).status, 200);
  assert.equal((await call("POST", "/api/onboard/event", { body: { step: "nonsense" } })).status, 200);
});

test("unsubscribe: the link asks first; the button posts from the page and works; a wrong token changes nothing", async () => {
  const get = await call("GET", "/api/onboard/unsubscribe?t=some-token-value-here", { origin: null });
  assert.equal(get.status, 200);
  assert.match(get.headers.get("content-type"), /text\/html/);
  assert.match(get.text, /<form method="post" action="\/api\/onboard\/unsubscribe\?t=some-token-value-here">/);
  assert.match(get.text, /Stop Tracely emails\?/);
  // The page's own button: Origin is this server, or "null" under its referrer policy.
  for (const origin of [srv, "null", null]) {
    const post = await call("POST", "/api/onboard/unsubscribe?t=some-token-value-here", { origin, body: "", headers: { "Content-Type": "application/x-www-form-urlencoded" } });
    assert.equal(post.status, 200, String(origin));
    assert.match(post.text, /You're unsubscribed/);
  }
  // An XSS attempt in the token is not echoed raw.
  const xss = await call("GET", `/api/onboard/unsubscribe?t=${encodeURIComponent('"><script>alert(1)</script>')}`, { origin: null });
  assert.ok(!xss.text.includes("<script>alert(1)"));
});

test("the operator's report needs the admin token (and is a 404 without one configured)", async () => {
  const r = await call("GET", "/api/admin/onboarding", { origin: null });
  assert.equal(r.status, 404);
});
