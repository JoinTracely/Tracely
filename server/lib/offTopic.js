/* POST /api/off-topic: which of a document's sentences don't belong in it
 * at all (lib/prompts/offTopic.js)? Owner, 2026-12-20, after a line about a
 * Fortnite update sat unmarked at the end of a physics lab report.
 *
 * The extension sends the document (its opening and end when it is long),
 * its kind of writing when it knows it, and the sentences it has not asked
 * about yet (at most 40, by the ids it keeps them under). The answer lists
 * only the sentences that don't fit, each with a reason the card shows; an
 * id the request did not send, or one listed twice, is dropped, so a bad
 * answer can shade nothing that was not asked about. Answers are kept in
 * memory by what was asked, so asking again costs nothing. */

import { createHash } from "node:crypto";
import { ALLOWED_MODELS, DEFAULT_MODEL, structuredCall } from "./llm.js";
import { OFF_TOPIC_SYSTEM, OFF_TOPIC_SCHEMA } from "./prompts/offTopic.js";

// The output ceiling, reasoning included; server.js WORST_CALL["/api/off-topic"] keeps the same number.
export const OFF_TOPIC_MAX_TOKENS = 1_500;
export const OFF_TOPIC_MAX_SENTENCES = 40;
export const OFF_TOPIC_MAX_LINES = 5; // more than this many stray lines is a document about several things
// The document as the model reads it: all of it up to 12,000 characters, else its opening and its end.
export const OFF_TOPIC_DOC_HEAD = 9_000, OFF_TOPIC_DOC_TAIL = 3_000;
const SENTENCE_CHARS = 600, SENTENCES_CHARS = 8_000;
const FALLBACK_REASON = "This doesn't seem to be about the rest of your document.";

const text = (v, max) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");

export function offTopicExcerpt(doc) {
  const t = typeof doc === "string" ? doc.replace(/\r\n?/g, "\n").trim() : "";
  return t.length <= OFF_TOPIC_DOC_HEAD + OFF_TOPIC_DOC_TAIL ? t : `${t.slice(0, OFF_TOPIC_DOC_HEAD)}\n[…]\n${t.slice(-OFF_TOPIC_DOC_TAIL)}`;
}

/* The request, clamped: what reaches the model is only these fields, at
 * these lengths. Returns null when there is nothing to judge. */
export function offTopicInput(body) {
  const doc = offTopicExcerpt(body?.text);
  if (!doc || !Array.isArray(body?.sentences)) return null;
  const sentences = [];
  let chars = 0;
  for (const s of body.sentences) {
    if (sentences.length >= OFF_TOPIC_MAX_SENTENCES) break;
    const id = text(s?.id, 24);
    const said = text(s?.text, SENTENCE_CHARS);
    if (!id || !said || sentences.some((x) => x.id === id)) continue;
    if (chars + said.length > SENTENCES_CHARS) break;
    chars += said.length;
    sentences.push({ id, text: said });
  }
  return sentences.length ? { doc, kind: text(body?.kind, 40), sentences } : null;
}

export function offTopicMessage({ doc, kind, sentences }) {
  return [
    kind ? `KIND OF WRITING: ${kind}` : "",
    `DOCUMENT:\n<<<\n${doc}\n>>>`,
    `SENTENCES:\n${sentences.map((s) => `[${s.id}] ${s.text}`).join("\n")}`,
    "Which of these sentences don't belong in this document at all?",
  ].filter(Boolean).join("\n\n");
}

/* The stray lines, in the order asked: only ids that were sent, once each,
 * at most OFF_TOPIC_MAX_LINES (more is a document about several things, and
 * then none is shaded). A line with no reason keeps a plain one. */
export function validateOffTopic(parsed, sentences) {
  const asked = new Map(sentences.map((s, i) => [s.id, i]));
  const byId = new Map();
  for (const item of Array.isArray(parsed?.items) ? parsed.items : []) {
    const id = typeof item?.id === "string" ? item.id : "";
    if (!asked.has(id) || byId.has(id)) continue;
    byId.set(id, text(item?.reason, 200) || FALLBACK_REASON);
  }
  if (byId.size > OFF_TOPIC_MAX_LINES) return [];
  return [...byId].sort((a, b) => asked.get(a[0]) - asked.get(b[0])).map(([id, reason]) => ({ id, reason }));
}

/* The mock's answer (TRACELY_MOCK=1): a sentence none of whose longer words
 * appears anywhere else in the document, so the keyless product and its
 * tests have a stray line to show. Never a model's judgment. */
export function mockOffTopic({ doc, sentences }) {
  const words = (s) => (String(s).toLowerCase().match(/[a-z]{5,}/g) ?? []);
  const items = [];
  for (const s of sentences) {
    const own = new Set(words(s.text));
    if (own.size < 2) continue;
    const rest = doc.toLowerCase().split(s.text.toLowerCase()).join(" ");
    if ([...own].every((w) => !rest.includes(w))) items.push({ id: s.id, reason: "This isn't about what the rest of your document covers." });
  }
  return { items };
}

const CACHE_MAX = 2_000;
const cache = new Map(); // sha256 of the clamped request -> lines, oldest first
export const offTopicKey = (input) => createHash("sha256").update(JSON.stringify(input)).digest("hex");
export function cachedOffTopic(key) {
  if (!cache.has(key)) return null;
  const lines = cache.get(key);
  cache.delete(key);
  cache.set(key, lines); // most recently used last
  return lines;
}
export function rememberOffTopic(key, lines) {
  cache.set(key, lines);
  while (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value);
}
export function clearOffTopicCache() {
  cache.clear();
}

export async function runOffTopic({ input, model, effort, mock = false }) {
  const chosenModel = ALLOWED_MODELS.has(model) ? model : DEFAULT_MODEL;
  if (mock) return { lines: validateOffTopic(mockOffTopic(input), input.sentences), model: `${chosenModel} (mock)`, usage: { input: 0, output: 0, cached: 0 } };
  const raw = await structuredCall({
    model: chosenModel, system: OFF_TOPIC_SYSTEM, user: offTopicMessage(input),
    schema: OFF_TOPIC_SCHEMA.schema, maxTokens: OFF_TOPIC_MAX_TOKENS, what: "off-topic check", name: OFF_TOPIC_SCHEMA.name, effort,
  });
  return { lines: validateOffTopic(raw.parsed, input.sentences), model: raw.model, usage: raw.usage };
}
