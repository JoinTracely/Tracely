/* POST /api/cited-check: could a work "Find the cited work" found be the one
 * a sentence's citation means (lib/prompts/citedCheck.js)?
 *
 * The extension sends the sentence, its in-text citation and at most three
 * catalogue records (title, authors, year, venue, type: the fields
 * compareSource returned, nothing of the document). The answer is one fit per
 * record: "not" (with a short reason the card shows), "is" or "unsure". A
 * record the answer leaves out, or a fit that is not one of the three, is
 * "unsure". Answers are kept in memory by what was asked, so asking again
 * costs nothing.
 *
 * With `read: true` (extension 2.21.122+) each record is also READ, as a
 * source search reads its results (lib/sourceVerify.js: the abstract or the
 * open copy its DOI leads to, one call that judges it against the sentence, a
 * quote found in its own text): `read` is "backs" (with `quote` and
 * `readFrom`), "contradicts", "topic", "unread" or "retracted". Owner,
 * 2026-12-23, of "(Kiger)" on a sentence about the Triangle fire, answered
 * with a book review of "Buried Structures": "make it so tracely will never
 * suggest a source that doesnt work with it. Tracely is the filter". Only a
 * DOI is ever fetched, never an address the caller sends.
 *
 * Most books can't be read, and being the work cited is not the same as
 * holding the claim: "(Orwell, 1949)" on the brain's share of energy found
 * 1984, and "is" was the right answer (2026-12-24). So with `read` the
 * wrong-source check's question (lib/citeFit.js, its own pinned prompt) is
 * asked of each record beside the other two calls: is the claim inside what
 * this work covers? A plain no makes a record nobody could read "not", with
 * the reason. Measured live that day on works that can't be read: 0 of 83
 * right ones ruled out, 8 of 8 swapped ones caught (eval/models/FINDINGS.md). */

import { createHash } from "node:crypto";
import { ALLOWED_MODELS, DEFAULT_MODEL, structuredCall } from "./llm.js";
import { CITED_CHECK_SYSTEM, CITED_CHECK_SCHEMA } from "./prompts/citedCheck.js";
import { verifySources } from "./sourceVerify.js";
import { runCiteFit } from "./citeFit.js";
import { normalizeDoi } from "./evidence.js";

// The output ceiling, reasoning included; server.js WORST_CALL["/api/cited-check"] keeps the same number.
export const CITED_CHECK_MAX_TOKENS = 1_200;
export const CITED_CHECK_MAX_WORKS = 3;
// The reading's own ceiling (sourceVerify.js's one judge call); the route's worst case holds both.
export const CITED_READ_MAX_TOKENS = 2_000;
// The third call's, for at most three records, and how long the card waits for it.
export const CITED_COVERS_MAX_TOKENS = 1_500;
const CITED_COVERS_TIMEOUT_MS = 12_000;
const DOI = /^10\.\d{4,9}\/[^\s"<>]+$/;
const FITS = new Set(["not", "is", "unsure"]);

const text = (v, max) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");

const citedDoi = (v) => { const d = normalizeDoi(text(v, 200)); return d && DOI.test(d) ? d : ""; };

/* The request, clamped: what reaches the model is only these fields, at
 * these lengths. Returns null when there is nothing to judge. */
export function citedCheckInput(body) {
  const sentence = text(body?.sentence, 1_000);
  const citation = text(body?.citation, 300);
  if (!sentence || !Array.isArray(body?.works)) return null;
  const read = body.read === true;
  const works = [];
  for (const w of body.works) {
    if (works.length >= CITED_CHECK_MAX_WORKS) break;
    const title = text(w?.title, 300);
    if (!title) continue;
    const id = text(w?.id, 16) || `w${works.length + 1}`;
    if (works.some((x) => x.id === id)) continue;
    works.push({
      id,
      title,
      authors: (Array.isArray(w?.authors) ? w.authors : []).map((a) => text(a, 80)).filter(Boolean).slice(0, 8),
      year: Number.isInteger(w?.year) && w.year >= 1000 && w.year <= 2100 ? w.year : null,
      venue: text(w?.venue, 200),
      type: text(w?.venueType ?? w?.type, 20),
      ...(read ? { doi: citedDoi(w?.doi) } : {}),
    });
  }
  return works.length ? { sentence, citation, works, ...(read ? { read } : {}) } : null;
}

export function citedCheckMessage({ sentence, citation, works }) {
  const lines = works.map((w) => [
    `[${w.id}] Title: ${w.title}`,
    `Authors: ${w.authors.length ? w.authors.join("; ") : "none listed"}`,
    `Year: ${w.year ?? "not given"}`,
    w.venue ? `Published in: ${w.venue}` : "",
    w.type ? `Type: ${w.type}` : "",
  ].filter(Boolean).join(" | "));
  return `SENTENCE: ${sentence}\nCITATION: ${citation || "(none given)"}\n\nRECORDS:\n${lines.join("\n")}\n\nFor each record, could it be the work cited?`;
}

/* One fit per record asked about, in the order asked; anything missing or
 * malformed is "unsure". A "not" with no reason keeps a plain one. */
export function validateCitedCheck(parsed, works) {
  const byId = new Map();
  for (const item of Array.isArray(parsed?.items) ? parsed.items : []) {
    const id = typeof item?.id === "string" ? item.id : "";
    if (!id || byId.has(id) || !FITS.has(item?.fit)) continue;
    byId.set(id, item);
  }
  return works.map(({ id }) => {
    const got = byId.get(id);
    const fit = got?.fit ?? "unsure";
    const reason = fit === "not" ? text(got?.reason, 200) || "This record doesn't look like the work your sentence cites." : "";
    return { id, fit, reason };
  });
}

const CACHE_MAX = 2_000;
const cache = new Map(); // sha256 of the clamped request -> results, oldest first
export const citedCheckKey = (input) => createHash("sha256").update(JSON.stringify(input)).digest("hex");
export function cachedCitedCheck(key) {
  if (!cache.has(key)) return null;
  const results = cache.get(key);
  cache.delete(key);
  cache.set(key, results); // most recently used last
  return results;
}
export function rememberCitedCheck(key, results) {
  cache.set(key, results);
  while (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value);
}
export function clearCitedCheckCache() {
  cache.clear();
}

/* What each record says of the sentence, one per record in the order asked:
 * { read, quote?, readFrom? }. A record with no DOI has nothing to open and is
 * "unread"; so is one whose text could not be read or judged. Never throws. */
export async function readCitedWorks({ input, model, call = structuredCall, fetchImpl, deadlineMs }) {
  const list = input.works.map((w) => ({ title: w.title, doi: w.doi || null, url: w.doi ? `https://doi.org/${w.doi}` : "", venue: w.venue, year: w.year, stance: "context" }));
  const open = list.filter((s) => s.doi);
  if (!open.length) return { reads: list.map(() => ({ read: "unread" })), usage: null };
  const out = await verifySources({ claim: input.sentence, sources: open, model, call, ...(fetchImpl ? { fetchImpl } : {}), ...(deadlineMs ? { deadlineMs } : {}) });
  const gone = new Set(out.retracted ?? []);
  const reads = list.map((s) => {
    if (gone.has(s)) return { read: "retracted" };
    if (!s.doi || s.verified !== true) return { read: "unread" };
    if (s.stance === "supports" && s.quote) return { read: "backs", quote: s.quote, readFrom: s.readFrom };
    if (s.stance === "refutes" && s.quote) return { read: "contradicts", quote: s.quote, readFrom: s.readFrom };
    return { read: "topic", readFrom: s.readFrom };
  });
  return { reads, usage: out.usage ?? null };
}

// Each record as a Works Cited entry, for the wrong-source check.
const coversItems = ({ sentence, citation, works }) => works.map((w) => ({
  id: w.id, text: sentence, cited: citation.replace(/[()[\]]/g, "").trim() || w.authors[0] || w.title,
  entry: [w.authors.slice(0, 4).join(", "), w.title, w.venue, w.year].filter(Boolean).join(". "),
}));

/* `onReadUsage`: what the reading, and the question of what each work covers,
 * cost, told before this returns or throws, so it is charged even when the
 * first call fails. `partial`: that question had no answer, so the results
 * are not to be kept. */
export async function runCitedCheck({ input, model, effort, mock = false, call = structuredCall, fetchImpl, deadlineMs, onReadUsage = null }) {
  const chosenModel = ALLOWED_MODELS.has(model) ? model : DEFAULT_MODEL;
  if (mock) {
    // Without `read`, unsure: a test page changes nothing. With it, offered as the cited work, unread.
    const results = validateCitedCheck(input.read ? { items: input.works.map((w) => ({ id: w.id, fit: "is" })) } : null, input.works);
    return { results: input.read ? results.map((r) => ({ ...r, read: "unread" })) : results, model: `${chosenModel} (mock)`, usage: { input: 0, output: 0, cached: 0 } };
  }
  const [fit, seen, covered] = await Promise.allSettled([
    call({
      model: chosenModel, system: CITED_CHECK_SYSTEM, user: citedCheckMessage(input),
      schema: CITED_CHECK_SCHEMA.schema, maxTokens: CITED_CHECK_MAX_TOKENS, what: "cited-work check", name: CITED_CHECK_SCHEMA.name, effort,
    }),
    input.read ? readCitedWorks({ input, model: chosenModel, call, fetchImpl, deadlineMs }) : null,
    input.read ? runCiteFit({ items: coversItems(input), model: chosenModel, effort, timeoutMs: CITED_COVERS_TIMEOUT_MS, maxTokens: CITED_COVERS_MAX_TOKENS, call }) : null,
  ]);
  const reading = seen.status === "fulfilled" ? seen.value : null;
  if (reading?.usage) onReadUsage?.({ model: chosenModel, usage: reading.usage });
  const covers = covered.status === "fulfilled" ? covered.value : null;
  if (covers?.usage) onReadUsage?.({ model: chosenModel, usage: covers.usage });
  if (fit.status === "rejected") throw fit.reason;
  const results = validateCitedCheck(fit.value.parsed, input.works);
  if (!input.read) return { results, model: fit.value.model, usage: fit.value.usage };
  const outside = new Map((covers?.verdicts ?? []).filter((v) => v.fit === "wrong").map((v) => [v.id, v.explanation]));
  return {
    results: results.map((r, i) => {
      const seenAs = reading?.reads[i] ?? { read: "unread" };
      const no = seenAs.read === "unread" && r.fit !== "not" ? outside.get(r.id) : null; // what its own text says outranks what the model knows of it
      return { ...r, ...(no ? { fit: "not", reason: text(no, 200) } : {}), ...seenAs };
    }),
    model: fit.value.model, usage: fit.value.usage, ...(covers ? {} : { partial: true }),
  };
}
