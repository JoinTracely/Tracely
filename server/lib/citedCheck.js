/* POST /api/cited-check: could a work "Find the cited work" found be the one
 * a sentence's citation means (lib/prompts/citedCheck.js)?
 *
 * The extension sends the sentence, its in-text citation and at most three
 * catalogue records (title, authors, year, venue, type: the fields
 * compareSource returned, nothing of the document). The answer is one fit per
 * record: "not" (with a short reason the card shows), "is" or "unsure". A
 * record the answer leaves out, or a fit that is not one of the three, is
 * "unsure", so a bad answer can never take a citation away. Answers are kept
 * in memory by what was asked, so asking again costs nothing. */

import { createHash } from "node:crypto";
import { ALLOWED_MODELS, DEFAULT_MODEL, structuredCall } from "./llm.js";
import { CITED_CHECK_SYSTEM, CITED_CHECK_SCHEMA } from "./prompts/citedCheck.js";

// The output ceiling, reasoning included; server.js WORST_CALL["/api/cited-check"] keeps the same number.
export const CITED_CHECK_MAX_TOKENS = 1_200;
export const CITED_CHECK_MAX_WORKS = 3;
const FITS = new Set(["not", "is", "unsure"]);

const text = (v, max) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");

/* The request, clamped: what reaches the model is only these fields, at
 * these lengths. Returns null when there is nothing to judge. */
export function citedCheckInput(body) {
  const sentence = text(body?.sentence, 1_000);
  const citation = text(body?.citation, 300);
  if (!sentence || !Array.isArray(body?.works)) return null;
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
    });
  }
  return works.length ? { sentence, citation, works } : null;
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

export async function runCitedCheck({ input, model, effort, mock = false }) {
  const chosenModel = ALLOWED_MODELS.has(model) ? model : DEFAULT_MODEL;
  if (mock) return { results: validateCitedCheck(null, input.works), model: `${chosenModel} (mock)`, usage: { input: 0, output: 0, cached: 0 } };
  const raw = await structuredCall({
    model: chosenModel, system: CITED_CHECK_SYSTEM, user: citedCheckMessage(input),
    schema: CITED_CHECK_SCHEMA.schema, maxTokens: CITED_CHECK_MAX_TOKENS, what: "cited-work check", name: CITED_CHECK_SCHEMA.name, effort,
  });
  return { results: validateCitedCheck(raw.parsed, input.works), model: raw.model, usage: raw.usage };
}
