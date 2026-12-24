/* A second look at a lone sentence the check called accurate.
 *
 * 2026-12-23, live: "Sydney is the capital of Australia." came back
 * "accurate" in 9 of 13 checks, and "Thomas Jefferson was the second president
 * of the United States." in 2 of 2, sent alone under the title "Notes" or at
 * the end of a short post. On 42 such facts sent both ways, 8 of 84 checks
 * missed; under a title that names the subject ("Australia"), 0 of 84. No rule
 * of ours turns a "false" into "accurate": it is the model, and it is not
 * chance, since the same request asked again was wrong again 8 times of 9.
 * (eval/plainfacts, eval/models/FINDINGS.md.)
 *
 * So such a sentence is asked about once more, by itself, under a heading made
 * of its own names: every missed one was then called false, twice over (12 of
 * 12), and 42 of 42 true look-alikes stayed accurate. Only a "false" that
 * states the correct fact changes the answer (factcheck.js checkBatch). The
 * instructions are the check's own, unchanged. Pure functions here, so they
 * are tested without a model.
 *
 * Not covered: a sentence called "no_claim" (1 of the 8; asking again could
 * flag a story's own facts, which is not measured).
 *
 * Sentences checked with others (2026-12-24). On the labelled essays, in
 * groups of four, 84 of 90 wrong facts were called false. The six misses were
 * four sentences ("Sunlight takes about eight seconds …"; Animal Farm's line
 * given to 1984), passed as accurate or as only needing a citation. Asked
 * again in four ways, twice each: by itself with its own paragraph caught 8 of
 * 8, by itself with the whole essay 7 of 8, under its own names alone 5 of 8,
 * and the four together 8 of 12. So each such sentence that states something
 * checkable (`specific`) is asked about again by itself, with its paragraph
 * under a heading of its own names. None of 80 true or uncited ones asked the
 * same way turned false. eval/models/FINDINGS.md, 2026-12-24, has the blind
 * score too, which it did not move. */

/* Words that point outside the sentence: it cannot be judged on its own, and
 * the second look has no document to resolve them with. */
const POINTS_ELSEWHERE = /\b(?:he|she|they|him|her|hers|his|them|their|theirs|it|its|this|these|those|such|former|latter|here|there|then|i|me|my|we|us|our|you|your)\b/iu;
// A citation, a quotation or a link is judged with its document, never alone.
const CITED = /\([^()]*(?:\d{4}|n\.\s?d\.)[^()]*\)|\[\d+\]|["“”]|https?:\/\/|\b(?:according to|et al)\b/i;
const MAX_WORDS = 20;
/** How long the second call may hold back an answer that is already in. The
 *  slowest of 273 lone checks took 2.9 s; about 1 in 75 hung instead. */
export const SECOND_LOOK_TIMEOUT_MS = 5_000;

/** Whether a sentence can be judged with nothing around it. */
export function standsAlone(sentence) {
  const s = String(sentence ?? "").trim();
  const words = s.match(/[\p{L}\p{N}][\p{L}\p{N}'’.-]*/gu) ?? [];
  if (words.length < 3 || words.length > MAX_WORDS || s.endsWith("?")) return false;
  // "US" and "IT" are names, not "us" and "it".
  const plain = s.replace(/\b\p{Lu}{2,}\b/gu, " ");
  return !POINTS_ELSEWHERE.test(plain) && !CITED.test(s);
}

/** A heading made of the sentence's own names, else its first longer word. No model. */
export function headingOf(sentence) {
  const s = String(sentence ?? "").trim();
  const names = [...s.replace(/^(?:The|A|An|In|On|At|By)\s+/, "").matchAll(/\p{Lu}[\p{L}\p{N}'’.-]*(?:\s+(?:(?:of|the|and|for)\s+)*\p{Lu}[\p{L}\p{N}'’.-]*)*/gu)]
    .map((m) => m[0].replace(/[.,;:]+$/, ""));
  if (names.length) return [...new Set(names)].slice(0, 3).join(", ");
  const first = s.match(/\p{L}{5,}/u)?.[0] ?? "Facts";
  return first[0].toUpperCase() + first.slice(1);
}

/** The document the second look sends: the heading and the sentence, nothing else. */
export function secondLookText(sentence) {
  return `${headingOf(sentence)}\n${String(sentence ?? "").trim()}`;
}

/** The most sentences of one check that are asked about again. Each is one small call. */
export const SECOND_LOOKS_MAX = 24;
/** The output ceiling of each, which is what makes its worst case small (server.js WORST_CALL). */
export const SECOND_LOOK_MAX_TOKENS = 2_000;
/** The most of a paragraph one is shown, in characters. */
export const SECOND_LOOK_PARAGRAPH = 1_500;

const COUNTS = /\p{N}|\b(?:two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|twenty|thirty|forty|fifty|hundred|thousand|million|billion|half|first|second|third|last|only)\b/iu;
/** Whether a sentence names, counts, dates or quotes something: what a wrong fact is made of. */
export function specific(sentence) {
  const s = String(sentence ?? "").trim();
  if (!s || s.endsWith("?")) return false;
  const afterFirstWord = s.replace(/^[^\p{L}]*\p{L}[\p{L}'’.-]*/u, "");
  return COUNTS.test(s) || /\p{Lu}\p{L}/u.test(afterFirstWord) || /["“”‘]|(?:^|\s)'/.test(s);
}

/** The paragraph of `text` the sentence stands in, cut around it when long; the sentence itself when it is not found. */
export function paragraphOf(text, sentence, max = SECOND_LOOK_PARAGRAPH) {
  const doc = String(text ?? ""), s = String(sentence ?? "").trim();
  const at = s ? doc.indexOf(s) : -1;
  if (at < 0) return s;
  const from = doc.lastIndexOf("\n", at) + 1;
  const nl = doc.indexOf("\n", at + s.length);
  const to = nl < 0 ? doc.length : nl;
  if (to - from <= max) return doc.slice(from, to).trim();
  const room = Math.max(0, max - s.length);
  const start = Math.max(from, at - Math.ceil(room / 2));
  return doc.slice(start, Math.min(to, Math.max(at + s.length, start + max))).trim();
}

/** The second look's document for a sentence judged with others: its own names as a heading, and its paragraph. */
export function paragraphLookText(sentence, text) {
  return `${headingOf(sentence)}\n${paragraphOf(text, sentence)}`;
}

/** The sentences of a finished call that get one: said to be accurate, or only to need a citation, and specific. */
export function secondLooks(sentences, findings, text) {
  const byId = new Map((findings ?? []).map((f) => [f.id, f]));
  return (sentences ?? [])
    .filter((s) => ["accurate", "needs_citation"].includes(byId.get(s.id)?.verdict))
    // A lone plain fact keeps the look that was measured for it.
    .map((s) => (wantsSecondLook(sentences, findings) ? { ...s, look: secondLookText(s.text) } : specific(s.text) ? { ...s, look: paragraphLookText(s.text, text) } : null))
    .filter(Boolean);
}

/** Whether a check of these sentences, answered with these findings, gets one. */
export function wantsSecondLook(sentences, findings) {
  return sentences?.length === 1 && findings?.length === 1 &&
    findings[0].verdict === "accurate" && standsAlone(sentences[0].text);
}

/** The first answer, unless the second found a fact that is wrong and said what is right. */
export function settleSecondLook(first, second) {
  return second?.verdict === "false" && second.id === first.id && second.basis ? second : first;
}
