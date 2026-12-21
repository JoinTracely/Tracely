/* Onboarding (lib/onboard.js, lib/onboardEmails.js, lib/mail.js): the
 * address a phone visitor leaves on jointracely.com/start, its two emails, and
 * the free month of Student its code claims. The rules under test are the owner's
 * (2026-12-19): the welcome right away; one reminder at 8 to 9 pm in the
 * person's own time zone, never Friday or Saturday, skipped once installed;
 * unsubscribed means never again; the free month actually works. */
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

process.env.TRACELY_DATA_DIR = mkdtempSync(path.join(tmpdir(), "tracely-onboard-"));
const ob = await import("../lib/onboard.js");
const { db, accountPurge } = await import("../lib/db.js");
const { renderOnboardEmail } = await import("../lib/onboardEmails.js");
const { mailConfig, sendMail } = await import("../lib/mail.js");
const { withFreeMonth } = await import("../lib/entitlement.js");

const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR;
const CONFIG = { ok: true, postal: "PO Box 1, Springfield, IL 62701" };
const clean = () => db.exec("DELETE FROM onboard_signups; DELETE FROM onboard_unsubscribed; DELETE FROM pro_grants; DELETE FROM onboard_steps;");
const row = (code) => db.prepare("SELECT * FROM onboard_signups WHERE code = ?").get(code);
const sink = () => { const sent = []; return { sent, send: async (m) => { sent.push(m); return { ok: true }; } }; };
const wall = (at, tz) => { const w = ob.wallClock(at, tz); return `${["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][w.wd]} ${String(w.h).padStart(2, "0")}:${String(w.mi).padStart(2, "0")}`; };

test("an address: trimmed, lowercased, and refused when it cannot be one", () => {
  assert.equal(ob.normalizeEmail("  Alex.Doe+hw@Gmail.com "), "alex.doe+hw@gmail.com");
  for (const bad of ["", "alex", "alex@", "@gmail.com", "a@b", "a b@gmail.com", "a@@gmail.com", "a..b@gmail.com", "x@gmail.c", `${"a".repeat(65)}@gmail.com`, 42, null]) {
    assert.equal(ob.normalizeEmail(bad), null, String(bad));
  }
});

test("a time zone the runtime knows, else US Eastern", () => {
  assert.equal(ob.cleanTimeZone("America/Los_Angeles"), "America/Los_Angeles");
  assert.equal(ob.cleanTimeZone("Not/AZone"), "America/New_York");
  assert.equal(ob.cleanTimeZone(""), "America/New_York");
  assert.equal(ob.cleanTimeZone(undefined), "America/New_York");
});

test("the reminder: 8 pm their time, the first homework evening at least 45 minutes away", () => {
  const LA = "America/Los_Angeles";
  // Tuesday 2026-12-15, 3:00 pm in Los Angeles (23:00 UTC): tonight at 8.
  const tue3pm = Date.UTC(2026, 11, 15, 23, 0);
  assert.equal(wall(ob.reminderAt(tue3pm, LA, 0), LA), "Tue 20:00");
  assert.equal(wall(ob.reminderAt(tue3pm, LA, 37), LA), "Tue 20:37");
  assert.equal(ob.reminderWords(tue3pm, ob.reminderAt(tue3pm, LA, 0), LA), "tonight");
  // 7:30 pm Tuesday: 8:00 is only 30 minutes away, so Wednesday.
  const tue730 = Date.UTC(2026, 11, 16, 3, 30);
  assert.equal(wall(ob.reminderAt(tue730, LA, 0), LA), "Wed 20:00");
  assert.equal(ob.reminderWords(tue730, ob.reminderAt(tue730, LA, 0), LA), "tomorrow evening");
  // After 9 pm Tuesday: the next evening.
  const tue10pm = Date.UTC(2026, 11, 16, 6, 0);
  assert.equal(wall(ob.reminderAt(tue10pm, LA, 0), LA), "Wed 20:00");
  // Thursday at 10 pm: Friday and Saturday are skipped, so Sunday.
  const thu10pm = Date.UTC(2026, 11, 18, 6, 0);
  assert.equal(wall(ob.reminderAt(thu10pm, LA, 0), LA), "Sun 20:00");
  assert.equal(ob.reminderWords(thu10pm, ob.reminderAt(thu10pm, LA, 0), LA), "on Sunday evening");
  // Saturday noon: Sunday evening.
  const satNoon = Date.UTC(2026, 11, 19, 20, 0);
  assert.equal(wall(ob.reminderAt(satNoon, LA, 0), LA), "Sun 20:00");
  // Another zone, and the day a US clock changes (Sunday 2026-03-08).
  const TOKYO = "Asia/Tokyo";
  assert.equal(wall(ob.reminderAt(Date.UTC(2026, 11, 15, 3, 0), TOKYO, 5), TOKYO), "Tue 20:05");
  const ET = "America/New_York";
  assert.equal(wall(ob.reminderAt(Date.UTC(2026, 2, 8, 14, 0), ET, 0), ET), "Sun 20:00");
});

test("a signup: a code, both emails due, an unsubscribe token; the same address within a day gets a NEW code with no email", () => {
  clean();
  const at = Date.UTC(2026, 11, 15, 23, 0);
  const a = ob.createSignup({ email: "Kid@Example.com", tz: "America/Los_Angeles", src: "Instagram!", style: "mla", at, minute: 12 });
  assert.match(a.code, /^[A-Za-z0-9_-]{12}$/);
  const r = row(a.code);
  assert.equal(r.email, "kid@example.com");
  assert.equal(r.src, "instagram");
  assert.equal(r.style, "mla");
  assert.equal(r.welcome_state, "due");
  assert.equal(r.welcome_at, at);
  assert.equal(r.reminder_state, "due");
  assert.equal(wall(r.reminder_at, "America/Los_Angeles"), "Tue 20:12");
  assert.ok(r.unsub.length >= 20);
  assert.equal(a.mailed, true);
  // Security review, 2026-12-20: anyone can type an address, so the second
  // signup never hands back the first one's code.
  const again = ob.createSignup({ email: "kid@example.com", tz: "Europe/London", at: at + HOUR });
  assert.notEqual(again.code, a.code);
  assert.equal(again.mailed, true, "the first email went: the page may say check your inbox");
  assert.equal(row(again.code).email, "", "the copy carries no address");
  assert.equal(row(again.code).welcome_state, "none");
  assert.equal(row(again.code).reminder_state, "none");
  assert.equal(row(a.code).welcome_state, "due", "the first signup is untouched");
  // A day later it is a new signup.
  assert.notEqual(ob.createSignup({ email: "kid@example.com", tz: "America/Los_Angeles", at: at + DAY + MIN }).code, a.code);
  assert.deepEqual(ob.createSignup({ email: "nope", at }), { error: "bad_email" });
  // No address: a code to share, and no email.
  const share = ob.createSignup({ tz: "America/Chicago", at });
  assert.equal(row(share.code).welcome_state, "none");
  assert.equal(row(share.code).reminder_state, "none");
  assert.equal(ob.createSignup({ style: "harvard", at }).code.length, 12);
});

test("the welcome goes at once; the reminder at its evening, once", async () => {
  clean();
  const at = Date.UTC(2026, 11, 15, 23, 0); // Tue 3 pm in LA
  const { code } = ob.createSignup({ email: "kid@example.com", tz: "America/Los_Angeles", style: "apa", at, minute: 0 });
  const { sent, send } = sink();
  let out = await ob.sendDueEmails({ send, config: CONFIG, at: at + 30_000 });
  assert.deepEqual(out, { sent: 1, skipped: 0, failed: 0, moved: 0 });
  assert.equal(sent[0].to, "kid@example.com");
  assert.equal(sent[0].subject, "Your free month of Tracely Student is ready");
  assert.match(sent[0].text, /We'll send one reminder tonight, then nothing else\./);
  assert.match(sent[0].text, /cites it for you in APA/);
  assert.match(sent[0].html, new RegExp(`/get/\\?c=${code}&amp;from=welcome`));
  assert.equal(sent[0].headers["List-Unsubscribe-Post"], "List-Unsubscribe=One-Click");
  assert.match(sent[0].headers["List-Unsubscribe"], new RegExp(`/api/onboard/unsubscribe\\?t=${row(code).unsub}>$`));
  assert.match(sent[0].text, /PO Box 1, Springfield/);
  // Nothing more until 8 pm.
  out = await ob.sendDueEmails({ send, config: CONFIG, at: at + 4 * HOUR });
  assert.equal(out.sent, 0);
  out = await ob.sendDueEmails({ send, config: CONFIG, at: at + 5 * HOUR + 30_000 });
  assert.equal(out.sent, 1);
  assert.equal(sent[1].subject, "Doing homework tonight? Add Tracely in 30 seconds");
  assert.match(sent[1].text, /This is the only reminder we'll send\./);
  assert.match(sent[1].html, /from=reminder/);
  assert.equal(row(code).reminder_state, "sent");
  // Never a third.
  out = await ob.sendDueEmails({ send, config: CONFIG, at: at + 30 * DAY });
  assert.equal(out.sent, 0);
  assert.equal(sent.length, 2);
});

test("the reminder is skipped once the code is claimed, or once an account with the address has signed in", async () => {
  clean();
  const at = Date.UTC(2026, 11, 15, 23, 0);
  const a = ob.createSignup({ email: "one@example.com", tz: "America/Los_Angeles", at, minute: 0 });
  const b = ob.createSignup({ email: "two@example.com", tz: "America/Los_Angeles", at, minute: 0 });
  const c = ob.createSignup({ email: "three@example.com", tz: "America/Los_Angeles", at, minute: 0 });
  const { sent, send } = sink();
  await ob.sendDueEmails({ send, config: CONFIG, at: at + MIN });
  assert.equal(sent.length, 3);
  assert.ok(ob.claimCode({ code: a.code, userId: "user-a", at: at + HOUR }).until);
  const evening = at + 5 * HOUR + MIN;
  const out = await ob.sendDueEmails({ send, config: CONFIG, at: evening, accountExists: async (e) => (e === "two@example.com" ? "user-b" : null) });
  // The claimed one is no longer due at all; the signed-in one is skipped.
  assert.deepEqual(out, { sent: 1, skipped: 1, failed: 0, moved: 0 });
  assert.equal(sent[3].to, "three@example.com");
  assert.equal(row(a.code).reminder_state, "claimed");
  assert.equal(row(b.code).reminder_state, "signed_in");
  // The lookup failing does not stop the reminder.
  clean();
  const d = ob.createSignup({ email: "four@example.com", tz: "America/Los_Angeles", at, minute: 0 });
  db.prepare("UPDATE onboard_signups SET welcome_state = 'sent' WHERE code = ?").run(d.code);
  const out2 = await ob.sendDueEmails({ send, config: CONFIG, at: evening, accountExists: async () => { throw new Error("down"); } });
  assert.equal(out2.sent, 1);
});

test("unsubscribed means never again, for every signup with that address, and the address is kept only as a hash", async () => {
  clean();
  const at = Date.UTC(2026, 11, 15, 23, 0);
  const { code } = ob.createSignup({ email: "stop@example.com", tz: "America/Los_Angeles", at });
  assert.equal(ob.unsubscribe(row(code).unsub, at + MIN), true);
  assert.equal(ob.unsubscribe("not-a-real-token-at-all", at), false);
  assert.equal(row(code).welcome_state, "unsubscribed");
  assert.equal(row(code).reminder_state, "unsubscribed");
  const stored = db.prepare("SELECT email_hash FROM onboard_unsubscribed").all();
  assert.equal(stored.length, 1);
  assert.equal(stored[0].email_hash, ob.hashEmail("stop@example.com"));
  // Signing up again later: a code, no email.
  const again = ob.createSignup({ email: "STOP@example.com", tz: "America/Los_Angeles", at: at + 2 * DAY });
  assert.equal(row(again.code).welcome_state, "none");
  const { sent, send } = sink();
  await ob.sendDueEmails({ send, config: CONFIG, at: at + 10 * DAY });
  assert.equal(sent.length, 0);
  // After the signup rows are gone (60 days), the hash still holds.
  ob.purgeOnboarding(at + 70 * DAY);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM onboard_signups").get().n, 0);
  assert.equal(ob.isUnsubscribed("stop@example.com"), true);
});

test("mail not configured: nothing sends and nothing changes; the welcome then goes stale and the reminder moves to an evening", async () => {
  clean();
  const at = Date.UTC(2026, 11, 15, 23, 0); // Tue 3 pm LA
  const { code } = ob.createSignup({ email: "wait@example.com", tz: "America/Los_Angeles", at, minute: 20 });
  const { sent, send } = sink();
  assert.deepEqual(await ob.sendDueEmails({ send, config: { ok: false }, at: at + 2 * DAY }), { sent: 0, skipped: 0, failed: 0, moved: 0 });
  assert.deepEqual(await ob.sendDueEmails({ send: null, config: CONFIG, at: at + 2 * DAY }), { sent: 0, skipped: 0, failed: 0, moved: 0 });
  assert.equal(row(code).welcome_state, "due");
  // Configured two days later, at Thursday 9:30 am LA: the welcome is stale,
  // the reminder moves to Thursday 8:20 pm (the same minute).
  const thu = Date.UTC(2026, 11, 17, 17, 30);
  const out = await ob.sendDueEmails({ send, config: CONFIG, at: thu });
  assert.equal(out.sent, 0);
  assert.equal(out.moved, 1);
  assert.equal(out.skipped, 1);
  assert.equal(row(code).welcome_state, "stale");
  assert.equal(wall(row(code).reminder_at, "America/Los_Angeles"), "Thu 20:20");
  // ...and it says "tonight" from the signup's point of view no more; the
  // reminder itself carries no "when".
  await ob.sendDueEmails({ send, config: CONFIG, at: row(code).reminder_at + MIN });
  assert.equal(sent.length, 1);
  assert.equal(sent[0].subject, "Doing homework tonight? Add Tracely in 30 seconds");
});

test("a welcome that went late does not arrive together with the reminder: the reminder moves to the next evening", async () => {
  clean();
  const at = Date.UTC(2026, 11, 16, 2, 50); // Tue 6:50 pm LA: the reminder is tonight at 8, 70 minutes away
  const { code } = ob.createSignup({ email: "late@example.com", tz: "America/Los_Angeles", at, minute: 0 });
  assert.equal(wall(row(code).reminder_at, "America/Los_Angeles"), "Tue 20:00");
  const { sent, send } = sink();
  // The server was down until 8:10 pm: the welcome goes (inside six hours), the reminder moves.
  const out = await ob.sendDueEmails({ send, config: CONFIG, at: at + 80 * MIN });
  assert.deepEqual(out, { sent: 1, skipped: 0, failed: 0, moved: 1 });
  assert.equal(sent.length, 1);
  assert.equal(wall(row(code).reminder_at, "America/Los_Angeles"), "Wed 20:00");
});

test("a failed send is retried with backoff, then given up after five tries", async () => {
  clean();
  const at = Date.UTC(2026, 11, 15, 23, 0);
  const { code } = ob.createSignup({ email: "flaky@example.com", tz: "America/Los_Angeles", at });
  let calls = 0;
  const send = async (m) => { if (m.subject.startsWith("Your free month")) calls++; return { ok: false, why: "http_500" }; };
  let t = at;
  for (let i = 0; i < 12; i++) { await ob.sendDueEmails({ send, config: CONFIG, at: t }); t += 6 * MIN; }
  assert.ok(calls >= 2 && calls < 5, `backed off: ${calls}`);
  for (let i = 0; i < 40; i++) { await ob.sendDueEmails({ send, config: CONFIG, at: t }); t += 10 * MIN; }
  assert.equal(calls, ob.MAX_TRIES);
  assert.equal(row(code).welcome_state, "failed");
  // The reminder failed on its evening until that evening had passed, so it waits for the next one.
  assert.equal(row(code).reminder_state, "due");
  assert.match(wall(row(code).reminder_at, "America/Los_Angeles"), /^Wed 20:/);
});

test("the free month: 30 days of Student, once per account, a code works for one account only", () => {
  clean();
  const at = Date.UTC(2026, 11, 15, 23, 0);
  const a = ob.createSignup({ email: "kid@example.com", tz: "America/Los_Angeles", at });
  const b = ob.createSignup({ email: "other@example.com", tz: "America/Los_Angeles", at });
  assert.deepEqual(ob.claimCode({ code: a.code, userId: null, at }), { error: "sign_in" });
  assert.deepEqual(ob.claimCode({ code: "nope", userId: "u1", at }), { error: "unknown_code" });
  const first = ob.claimCode({ code: a.code, userId: "u1", at });
  assert.equal(first.until, at + 30 * DAY);
  assert.equal(first.plan, "student", "owner, 2026-12-19: Student, not Pro");
  assert.deepEqual(ob.claimCode({ code: a.code, userId: "u1", at: at + DAY }), { until: first.until, plan: "student" }, "the same account again: the same month");
  assert.deepEqual(ob.claimCode({ code: a.code, userId: "u2", at }), { error: "code_used" });
  assert.deepEqual(ob.claimCode({ code: b.code, userId: "u1", at }), { until: first.until, plan: "student", already: true }, "one month per account");
  assert.equal(row(b.code).claimed_by, null, "not used up: it may be someone else's forwarded link (2026-12-20)");
  assert.equal(row(b.code).reminder_state, "claimed");
  assert.ok(ob.claimCode({ code: b.code, userId: "u5", at }).until, "its owner can still claim it");
  assert.equal(ob.activeGrant("u1", at + 29 * DAY), first.until);
  assert.equal(ob.activeGrant("u1", at + 31 * DAY), null);
  assert.equal(ob.activeGrant("u2", at), null);
  // The day's ceiling.
  const c = ob.createSignup({ email: "c@example.com", at });
  assert.deepEqual(ob.claimCode({ code: c.code, userId: "u3", at, cap: 1 }), { error: "busy" });
  assert.ok(ob.claimCode({ code: c.code, userId: "u3", at: at + 2 * DAY, cap: 1 }).until);
});

test("the free month by email: a confirmed account whose address signed up gets it on sign-in, once", () => {
  clean();
  const at = Date.now();
  ob.createSignup({ email: "kid@example.com", tz: "America/Los_Angeles", at: at - HOUR });
  assert.equal(ob.claimByEmail({ userId: "u9", email: "nobody@example.com", at }), null);
  const until = ob.claimByEmail({ userId: "u9", email: "Kid@Example.com", at });
  assert.equal(until, at + 30 * DAY);
  assert.equal(ob.claimByEmail({ userId: "u9", email: "kid@example.com", at }), null, "already holds one");
});

test("the plan: a running free month reads as Student and keeps the account's own plan beside it", () => {
  clean();
  const at = Date.now();
  const { code } = ob.createSignup({ email: "kid@example.com", at });
  ob.claimCode({ code, userId: "u5", at });
  const free = { plan: "free", userId: "u5", email: "kid@example.com", enforced: true };
  const out = withFreeMonth(free);
  assert.equal(out.plan, "student");
  assert.equal(out.basePlan, "free");
  assert.equal(out.grantUntil, at + 30 * DAY);
  const student = withFreeMonth({ ...free, plan: "student" });
  assert.equal(student.plan, "student", "a paying Student account: the month adds nothing");
  assert.equal(student.basePlan, "student");
  const pro = withFreeMonth({ ...free, plan: "pro" });
  assert.equal(pro.plan, "pro", "a Pro account is never lowered");
  assert.equal(pro.basePlan, "pro");
  assert.deepEqual(withFreeMonth({ plan: "free", userId: "nobody", enforced: true }), { plan: "free", userId: "nobody", enforced: true });
  assert.deepEqual(withFreeMonth({ plan: "free", userId: null, enforced: false }), { plan: "free", userId: null, enforced: false });
  // A month claimed before the change (the migration gave old rows plan 'pro')
  // keeps the Pro it promised.
  db.prepare("UPDATE pro_grants SET plan = 'pro' WHERE user_id = ?").run("u5");
  assert.equal(withFreeMonth(free).plan, "pro");
  assert.equal(ob.claimCode({ code, userId: "u5", at }).plan, "pro");
});

test("deleting an account removes its free month and its signups", () => {
  clean();
  const at = Date.now();
  const { code } = ob.createSignup({ email: "gone@example.com", at });
  ob.createSignup({ email: "keep@example.com", at });
  ob.claimCode({ code, userId: "u7", at });
  const out = accountPurge({ userId: "u7", email: "gone@example.com" });
  assert.equal(out.grants, 1);
  assert.equal(out.signups, 1);
  assert.equal(ob.activeGrant("u7", at), null);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM onboard_signups").get().n, 1);
});

test("step counts: only known steps, per day, step and source", () => {
  clean();
  const at = Date.UTC(2026, 11, 15, 12, 0);
  assert.equal(ob.countStep("lesson_cite", "instagram", at), true);
  assert.equal(ob.countStep("lesson_cite", "instagram", at), true);
  assert.equal(ob.countStep("lesson_cite", "tiktok", at), true);
  assert.equal(ob.countStep("<script>", "x", at), false);
  assert.equal(ob.countStep("drop table", "x", at), false);
  const rows = db.prepare("SELECT * FROM onboard_steps ORDER BY src").all();
  assert.deepEqual(rows.map((r) => [r.day, r.step, r.src, r.n]), [["2026-12-15", "lesson_cite", "instagram", 2], ["2026-12-15", "lesson_cite", "tiktok", 1]]);
  const report = ob.onboardingReport({ days: 14, at: at + HOUR });
  assert.equal(report.steps.length, 2);
  assert.ok(!JSON.stringify(report).includes("@"), "never an address");
});

test("step counts: how far a visitor to /start gets, from opening it to asking for the link", () => {
  clean();
  const at = Date.UTC(2026, 11, 21, 12, 0);
  const steps = ["start_open", "offer_seen", "offer_stay", "email_tap", "start_go", "handoff_email"];
  for (const step of steps) assert.equal(ob.countStep(step, "instagram", at), true, step);
  const counted = ob.onboardingReport({ days: 14, at: at + HOUR }).steps;
  assert.deepEqual(counted.map((r) => [r.step, r.n]).sort(), steps.map((step) => [step, 1]).sort());
});

test("without a postal address the welcome is a plain note, the only email; no reminder ever follows", async () => {
  clean();
  const NO_POSTAL = { ok: true, postal: "" };
  const at = Date.UTC(2026, 11, 15, 23, 0); // Tue 3 pm in LA
  const { code } = ob.createSignup({ email: "kid@example.com", tz: "America/Los_Angeles", style: "apa", at, minute: 0 });
  const { sent, send } = sink();
  let out = await ob.sendDueEmails({ send, config: NO_POSTAL, at: at + 30_000 });
  assert.deepEqual(out, { sent: 1, skipped: 0, failed: 0, moved: 0 });
  assert.equal(sent[0].to, "kid@example.com");
  assert.equal(sent[0].subject, "Your Tracely link");
  assert.match(sent[0].html, /<title>Your Tracely link<\/title>/);
  assert.match(sent[0].text, /Here's the Tracely link you asked for\./);
  assert.match(sent[0].text, /Best regards,\nTracely team$/);
  assert.match(sent[0].html, /Best regards,<br>Tracely team/);
  assert.equal((sent[0].text.match(/asked/gi) ?? []).length, 1, "says \"you asked\" once");
  assert.doesNotMatch(sent[0].text, /remind/i);
  assert.doesNotMatch(sent[0].text, /cites it for you/);
  assert.doesNotMatch(sent[0].text, /PO Box/);
  assert.match(sent[0].html, new RegExp(`/get/\\?c=${code}&amp;from=welcome`));
  assert.doesNotMatch(sent[0].text, /Unsubscribe/);
  assert.match(sent[0].headers["List-Unsubscribe"], new RegExp(`/api/onboard/unsubscribe\\?t=${row(code).unsub}>$`));
  assert.equal(row(code).welcome_state, "sent");
  assert.equal(row(code).reminder_state, "no_postal");
  // Its evening, and days later once the address is set: nothing.
  out = await ob.sendDueEmails({ send, config: NO_POSTAL, at: at + 5 * HOUR + 30_000 });
  assert.equal(out.sent, 0);
  out = await ob.sendDueEmails({ send, config: CONFIG, at: at + 3 * DAY });
  assert.equal(out.sent, 0);
  assert.equal(sent.length, 1);
  // A signup from while mail was off: its welcome is stale, and its reminder
  // is dropped at its evening, not kept for when the address arrives.
  const late = ob.createSignup({ email: "late@example.com", tz: "America/Los_Angeles", at, minute: 0 });
  out = await ob.sendDueEmails({ send, config: NO_POSTAL, at: at + 7 * HOUR });
  assert.deepEqual(out, { sent: 0, skipped: 2, failed: 0, moved: 0 });
  assert.equal(row(late.code).welcome_state, "stale");
  assert.equal(row(late.code).reminder_state, "no_postal");
  out = await ob.sendDueEmails({ send, config: CONFIG, at: at + 2 * DAY });
  assert.equal(out.sent, 0);
  assert.equal(sent.length, 1);
});

test("the emails escape what they print, and read the same without HTML", () => {
  const r = { code: "abc<def", unsub: "tok\"en", style: "chicago" };
  const m = renderOnboardEmail("welcome", r, { siteUrl: "https://jointracely.com", apiUrl: "https://api.jointracely.com", postal: "PO Box <1>", when: "tomorrow evening" });
  assert.ok(!m.html.includes("PO Box <1>"));
  assert.ok(m.html.includes("PO Box &lt;1&gt;"));
  assert.ok(m.html.includes("c=abc%3Cdef"));
  assert.match(m.text, /Add Tracely to Chrome: https:\/\/jointracely\.com\/get\/\?c=abc%3Cdef&from=welcome/);
  assert.match(m.text, /in Chicago\./);
  assert.match(m.text, /one reminder tomorrow evening/);
  for (const [kind, postal] of [["welcome", "PO Box 1"], ["reminder", "PO Box 1"], ["welcome", ""]]) {
    const e = renderOnboardEmail(kind, { code: "c", unsub: "u" }, { postal });
    const name = `${kind}${postal ? "" : " (plain)"}`;
    assert.ok(!/[A-Z]{4,}/.test(e.text.replace(/https?:\S+/g, "")), `${name}: no capitals for emphasis`);
    assert.match(e.text, /Best regards,\nTracely team/, `${name}: signed`);
    assert.equal(/Unsubscribe: /.test(e.text), Boolean(postal), `${name}: a visible unsubscribe only in the marketing emails`);
    assert.equal((e.html.match(/<a href=/g) ?? []).length, postal ? 2 : 1, `${name}: one button, plus the unsubscribe link when marketing`);
    assert.match(e.headers["List-Unsubscribe"], /unsubscribe\?t=u>$/, `${name}: one-click unsubscribe headers always`);
  }
});

test("mail: the welcome sends with the key and sender; the reminder also needs the postal address; never throws", async () => {
  assert.equal(mailConfig({}).ok, false);
  assert.equal(mailConfig({ MAIL_FROM: "Tracely <hello@jointracely.com>", MAIL_POSTAL_ADDRESS: "PO Box 1" }).ok, false);
  const linkOnly = mailConfig({ RESEND_API_KEY: "k", MAIL_FROM: "Tracely <hello@jointracely.com>" });
  assert.equal(linkOnly.ok, true);
  assert.equal(linkOnly.reminders, false);
  const cfg = mailConfig({ RESEND_API_KEY: "k", MAIL_FROM: "Tracely <hello@jointracely.com>", MAIL_POSTAL_ADDRESS: "PO Box 1" });
  assert.equal(cfg.ok, true);
  assert.equal(cfg.reminders, true);
  assert.deepEqual(await sendMail({ to: "a@b.co", subject: "s", html: "h", text: "t" }, { ok: false }), { ok: false, why: "not_configured" });
  let seen;
  const fake = async (url, init) => { seen = { url, init }; return { ok: true, status: 200 }; };
  assert.deepEqual(await sendMail({ to: "a@b.co", subject: "s", html: "h", text: "t", headers: { X: "1" } }, cfg, fake), { ok: true });
  assert.equal(seen.url, "https://api.resend.com/emails");
  assert.equal(seen.init.headers.Authorization, "Bearer k");
  const body = JSON.parse(seen.init.body);
  assert.deepEqual(body.to, ["a@b.co"]);
  assert.equal(body.from, "Tracely <hello@jointracely.com>");
  assert.deepEqual(await sendMail({ to: "a@b.co" }, cfg, async () => ({ ok: false, status: 422 })), { ok: false, why: "http_422" });
  assert.deepEqual(await sendMail({ to: "a@b.co" }, cfg, async () => { throw new Error("offline"); }), { ok: false, why: "network" });
});
