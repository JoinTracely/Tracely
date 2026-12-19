/**
 * Sending email, for onboarding only (lib/onboard.js). One provider, Resend,
 * over its HTTP API: zero dependencies, and a free tier.
 *
 * Nothing sends until all three are set in the host's environment (never in
 * the repo): RESEND_API_KEY, MAIL_FROM (an address on a domain verified with
 * the provider, e.g. "Tracely <hello@jointracely.com>") and MAIL_POSTAL_ADDRESS
 * (the postal address US law requires in a commercial email; a PO box or a
 * business mailbox, not a home address). MAIL_REPLY_TO is optional. /api/status
 * reports `onboardMail` so an operator can see whether it is on, never a value.
 */
export function mailConfig(env = process.env) {
  const key = String(env.RESEND_API_KEY ?? "").trim();
  const from = String(env.MAIL_FROM ?? "").trim();
  const postal = String(env.MAIL_POSTAL_ADDRESS ?? "").trim();
  const replyTo = String(env.MAIL_REPLY_TO ?? "").trim() || "info@jointracely.com";
  return { key, from, postal, replyTo, ok: Boolean(key && from && postal) };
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
