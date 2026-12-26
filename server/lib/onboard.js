/**
 * Onboarding: the address a phone visitor leaves on jointracely.com/start, the
 * two emails it gets, and the free month of Student its code claims.
 *
 * Who it is for: someone who arrives from Instagram on a phone, tries Tracely
 * on a sample essay, and cannot install a Chrome extension there. The page
 * gets a code from POST /api/onboard/signup; the email (or the phone's share
 * menu) carries a link with it to the laptop, where /get installs Tracely and
 * claims the month.
 *
 * The emails, and the rules that keep them from being annoying (owner,
 * 2026-12-19, after Duolingo's reminders):
 *   welcome   right away: the link, and how the free month starts. Skipped if
 *             it could not go out within 6 hours (no mail key yet, provider
 *             down): "here's your link" a day late reads as a mistake.
 *   reminder  once, at 8 to 9 pm in the person's own time zone, the first such
 *             evening at least 45 minutes away and never a Friday or Saturday
 *             (Sunday instead): when a laptop is open for homework. Skipped
 *             once the code is claimed, once an account with this address has
 *             signed in, or after an unsubscribe. A server that was down at
 *             8 pm moves it to the next evening rather than mailing at night.
 *             It is the only reminder, and it says so.
 *   Nothing else, ever. An unsubscribe is kept as a hash of the address, so
 *   "never again" holds without keeping the address itself.
 *   No postal address yet (MAIL_POSTAL_ADDRESS; owner, 2026-12-20: no PO box
 *   yet): the welcome goes as a plain note with only the link, and its
 *   reminder is dropped (`no_postal`). So is any
 *   reminder whose evening comes while the address is missing: nobody gets a
 *   late reminder when it arrives.
 *
 * The free month: 30 days of the Student plan (GRANT_PLAN; it was Pro until
 * the owner changed it the same day) over the account's own plan, once per
 * account, no card and nothing to cancel (pro_grants, whose `plan` column says
 * which plan each month gives). Claimed with the code
 * (POST /api/onboard/claim, signed in), or, as an unclaimed purchase is
 * (lib/billing.js claimPendingForUser), when an account whose confirmed email
 * left an address here signs in. lib/entitlement.js applies it per request.
 *
 * Retention: a signup row (address, time zone, code) goes 60 days after it was
 * made, claimed or not. Step counts are per day, step and source, with nobody
 * in them, and go after 400 days. A grant stays while its account exists: it
 * is what makes the month once per account (accountPurge removes it).
 */
import { randomBytes, randomInt, createHash } from "node:crypto";
import { db } from "./db.js";
import { renderOnboardEmail } from "./onboardEmails.js";

const DAY_MS = 86_400_000;
export const GRANT_DAYS = 30;
/* The plan a free month gives (owner, 2026-12-19: Student, not Pro). */
export const GRANT_PLAN = "student";
export const SIGNUP_KEEP_DAYS = 60;
export const STEP_KEEP_DAYS = 400;
export const WELCOME_STALE_MS = 6 * 3_600_000;
export const REMINDER_MIN_GAP_MS = 45 * 60_000;
/* A reminder whose evening passed more than this long ago (the server was
 * down, or mail was not configured yet) moves to the next evening. */
export const REMINDER_LATE_MS = 75 * 60_000;
export const FALLBACK_TZ = "America/New_York";
export const MAX_TRIES = 5;
/* A ceiling on new free months a day, whatever the rate limits let through:
 * each is a month of Student spend. ONBOARD_DAILY_GRANTS overrides it. */
export const DEFAULT_DAILY_GRANTS = 300;

/* What the onboarding pages may count (POST /api/onboard/event). Anything
 * else is dropped, so a page can never write free text into the database. */
export const STEPS = new Set([
  // /start since 2026-12-21: the page on screen for 3 seconds, for 10, and a tap in the email box.
  "offer_seen", "offer_stay", "email_tap",
  "start_open", "start_go", "q_writing", "q_style", "lesson_tap", "lesson_find", "lesson_cite", "lesson_done",
  "q_heard", "heard_instagram", "heard_tiktok", "heard_youtube", "heard_friend", "heard_teacher", "heard_other",
  "handoff_email", "handoff_share", "handoff_copy", "handoff_phone", "handoff_desktop",
  "get_open", "get_store", "get_signin", "get_claimed", "get_try", "welcome_open", "welcome_signin", "welcome_try",
  // The extension's first page asks the same question with two more answers (src "extension").
  "heard_google", "heard_ai",
]);
export const STYLES = { mla: "MLA", apa: "APA", chicago: "Chicago" };

const stmts = new Map();
const q = (sql) => {
  let s = stmts.get(sql);
  if (!s) { s = db.prepare(sql); stmts.set(sql, s); }
  return s;
};
const token = (bytes) => randomBytes(bytes).toString("base64url");
export const hashEmail = (email) => createHash("sha256").update(String(email)).digest("hex");

/** A lowercase address, or null when it cannot be one. */
export function normalizeEmail(raw) {
  if (typeof raw !== "string") return null;
  const e = raw.trim().toLowerCase();
  if (e.length < 6 || e.length > 254) return null;
  const at = e.lastIndexOf("@");
  if (at < 1 || at !== e.indexOf("@")) return null;
  const local = e.slice(0, at), domain = e.slice(at + 1);
  if (local.length > 64 || /[\s"<>(),;:[\]\\]/.test(local) || local.startsWith(".") || local.endsWith(".") || local.includes("..")) return null;
  if (!/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/.test(domain)) return null;
  return e;
}

/** An IANA time zone this runtime knows, else US Eastern (owner's rule). */
export function cleanTimeZone(tz) {
  if (typeof tz !== "string" || tz.length === 0 || tz.length > 64) return FALLBACK_TZ;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return tz;
  } catch {
    return FALLBACK_TZ;
  }
}

export const cleanSrc = (src) => (typeof src === "string" ? src.toLowerCase().replace(/[^a-z0-9_-]/g, "").slice(0, 24) : "");

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
/** The wall clock in `tz` at instant `at`. */
export function wallClock(at, tz) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: tz, hourCycle: "h23", weekday: "short",
    year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
  }).formatToParts(new Date(at));
  const get = (t) => parts.find((p) => p.type === t)?.value;
  return { y: Number(get("year")), mo: Number(get("month")), d: Number(get("day")), h: Number(get("hour")), mi: Number(get("minute")), s: Number(get("second")), wd: WEEKDAYS.indexOf(get("weekday")) };
}
const offsetAt = (at, tz) => {
  const w = wallClock(at, tz);
  return Date.UTC(w.y, w.mo - 1, w.d, w.h, w.mi, w.s) - Math.floor(at / 1000) * 1000;
};
/** The instant at which the wall clock in `tz` reads y-mo-d h:mi. */
export function instantOf(y, mo, d, h, mi, tz) {
  const guess = Date.UTC(y, mo - 1, d, h, mi);
  const first = guess - offsetAt(guess, tz);
  return guess - offsetAt(first, tz); // across a clock change the offset at the answer can differ
}

/**
 * When the reminder goes: 8 pm plus `minute` (0 to 59, spread so a night's
 * reminders do not leave in one burst) on the first Sunday-to-Thursday
 * evening in `tz` that is at least REMINDER_MIN_GAP_MS after `at`.
 */
export function reminderAt(at, tz, minute = 0) {
  const w = wallClock(at, tz);
  for (let i = 0; i < 10; i++) {
    const day = new Date(Date.UTC(w.y, w.mo - 1, w.d + i));
    const wd = day.getUTCDay();
    if (wd === 5 || wd === 6) continue; // Friday and Saturday evenings are not homework evenings
    const t = instantOf(day.getUTCFullYear(), day.getUTCMonth() + 1, day.getUTCDate(), 20, minute, tz);
    if (t - at >= REMINDER_MIN_GAP_MS) return t;
  }
  return at + DAY_MS; // unreachable: ten days always hold a Sunday-to-Thursday evening
}

/** "tonight", "tomorrow evening" or "on Sunday evening": when the reminder lands, in words. */
export function reminderWords(createdAt, reminderAtMs, tz) {
  const a = wallClock(createdAt, tz), b = wallClock(reminderAtMs, tz);
  const days = Math.round((Date.UTC(b.y, b.mo - 1, b.d) - Date.UTC(a.y, a.mo - 1, a.d)) / DAY_MS);
  if (days <= 0) return "tonight";
  if (days === 1) return "tomorrow evening";
  return `on ${["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][b.wd]} evening`;
}

export function isUnsubscribed(email) {
  if (!email) return true;
  return Boolean(q("SELECT 1 FROM onboard_unsubscribed WHERE email_hash = ?").get(hashEmail(email)));
}

/**
 * A new signup. `email` is optional: the page's "send it to myself" asks for a
 * code with no address, and gets no email. An address that asked in the last
 * day gets its code back and no second welcome. An address that unsubscribed
 * gets a code and no email (the page always shows the link as well).
 * Returns { code } or { error: "bad_email" }.
 */
export function createSignup({ email, tz, src, style, at = Date.now(), minute = randomInt(60) } = {}) {
  const zone = cleanTimeZone(tz);
  let e = null;
  if (email !== undefined && email !== null && String(email).trim() !== "") {
    e = normalizeEmail(email);
    if (!e) return { error: "bad_email" };
  }
  /* The same address again within a day (security review, 2026-12-20): a
   * new code with no address on it and no email, never the first signup's
   * code. Handing that back gave anyone who typed a stranger's address the
   * stranger's link: they could claim the month with it and cancel the
   * stranger's reminder. The first email still carries the first link, and
   * the address still claims on sign-in (claimByEmail reads the first row). */
  if (e) {
    const prev = q("SELECT code, welcome_state FROM onboard_signups WHERE email = ? AND created_at > ? ORDER BY created_at DESC LIMIT 1").get(e, at - DAY_MS);
    if (prev) {
      const code = token(9);
      q(`INSERT INTO onboard_signups (code, email, tz, unsub, src, style, created_at, welcome_at, welcome_state, reminder_at, reminder_state)
         VALUES (?, '', ?, ?, ?, ?, ?, NULL, 'none', NULL, 'none')`).run(
        code, zone, token(18), cleanSrc(src), Object.hasOwn(STYLES, style) ? style : null, at,
      );
      return { code, mailed: prev.welcome_state !== "none" };
    }
  }
  const code = token(9);
  // A day's emails are capped (ONBOARD_DAILY_EMAILS): every address typed on
  // /start gets mail, so without one a script could send Tracely's welcome
  // to thousands of strangers, past Resend's quota and into spam folders.
  // Over the cap the person still gets their code, on the page.
  const mail = Boolean(e) && !isUnsubscribed(e) && mailsSince(at) < dailyMailCap();
  q(`INSERT INTO onboard_signups (code, email, tz, unsub, src, style, created_at, welcome_at, welcome_state, reminder_at, reminder_state)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
    code, e ?? "", zone, token(18), cleanSrc(src), Object.hasOwn(STYLES, style) ? style : null, at,
    e ? at : null, mail ? "due" : "none",
    e ? reminderAt(at, zone, minute) : null, mail ? "due" : "none",
  );
  return { code, mailed: mail };
}

const mailsSince = (at) => q("SELECT COUNT(*) AS n FROM onboard_signups WHERE welcome_at > ? AND welcome_state <> 'none'").get(at - DAY_MS).n;
/** ONBOARD_DAILY_EMAILS: welcomes a day, under Resend's free 100. Junk or empty is 90. */
export function dailyMailCap(env = process.env) {
  const raw = String(env.ONBOARD_DAILY_EMAILS ?? "").trim();
  const n = Number(raw);
  return raw !== "" && Number.isInteger(n) && n >= 0 ? n : 90;
}

export function signupByCode(code) {
  if (typeof code !== "string" || code.length > 40) return null;
  return q("SELECT * FROM onboard_signups WHERE code = ?").get(code) ?? null;
}

/** The account's grant, if one is running: its end, ms. */
export function activeGrant(userId, at = Date.now()) {
  return grantOf(userId, at)?.until ?? null;
}

/** The account's grant, if one is running: `{ until, plan }`. */
export function grantOf(userId, at = Date.now()) {
  if (!userId) return null;
  try {
    const row = q("SELECT until, plan FROM pro_grants WHERE user_id = ?").get(String(userId));
    return row && row.until > at ? { until: row.until, plan: row.plan || "pro" } : null;
  } catch {
    return null; // never let a grant lookup break a plan resolution
  }
}

const grantsSince = (at) => q("SELECT COUNT(*) AS n FROM pro_grants WHERE granted_at > ?").get(at - DAY_MS).n;
const dailyGrantCap = (env = process.env) => {
  const n = Number(env.ONBOARD_DAILY_GRANTS);
  return Number.isInteger(n) && n >= 0 ? n : DEFAULT_DAILY_GRANTS;
};

/**
 * The free month, claimed with a code by a signed-in account.
 *   { until, plan }                  granted now, or this account already holds this code's month
 *   { until, plan, already: true }   the account had its month already (another code, or by email)
 *   { error }                  sign_in | unknown_code | code_used | busy
 */
export function claimCode({ code, userId, at = Date.now(), cap = dailyGrantCap() } = {}) {
  if (!userId) return { error: "sign_in" };
  const row = signupByCode(code);
  if (!row) return { error: "unknown_code" };
  if (row.claimed_by && row.claimed_by !== userId) return { error: "code_used" };
  const prev = q("SELECT until, code, plan FROM pro_grants WHERE user_id = ?").get(String(userId));
  if (prev) {
    // Another code, for an account that already has its month: its reminder
    // stops, but the code is NOT used up (security review, 2026-12-20). It may
    // be someone else's forwarded link, and it is still theirs to claim.
    if (!row.claimed_by && prev.code !== row.code) {
      q("UPDATE onboard_signups SET reminder_state = CASE WHEN reminder_state = 'due' THEN 'claimed' ELSE reminder_state END WHERE code = ?").run(row.code);
    }
    const plan = prev.plan || "pro";
    return prev.code === row.code ? { until: prev.until, plan } : { until: prev.until, plan, already: true };
  }
  if (grantsSince(at) >= cap) return { error: "busy" };
  const until = at + GRANT_DAYS * DAY_MS;
  q("INSERT INTO pro_grants (user_id, until, source, code, granted_at, plan) VALUES (?, ?, 'onboarding', ?, ?, ?)").run(String(userId), until, row.code, at, GRANT_PLAN);
  markClaimed(row.code, userId, at);
  return { until, plan: GRANT_PLAN };
}

function markClaimed(code, userId, at) {
  q(`UPDATE onboard_signups SET claimed_by = ?, claimed_at = ?,
       reminder_state = CASE WHEN reminder_state = 'due' THEN 'claimed' ELSE reminder_state END
     WHERE code = ?`).run(String(userId), at, code);
}

/**
 * The month claimed without the code: an account whose CONFIRMED email left an
 * address on /start signs in (lib/entitlement.js, uncached path). Google
 * verified the address, the same trust claimPendingForUser extends. Returns the
 * grant's end, or null.
 */
export function claimByEmail({ userId, email, at = Date.now() } = {}) {
  const e = normalizeEmail(email ?? "");
  if (!userId || !e) return null;
  try {
    if (q("SELECT 1 FROM pro_grants WHERE user_id = ?").get(String(userId))) return null;
    const row = q("SELECT code FROM onboard_signups WHERE email = ? AND claimed_by IS NULL ORDER BY created_at DESC LIMIT 1").get(e);
    if (!row) return null;
    const out = claimCode({ code: row.code, userId, at });
    return out.until ?? null;
  } catch {
    return null;
  }
}

/** An unsubscribe by the token in an email's link. True when the token named a signup. */
export function unsubscribe(tokenValue, at = Date.now()) {
  if (typeof tokenValue !== "string" || tokenValue.length < 10 || tokenValue.length > 64) return false;
  const row = q("SELECT email FROM onboard_signups WHERE unsub = ?").get(tokenValue);
  if (!row) return false;
  if (row.email) {
    q("INSERT OR IGNORE INTO onboard_unsubscribed (email_hash, at) VALUES (?, ?)").run(hashEmail(row.email), at);
    q(`UPDATE onboard_signups SET
         welcome_state = CASE WHEN welcome_state = 'due' THEN 'unsubscribed' ELSE welcome_state END,
         reminder_state = CASE WHEN reminder_state = 'due' THEN 'unsubscribed' ELSE reminder_state END
       WHERE email = ?`).run(row.email);
  }
  return true;
}

/** Count one step of the onboarding pages. False when the step is not one of STEPS. */
export function countStep(step, src, at = Date.now()) {
  if (!STEPS.has(step)) return false;
  const day = new Date(at).toISOString().slice(0, 10);
  q("INSERT INTO onboard_steps (day, step, src, n) VALUES (?, ?, ?, 1) ON CONFLICT(day, step, src) DO UPDATE SET n = n + 1").run(day, step, cleanSrc(src));
  return true;
}

/** The operator's view (GET /api/admin/onboarding): step counts and email outcomes, no addresses. */
export function onboardingReport({ days = 14, at = Date.now() } = {}) {
  const since = new Date(at - days * DAY_MS).toISOString().slice(0, 10);
  const steps = q("SELECT step, src, SUM(n) AS n FROM onboard_steps WHERE day >= ? GROUP BY step, src ORDER BY n DESC").all(since);
  const states = (col) => Object.fromEntries(q(`SELECT ${col} AS s, COUNT(*) AS n FROM onboard_signups WHERE created_at > ? GROUP BY ${col}`).all(at - days * DAY_MS).map((r) => [r.s, r.n]));
  const signups = q("SELECT COUNT(*) AS n, SUM(email != '') AS emails, SUM(claimed_at IS NOT NULL) AS claimed FROM onboard_signups WHERE created_at > ?").get(at - days * DAY_MS);
  const grants = q("SELECT COUNT(*) AS n FROM pro_grants WHERE granted_at > ?").get(at - days * DAY_MS).n;
  return { days, steps, signups: { codes: signups.n, emails: signups.emails ?? 0, claimed: signups.claimed ?? 0 }, welcome: states("welcome_state"), reminder: states("reminder_state"), grants };
}

/** Retention (see the header): rows past their age go. Returns how many. */
export function purgeOnboarding(at = Date.now()) {
  const a = q("DELETE FROM onboard_signups WHERE created_at < ?").run(at - SIGNUP_KEEP_DAYS * DAY_MS).changes;
  const b = q("DELETE FROM onboard_steps WHERE day < ?").run(new Date(at - STEP_KEEP_DAYS * DAY_MS).toISOString().slice(0, 10)).changes;
  return a + b;
}

/**
 * Send what is due. `send` is lib/mail.js sendMail (or a test's), `config` its
 * mailConfig(); `accountExists(email)` is lib/billing.js findUserIdByEmail
 * (truthy when an account with that confirmed address exists). Nothing is
 * sent, and nothing changes, while mail is not configured: the rows wait, and
 * the welcome then goes stale and the reminder moves to an evening.
 */
export async function sendDueEmails({ send, config, accountExists = async () => null, at = Date.now(), limit = 20, links } = {}) {
  const out = { sent: 0, skipped: 0, failed: 0, moved: 0 };
  if (!config?.ok || typeof send !== "function") return out;
  const codes = q(`SELECT code FROM onboard_signups
     WHERE ((welcome_state = 'due' AND welcome_at <= ?) OR (reminder_state = 'due' AND reminder_at <= ?)) AND next_try <= ?
     ORDER BY created_at LIMIT ?`).all(at, at, at, limit).map((r) => r.code);
  for (const code of codes) {
    // The welcome first, then the reminder, each from a fresh read of the row.
    for (const kind of ["welcome", "reminder"]) {
      const row = q("SELECT * FROM onboard_signups WHERE code = ?").get(code);
      if (!row || row[`${kind}_state`] !== "due" || row[`${kind}_at`] > at || row.next_try > at) continue;
      const setState = (state) => q(`UPDATE onboard_signups SET ${kind}_state = ?, tries = 0, next_try = 0 WHERE code = ?`).run(state, code);
      if (isUnsubscribed(row.email)) { setState("unsubscribed"); out.skipped++; continue; }
      if (kind === "welcome" && at - row.welcome_at > WELCOME_STALE_MS) { setState("stale"); out.skipped++; continue; }
      if (kind === "reminder") {
        if (row.welcome_state === "due") continue; // the welcome is still being retried: it goes first
        // The reminder is the marketing email: never without a postal address.
        if (!config.postal) { setState("no_postal"); out.skipped++; continue; }
        if (row.claimed_at) { setState("claimed"); out.skipped++; continue; }
        // Its evening passed long ago (the server was down, or mail was not
        // configured yet), or the welcome only just went: the next evening.
        if (at - row.reminder_at > REMINDER_LATE_MS || (row.welcome_state === "sent" && at - row.welcome_at < REMINDER_MIN_GAP_MS)) {
          const minute = wallClock(row.reminder_at, row.tz).mi;
          q("UPDATE onboard_signups SET reminder_at = ? WHERE code = ?").run(reminderAt(at, row.tz, minute), code);
          out.moved++;
          continue;
        }
        let exists = null;
        try { exists = await accountExists(row.email); } catch { exists = null; }
        if (exists) { setState("signed_in"); out.skipped++; continue; }
      }
      const mail = renderOnboardEmail(kind, row, { ...links, postal: config.postal, when: reminderWords(row.created_at, row.reminder_at, row.tz) });
      let result;
      try { result = await send({ to: row.email, ...mail }); } catch { result = { ok: false }; }
      if (result?.ok) {
        setState("sent");
        // A welcome's time becomes when it went, so the reminder keeps its distance.
        if (kind === "welcome") {
          q("UPDATE onboard_signups SET welcome_at = ? WHERE code = ?").run(at, code);
          // A welcome sent without a postal address is the only email: no
          // reminder follows it, now or once the address is set.
          if (!config.postal) q("UPDATE onboard_signups SET reminder_state = 'no_postal' WHERE code = ? AND reminder_state = 'due'").run(code);
        }
        out.sent++;
        continue;
      }
      const tries = row.tries + 1;
      if (tries >= MAX_TRIES) { setState("failed"); out.failed++; continue; }
      q("UPDATE onboard_signups SET tries = ?, next_try = ? WHERE code = ?").run(tries, at + 5 * 60_000 * 2 ** (tries - 1), code);
      out.failed++;
      break; // the row waits for its next try
    }
  }
  return out;
}
