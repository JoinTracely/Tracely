/**
 * Sending email, for onboarding only (lib/onboard.js). One provider, Resend,
 * over its HTTP API: zero dependencies, and a free tier.
 *
 * Set in the host's environment, never in the repo:
 *   RESEND_API_KEY and MAIL_FROM (an address on a domain verified with the
 *     provider, e.g. "Tracely <info@jointracely.com>"): with both, the
 *     welcome sends (`ok`). It only delivers the link the person asked for.
 *   MAIL_POSTAL_ADDRESS: the postal address US law (CAN-SPAM) requires in a
 *     commercial email; a PO box or a business mailbox, never a home address.
 *     The reminder, the marketing one, sends only with it as well
 *     (`reminders`). Owner, 2026-12-20: no PO box yet, so the link goes now
 *     and the reminder waits (lib/onboard.js).
 *   MAIL_REPLY_TO is optional.
 * /api/status reports `onboardMail` and `onboardReminder`, never a value.
 */
export function mailConfig(env = process.env) {
  const key = String(env.RESEND_API_KEY ?? "").trim();
  const from = String(env.MAIL_FROM ?? "").trim();
  const postal = String(env.MAIL_POSTAL_ADDRESS ?? "").trim();
  const replyTo = String(env.MAIL_REPLY_TO ?? "").trim() || "info@jointracely.com";
  const ok = Boolean(key && from);
  return { key, from, postal, replyTo, ok, reminders: ok && Boolean(postal) };
}

/** { ok } or { ok: false, why }. Never throws, never logs the address. */
export async function sendMail({ to, subject, html, text, headers }, cfg = mailConfig(), fetchImpl = fetch) {
  if (!cfg.ok) return { ok: false, why: "not_configured" };
  try {
    const res = await fetchImpl("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${cfg.key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: cfg.from, to: [to], subject, html, text, reply_to: cfg.replyTo, headers }),
      signal: AbortSignal.timeout(10_000),
    });
    return res.ok ? { ok: true } : { ok: false, why: `http_${res.status}` };
  } catch {
    return { ok: false, why: "network" };
  }
}
