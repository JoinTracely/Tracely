/* A sentence about what is latest, and a source too old to say.
 *
 * Owner, 2026-12-20: "The pirate token was added in Fortnite's latest
 * update." alone in a Doc showed nothing. The lookup read Video Games
 * Chronicle of 2026-11-08 ("Pirate Shop Tokens were added to Fortnite as part
 * of its current mini-season") and the judge called it backing: what was
 * current on November 8 was read as current now. Fortnite Infinite had come
 * out since, and the token was not in it. The owner chose this rule, with no
 * change to the judge's prompt: when a sentence says what is latest, a source
 * backs it only if it is from the last RECENT_DAYS days. An older one is the
 * topic, as for a receipt that doesn't show the sentence's figure
 * (claimFigures.js). A source with no date is left as the judge said. Pure:
 * the day to count from is passed in.
 *
 * Which words. Proposed: latest, newest, this season, current, currently,
 * most recent, now. Measured (free) on the repo's 22,014 sentences of
 * invented writing before it shipped: "latest" and "newest" appear in none,
 * while "now" appears in 310, "current" in 33, "currently" in 23 and "most
 * recent" in 3, mostly where a year-old source is still right ("Most
 * teenagers now fall asleep with a phone within arm's reach", the WHO's
 * "at current levels", "The most recent increase came from the Fair Minimum
 * Wage Act, which Congress passed in 2009"). On the recorded lookups the one
 * backing it would have dropped was such a sentence ("Household solar systems
 * can now power lighting …", 2017 and 2022 sources). So only the words that
 * name the newest version of something count. "At the latest" is a deadline. */
export const RECENT_DAYS = 30;
const DAY_MS = 86_400_000;

/* The word that ties the sentence to the newest of something, or null. */
export function timeBound(claim) {
  const text = String(claim ?? "");
  for (const m of text.matchAll(/\b(latest|newest|this\s+season)\b/gi)) {
    if (m[1].toLowerCase() === "latest" && /\bat\s+the\s+$/i.test(text.slice(0, m.index))) continue;
    return m[1].toLowerCase().replace(/\s+/g, " ");
  }
  return null;
}

/* The latest day a source can be from, as a time: its date, else the last
 * day of its month, else the last day of its year. null without one. */
export function sourceTime(s) {
  const date = String(s?.date ?? "").trim();
  let m = date.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) {
    const t = Date.UTC(+m[1], +m[2] - 1, +m[3]);
    return Number.isFinite(t) ? t : null;
  }
  m = date.match(/^(\d{4})-(\d{2})$/);
  if (m) return Date.UTC(+m[1], +m[2], 0);
  const year = Number(s?.year ?? (date.match(/^(\d{4})$/)?.[1] ?? NaN));
  if (Number.isInteger(year) && year > 1000) return Date.UTC(year, 11, 31);
  return null;
}

/* { word, days } when the sentence is about the latest of something and the
 * source is older than RECENT_DAYS; null when the rule has nothing to say. */
export function staleFor(claim, source, now = new Date()) {
  const word = timeBound(claim);
  if (!word) return null;
  const t = sourceTime(source);
  const today = now instanceof Date ? now.getTime() : Number(now);
  if (t == null || !Number.isFinite(today)) return null;
  const days = Math.floor((today - t) / DAY_MS);
  return days > RECENT_DAYS ? { word, days } : null;
}
