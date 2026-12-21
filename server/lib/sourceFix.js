/* POST /api/source-fix: the smallest edit that makes a sentence say what a
 * source's quote says (lib/prompts/sourceFix.js). Owner, 2026-12-21: fixes
 * should "change as little as I can compared to the past writing while
 * actually fixing it".
 *
 * The extension sends the sentence, its paragraph (for the writer's voice),
 * and one source's quote with its title and publisher: the source a search
 * found for Fix claim or Better claim. Nothing else of the document. The
 * answer is { revision }, or "" when no small edit is possible; the
 * extension then offers the source's quote, as before. An answer that is
 * not one sentence, keeps too few of the writer's words, or states a figure
 * neither the sentence nor the quote holds is "" (validateSourceFix), so a
 * bad answer can only fall back. Answers are kept in memory by what was
 * asked, so asking again costs nothing. */

import { createHash } from "node:crypto";
import { ALLOWED_MODELS, DEFAULT_MODEL, structuredCall } from "./llm.js";
import { SOURCE_FIX_SYSTEM, SOURCE_FIX_SCHEMA } from "./prompts/sourceFix.js";

// The output ceiling, reasoning included; server.js WORST_CALL["/api/source-fix"] keeps the same number.
export const SOURCE_FIX_MAX_TOKENS = 800;

const text = (v, max) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");

/* The request, clamped: what reaches the model is only these fields, at
 * these lengths. Returns null when there is nothing to fix. */
export function sourceFixInput(body) {
  const sentence = text(body?.sentence, 1_000);
  const quote = text(body?.quote, 800);
  if (!sentence || !quote) return null;
  return {
    sentence,
    quote,
    paragraph: text(body?.paragraph, 1_500),
    title: text(body?.title, 300),
    publisher: text(body?.publisher, 150),
  };
}

export function sourceFixMessage({ sentence, quote, paragraph, title, publisher }) {
  return [
    `SENTENCE: ${sentence}`,
    paragraph ? `PARAGRAPH (for the student's voice; fix only the SENTENCE): ${paragraph}` : "",
    `SOURCE: ${[title, publisher].filter(Boolean).join(" · ") || "(untitled)"}`,
    `QUOTE: ${quote}`,
    "",
    "Fix the SENTENCE with the fewest changes, or answer \"\".",
  ].filter((l) => l !== "").join("\n");
}

const WORD = /[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)*/gu;
const words = (s) => (String(s).toLowerCase().match(WORD) || []);
// Figures, as written: "1,200", "8.5", "1969". A figure in the fix must be in the sentence or the quote.
const figures = (s) => (String(s).match(/\d[\d,.]*\d|\d/g) || []).map((n) => n.replace(/[,.]$/, "").replace(/,/g, ""));
// How many of a's words b keeps, in order (longest common subsequence).
export function wordsKept(a, b) {
  const A = words(a), B = words(b);
  let prev = new Array(B.length + 1).fill(0);
  for (let i = A.length - 1; i >= 0; i--) {
    const cur = new Array(B.length + 1).fill(0);
    for (let j = B.length - 1; j >= 0; j--) cur[j] = A[i] === B[j] ? prev[j + 1] + 1 : Math.max(prev[j], cur[j + 1]);
    prev = cur;
  }
  return { kept: prev[0], before: A.length, after: B.length };
}
/* Small enough to call a fix of the writer's sentence, not a new one: it keeps
 * at least half the sentence's words (two thirds of a sentence under ten
 * words), adds at most 40% more words than it keeps out, and is not the same
 * sentence. The extension holds its own copy (smallFix) to the same numbers. */
export function smallEnough(before, after) {
  const { kept, before: n, after: m } = wordsKept(before, after);
  if (!n || !m || (kept === n && kept === m)) return false;
  const keep = n < 10 ? 2 / 3 : 1 / 2;
  return kept >= Math.ceil(n * keep) && m - kept <= Math.max(4, Math.ceil(n * 0.4));
}

/* The model's answer as the extension may use it: one sentence, trimmed,
 * small (smallEnough), and no figure the sentence and the quote don't hold. */
export function validateSourceFix(parsed, { sentence, quote }) {
  if (typeof parsed?.revision === "string" && /[\r\n]/.test(parsed.revision.trim())) return ""; // one line, one sentence
  let rev = text(parsed?.revision, 1_200);
  if (!rev || rev.length > sentence.length * 2 + 40) return "";
  // One sentence: no full stop, question or exclamation mark followed by a capital before its end.
  if (/[.!?]["”’)]*\s+[A-Z“"]/.test(rev.replace(/\b(?:[A-Z]\.){1,3}\s|(?:Dr|Mr|Mrs|Ms|St|vs|etc|e\.g|i\.e|U\.S|No|Fig|al)\.\s/g, "  "))) return "";
  if (/^\s*(?:according to)\b/i.test(rev) && !/^\s*according to\b/i.test(sentence)) return "";
  const known = new Set([...figures(sentence), ...figures(quote)]);
  if (figures(rev).some((n) => !known.has(n))) return "";
  if (!smallEnough(sentence, rev)) return "";
  // It ends as the writer's did (a full stop added only where the sentence had one).
  if (/[.!?]$/.test(sentence) && !/[.!?]["”’)]*$/.test(rev)) rev += sentence.slice(-1);
  return rev;
}

/* The mock's answer (TRACELY_MOCK=1): the sentence's first figure swapped for
 * the quote's first, when both have one and they differ; else nothing. */
export function mockSourceFix({ sentence, quote }) {
  const a = String(sentence).match(/\d[\d,.]*\d|\d/), b = String(quote).match(/\d[\d,.]*\d|\d/);
  if (!a || !b || a[0].replace(/[,.]$/, "") === b[0].replace(/[,.]$/, "")) return { revision: "" };
  const fig = b[0].replace(/[,.]$/, "");
  return { revision: sentence.slice(0, a.index) + fig + sentence.slice(a.index + a[0].replace(/[,.]$/, "").length) };
}

const CACHE_MAX = 2_000;
const cache = new Map(); // sha256 of the clamped request -> revision, oldest first
export const sourceFixKey = (input) => createHash("sha256").update(JSON.stringify(input)).digest("hex");
export function cachedSourceFix(key) {
  if (!cache.has(key)) return null;
  const rev = cache.get(key);
  cache.delete(key);
  cache.set(key, rev); // most recently used last
  return rev;
}
export function rememberSourceFix(key, rev) {
  cache.set(key, rev);
  while (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value);
}
export function clearSourceFixCache() {
  cache.clear();
}

export async function runSourceFix({ input, model, effort, mock = false }) {
  const chosenModel = ALLOWED_MODELS.has(model) ? model : DEFAULT_MODEL;
  if (mock) return { revision: validateSourceFix(mockSourceFix(input), input), model: `${chosenModel} (mock)`, usage: { input: 0, output: 0, cached: 0 } };
  const raw = await structuredCall({
    model: chosenModel, system: SOURCE_FIX_SYSTEM, user: sourceFixMessage(input),
    schema: SOURCE_FIX_SCHEMA.schema, maxTokens: SOURCE_FIX_MAX_TOKENS, what: "source fix", name: SOURCE_FIX_SCHEMA.name, effort,
  });
  return { revision: validateSourceFix(raw.parsed, input), model: raw.model, usage: raw.usage };
}
