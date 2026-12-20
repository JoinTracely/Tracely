/**
 * The two onboarding emails (lib/onboard.js says when each goes and why).
 *
 * House rules for them (owner, 2026-12-19): one job and one button each;
 * plain enough to read like a note, no images; the link opens /get on the
 * laptop with the person's code; "personal Google account" because a school
 * one is often blocked from signing in to apps; the reminder says it is the
 * only one. Every email is signed "Best regards, Tracely team" (owner,
 * 2026-12-20) and carries a one-click unsubscribe (RFC 8058 headers); the
 * marketing ones also show an unsubscribe link and the sender's postal
 * address, which US law requires in a commercial email. Sentence case, no
 * capitals for emphasis.
 *
 * Without a postal address (owner, 2026-12-20: no PO box yet) the welcome is
 * a plain note that only delivers the link the person asked for: no product
 * pitch, its own subject, and no footer line, so it says "you asked" once
 * (owner, 2026-12-20). lib/onboard.js drops its reminder. The reminder never
 * renders without one.
 */
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

export const SUBJECTS = {
  link: "Your Tracely link",
  welcome: "Your free month of Tracely Student is ready",
  reminder: "Doing homework tonight? Add Tracely in 30 seconds",
};
const STYLE_NAME = { mla: "MLA", apa: "APA", chicago: "Chicago" };

/**
 * { subject, html, text, headers } for `kind` ("welcome" | "reminder").
 * `row` is an onboard_signups row; `links` gives siteUrl and apiUrl (no
 * trailing slash), `postal` the sender's address, `when` the reminder's
 * evening in words ("tonight", "tomorrow evening", "on Sunday evening").
 */
export function renderOnboardEmail(kind, row, { siteUrl = "https://jointracely.com", apiUrl = "https://api.jointracely.com", postal = "", when = "tonight" } = {}) {
  const getUrl = `${siteUrl}/get/?c=${encodeURIComponent(row.code)}&from=${kind}`;
  const unsubUrl = `${apiUrl}/api/onboard/unsubscribe?t=${encodeURIComponent(row.unsub)}`;
  const style = STYLE_NAME[row.style] ? ` in ${STYLE_NAME[row.style]}` : "";
  const plain = kind === "welcome" && !postal;
  const subject = plain ? SUBJECTS.link : SUBJECTS[kind];
  const paras = plain
    ? {
        preheader: "Open it on your laptop. It takes about 30 seconds.",
        lead: "Here's the Tracely link you asked for. Open it on your laptop in Chrome:",
        after: [
          "Sign in with your personal Google account and your free month of the Student plan starts by itself. No card, nothing to cancel.",
          "Then open any essay in Google Docs and Tracely starts checking it.",
        ],
      }
    : kind === "welcome"
    ? {
        preheader: "Open it on your laptop. It takes about 30 seconds.",
        lead: "Here's your Tracely link. Tracely lives in Chrome on your laptop, so open this there when you sit down to write:",
        after: [
          "Sign in with your personal Google account and your free month of the Student plan starts by itself. No card, nothing to cancel.",
          `Then open any essay in Google Docs. Tracely underlines the claims that need a source, finds one, and cites it for you${style}.`,
        ],
        why: `You asked for this link at jointracely.com. We'll send one reminder ${when}, then nothing else.`,
      }
    : {
        preheader: "Your free month of Student is still waiting.",
        lead: "On your laptop? This is the moment.",
        after: [
          "It takes about 30 seconds. Sign in with your personal Google account and your free month of the Student plan starts by itself.",
          "This is the only reminder we'll send.",
        ],
        why: "You asked for your Tracely link at jointracely.com.",
      };
  const button = "Add Tracely to Chrome";
  const text = [
    paras.lead, "", `${button}: ${getUrl}`, "", ...paras.after.flatMap((p) => [p, ""]), "Best regards,", "Tracely team",
    ...(plain ? [] : ["", "--", paras.why, `Unsubscribe: ${unsubUrl}`, postal ? `Tracely, ${postal}` : "Tracely"]),
  ].join("\n");
  const P = (s, extra = "") => `<p style="margin:0 0 16px;font-size:16px;line-height:1.5;color:#1c1c1c;${extra}">${esc(s)}</p>`;
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(subject)}</title></head>
<body style="margin:0;padding:0;background:#ffffff;">
<span style="display:none!important;visibility:hidden;opacity:0;color:transparent;height:0;width:0;overflow:hidden;">${esc(paras.preheader)}</span>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#ffffff;"><tr><td align="center" style="padding:32px 16px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
<tr><td>
${P(paras.lead)}
<table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0 24px;"><tr><td style="border-radius:10px;background:#1c1c1c;">
<a href="${esc(getUrl)}" style="display:inline-block;padding:14px 22px;font-size:16px;font-weight:600;line-height:20px;color:#ffffff;text-decoration:none;border-radius:10px;">${esc(button)}</a>
</td></tr></table>
${paras.after.map((p) => P(p)).join("\n")}
<p style="margin:24px 0 16px;font-size:16px;line-height:1.5;color:#1c1c1c;">Best regards,<br>Tracely team</p>
${plain ? "" : `<p style="margin:32px 0 0;padding-top:16px;border-top:1px solid #ededed;font-size:12px;line-height:1.5;color:#737373;">${esc(paras.why)} <a href="${esc(unsubUrl)}" style="color:#737373;">Unsubscribe</a><br>${esc(postal ? `Tracely, ${postal}` : "Tracely")}</p>`}
</td></tr></table>
</td></tr></table>
</body></html>`;
  return {
    subject,
    html,
    text,
    headers: { "List-Unsubscribe": `<${unsubUrl}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" },
  };
}
