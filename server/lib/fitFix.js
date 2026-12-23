/* POST /api/fit-fix: a fix that still makes sense in the whole text
 * (lib/prompts/fitFix.js). Owner, 2026-12-22, after Fix it turned "schools
 * can easily distinguish" into "schools cannot easily distinguish" right
 * after a sentence saying the software is 100% accurate: "make it work within
 * the whole context of the text, albeit without making it much more
 * expensive".
 *
 * Two steps on one route, one small call each (about 0.1 cent):
 * - "write": the passage (one to three consecutive sentences: the flagged
 *   one, and any tied to it by "Therefore" and the like), what is wrong with
 *   it, the text around it and up to three sources a search found. Answers
 *   { sentences, source, cites, direction }: one sentence for each sent,
 *   which source backs which of them (1-based, 0 for none), and whether the
 *   point stands, is weaker, or is now the opposite.
 * - "plan": what to search for when nothing online says the sentence:
 *   { asks }, at most two claims that would do its job in that spot.
 *
 * An answer that doesn't hold up is no answer ({ sentences: [] }): the model
 * says it doesn't fit, a sentence went missing or doubled, a figure came from
 * nowhere, something "remains uncertain" right before a sentence that
 * concludes from it, or a sentence that only says a thing is "an important
 * question" (judgeFitFix). Such an answer, or one that argues against the
 * title, is asked for once more with the reason (runFitFix), so a fix costs a
 * second call only when the first wasn't good enough. Answers are kept in
 * memory by what was asked, so asking again costs nothing. */

import { createHash } from "node:crypto";
import { ALLOWED_MODELS, DEFAULT_MODEL, structuredCall } from "./llm.js";
import { FIT_FIX_SYSTEM, FIT_FIX_SCHEMA, FIT_PLAN_SYSTEM, FIT_PLAN_SCHEMA } from "./prompts/fitFix.js";

// The output ceiling, reasoning included; server.js WORST_CALL["/api/fit-fix"] keeps the same number.
export const FIT_FIX_MAX_TOKENS = 1_200;
export const FIT_FIX_MAX_PASSAGE = 3;
export const FIT_FIX_MAX_SOURCES = 3;
export const FIT_FIX_MAX_ASKS = 2;
const OPENING = 800, BEFORE = 5_000, AFTER = 3_000;

const line = (v, max) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
// Paragraphs kept: where one ends is part of how the text reads.
const block = (v) => (typeof v === "string" ? v.replace(/\r\n?/g, "\n").replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim() : "");

/* The request, clamped: what reaches the model is only these fields, at
 * these lengths. Null when there is nothing to fix. */
export function fitFixInput(body) {
  const step = body?.step === "plan" ? "plan" : "write";
  const passage = (Array.isArray(body?.passage) ? body.passage : []).slice(0, FIT_FIX_MAX_PASSAGE).map((p) => ({
    text: line(p?.text, 800),
    state: p?.state === "wrong" || p?.state === "missing" ? p.state : "ok",
    why: line(p?.why, 400),
    fix: line(p?.fix, 800),
  }));
  if (!passage.length || passage.some((p) => !p.text) || passage.every((p) => p.state === "ok")) return null;
  const sources = step === "plan" ? [] : (Array.isArray(body?.sources) ? body.sources : [])
    .map((s) => ({ title: line(s?.title, 300), publisher: line(s?.publisher, 150), quote: line(s?.quote, 800) }))
    .slice(0, FIT_FIX_MAX_SOURCES).filter((s) => s.quote);
  return {
    step,
    opening: block(body?.opening).slice(0, OPENING),
    before: block(body?.before).slice(-BEFORE),
    passage,
    after: block(body?.after).slice(0, AFTER),
    sources,
    own: step === "write" && body?.own === true,
  };
}

/* The lines the text opens with before its first paragraph: the title, and in
 * an MLA paper the name, class and date above it. "" when it has none. The
 * text's first words are `opening` in a long one and `before` in a short one. */
export function titleOf({ opening, before }) {
  const lines = String(opening || before || "").split("\n").map((l) => l.trim());
  const out = [];
  for (let i = 0; i < lines.length && out.length < 8; i++) {
    if (!lines[i]) continue;
    // The last line may run on into the passage: a title there has no full stop.
    if (lines[i].length > 120 || (i === lines.length - 1 ? /[.!?,;]["”’)]*$/ : /[.,;]["”’)]*$/).test(lines[i])) break;
    out.push(lines[i]);
  }
  return out.join(" / ");
}
const firstSentence = (t) => (String(t ?? "").trim().match(/^[\s\S]*?[.!?]["”’)]*(?=\s|$)/) ?? [String(t ?? "").trim()])[0].slice(0, 400);

const STATE = { ok: "OK", wrong: "WRONG", missing: "NOT FOUND (no source online says this)" };
export function fitFixMessage({ step, opening, before, passage, after, sources, own }) {
  const title = titleOf({ opening, before }), next = firstSentence(after);
  return [
    title ? `TITLE (with any name, class and date lines above it): ${title}` : "",
    opening ? `HOW THE TEXT OPENS:\n<<<\n${opening}\n>>>` : "",
    `TEXT BEFORE THE PASSAGE:\n<<<\n${before || "(nothing: the passage comes first)"}\n>>>`,
    `PASSAGE:\n${passage.map((p, i) => [
      `[${i + 1}] ${STATE[p.state]}: ${p.text}`,
      p.why ? `    WHAT IS WRONG: ${p.why}` : "",
      p.fix ? `    SUGGESTED FIX (written without reading the rest of the text): ${p.fix}` : "",
    ].filter(Boolean).join("\n")).join("\n")}`,
    `TEXT AFTER THE PASSAGE:\n<<<\n${after || "(nothing: the passage comes last)"}\n>>>`,
    step === "write" ? `SOURCES:\n${sources.length ? sources.map((s, i) => `[${i + 1}] ${[s.title, s.publisher].filter(Boolean).join(" · ") || "(untitled)"}\n    QUOTE: ${s.quote}`).join("\n") : "(none)"}` : "",
    step === "write" ? `OWN POINT: ${own ? "allowed" : "not allowed"}` : "",
    step === "write" && CONCLUDES.test(next) ? `THE NEXT SENTENCE concludes from your last one, so that one must give it something to conclude from: ${next}` : "",
    step === "write" ? `Fix the PASSAGE: ${passage.length} ${passage.length === 1 ? "sentence" : "sentences"}, in order.${title ? ` The title is: ${title}. Nothing in your fix may argue against it.` : ""}` : "Write the two asks.",
  ].filter(Boolean).join("\n\n");
}

const WORD = /[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)*/gu;
const said = (s) => (String(s ?? "").toLowerCase().match(WORD) || []).join(" ");
const figures = (s) => (String(s ?? "").match(/\d[\d,.]*\d|\d/g) || []).map((n) => n.replace(/[,.]$/, "").replace(/,/g, ""));
const oneSentence = (s) => !/[.!?]["”’)]*\s+[A-Z“"]/.test(s.replace(/\b(?:[A-Z]\.){1,3}\s|(?:Dr|Mr|Mrs|Ms|St|vs|etc|e\.g|i\.e|U\.S|No|Fig|al)\.\s/g, "  "));
/* A sentence that concludes from the one before it. The extension holds its
 * own copy (CONCLUDES), which decides what is fixed together. */
export const CONCLUDES = /^["“'‘(]?(?:therefore|thus|hence|consequently|accordingly|as a (?:result|consequence)|for (?:this|that|these|those) reasons?|because of (?:this|that|these|those)|due to this|(?:so|in turn)(?=,)|(?:that|this) is why|that['’]s why|which means|(?:this|that|these|those|such)\s+(?:(?:[a-z-]+\s+){0,3}?)(?:means?|shows?|suggests?|proves?|demonstrates?|indicates?|implies|imply|explains?|confirms?|highlights?|illustrates?))\b/i;
// Says it isn't known: nothing can be concluded from it.
export const UNSETTLED = /\b(?:remains?|is|are|was|were|stays?)\s+(?:(?:still|largely|not yet|as yet|currently|mostly)\s+)?(?:uncertain|unclear|unknown|undetermined|inconclusive|unresolved|debated|disputed|contested|mixed|up for debate)\b|\b(?:has|have) (?:only )?(?:examined|explored|investigated|studied|looked (?:at|into)) whether\b|\bmore research is needed\b/i;
// Says only that a thing matters or is a question: no point is made, and nothing can follow from it.
export const HOLLOW = /\b(?:remains?|is|are|stays?)\s+(?:still\s+)?an?\s+(?:[\w-]+\s+){0,2}(?:question|topic|issue|matter|concern|consideration)\b(?!\s+(?:of|for|because|when|if))|\b(?:remains?|are)\s+(?:[\w-]+\s+){0,2}questions\b|\braises?\s+(?:[\w-]+\s+){0,2}questions?\b|\b(?:is|are|remains?)\s+(?:also\s+)?worth\s+(?:[\w-]+ly\s+)?(?:considering|exploring|examining|asking|studying|thinking|investigating|discussing|noting|a closer look)\b|\bit(?:['’]s| is)\s+(?:[\w-]+\s+)?(?:important|worthwhile|essential|necessary|useful)\s+to\s+(?:consider|ask|examine|explore|study|understand|investigate|think|look|note)\b|\b(?:should|must|needs? to|deserves? to)\s+be\s+(?:[\w-]+ly\s+)?(?:considered|examined|studied|explored|investigated|discussed)\b/i;
const UNNAMED_WORK = /\b(?:an?|one|some|several|many|recent|new|\d{4})\s+(?:[\w-]+\s+){0,2}?(?:stud(?:y|ies)|reports?|surveys?|research(?:ers)?|polls?|experts?)\b|\b(?:stud(?:y|ies)|research(?:ers)?|surveys?|reports?)\s+(?:has|have|show|shows|showed|suggests?|found|finds?|indicates?)\b/i;

/* The model's answer as the extension may use it, or no answer:
 * { sentences: [], source: 0, cites: 0, direction: "same" }. */
export const NO_FIT = Object.freeze({ sentences: [], source: 0, cites: 0, direction: "same" });
export const validateFitFix = (parsed, input) => judgeFitFix(parsed, input).answer;
/* The same, and what was wrong with it: `{ answer, why }`. `why` is what the
 * model is told when it is asked once more; "" when the answer stands, or when
 * it gave no sentences, which is its word that no fix works. An answer that
 * only argues against the title is kept, as the opposite of the writer's
 * point, so the card says to check it. */
export function judgeFitFix(parsed, input) {
  const { passage, sources, after, own } = input;
  const no = (why) => ({ answer: NO_FIT, why });
  if (!Array.isArray(parsed?.sentences) || !parsed.sentences.length) return no("");
  if (parsed.sentences.length !== passage.length || parsed.sentences.some((s) => typeof s !== "string" || /[\r\n]/.test(s.trim()))) return no(`It must be ${passage.length} ${passage.length === 1 ? "sentence" : "sentences"}, one for each in the PASSAGE.`);
  const out = parsed.sentences.map((s) => line(s, 1_600));
  const source = Number.isInteger(parsed.source) && parsed.source >= 1 && parsed.source <= sources.length ? parsed.source : 0;
  let cites = source && Number.isInteger(parsed.cites) && parsed.cites >= 1 && parsed.cites <= passage.length ? parsed.cites : 0;
  if (source && !cites) cites = passage.findIndex((p) => p.state !== "ok") + 1;
  const quote = source ? sources[source - 1].quote : "";
  const around = [input.opening, input.before, after].join(" ");
  for (let i = 0; i < out.length; i++) {
    const p = passage[i];
    if (!out[i] || !oneSentence(out[i]) || out[i].length > p.text.length * 2.5 + 80) return no("Each sentence of the PASSAGE becomes exactly one sentence, about as long.");
    if (/^\s*according to\b/i.test(out[i]) && !/^\s*according to\b/i.test(p.text)) return no("It names a source. Tracely adds the citation itself.");
    // It ends as the writer's did.
    if (/[.!?]["”’)]*$/.test(p.text) && !/[.!?]["”’)]*$/.test(out[i])) out[i] += (p.text.match(/[.!?](?=["”’)]*$)/) ?? ["."])[0];
    const changed = said(out[i]) !== said(p.text);
    if (!changed) { if (p.state !== "ok") return no(`Sentence ${i + 1} was flagged and you left it as it was.`); out[i] = p.text; continue; } // a flagged sentence left as it was is not fixed
    const cited = cites === i + 1;
    /* Where its figures may come from: the source's quote alone when it is
     * cited; else what is known to be right. A figure nothing online backs
     * may not stay in a sentence that cites nothing. */
    const known = new Set(cited ? figures(quote) : [...figures(p.why), ...figures(p.fix), ...figures(around), ...figures(quote),
      ...(p.state === "missing" ? [] : passage.flatMap((x) => (x.state === "missing" ? [] : figures(x.text))))]);
    if (figures(out[i]).some((n) => !known.has(n))) return no("It has a number that nothing you were given backs.");
    if (p.state === "missing" && !cited && UNNAMED_WORK.test(out[i])) return no("It claims a study or a report with no source behind it.");
    if (p.state === "missing" && !cited && !own && !p.fix) return no("");
    if (HOLLOW.test(out[i]) && !HOLLOW.test(p.text)) return no(`"${out[i]}" makes no point: it only says that something matters or is a question. Say what the student thinks, with the reason.`);
  }
  // Nothing unsettled just before a sentence that concludes from it, inside the passage or right after it.
  const run = [...out, after];
  for (let i = 0; i < out.length; i++) if (UNSETTLED.test(out[i]) && CONCLUDES.test(run[i + 1] ?? "")) return no("It says something isn't known right before a sentence that draws a conclusion from it.");
  if (parsed.leads_on === false && after) return no("The sentence after the PASSAGE no longer follows from your last sentence.");
  if (parsed.fits !== true) return no("You said yourself that it doesn't fit the text.");
  const against = parsed.title === "against";
  return {
    answer: { sentences: out, source, cites, direction: against ? "opposite" : ["same", "weaker", "opposite"].includes(parsed.direction) ? parsed.direction : "weaker" },
    why: against ? "It argues against the title. Keep the student's point in the main clause, as weak as it has to be to be true, and the limit in a smaller one." : "",
  };
}

/* The asks as they may be searched: at most two, one sentence each, never the
 * sentence that was already not found, no figure the text doesn't have, and
 * nothing that only says it isn't known. */
export function validateFitPlan(parsed, input) {
  const asked = new Set(input.passage.map((p) => said(p.text)));
  const known = new Set(figures([input.opening, input.before, input.after, ...input.passage.map((p) => p.text)].join(" ")));
  const asks = [];
  for (const raw of Array.isArray(parsed?.asks) ? parsed.asks : []) {
    const ask = line(raw, 400);
    if (ask.split(" ").length < 4 || !oneSentence(ask) || asked.has(said(ask)) || UNSETTLED.test(ask) || HOLLOW.test(ask) || figures(ask).some((n) => !known.has(n))) continue;
    asked.add(said(ask));
    asks.push(/[.!?]$/.test(ask) ? ask : `${ask}.`);
    if (asks.length >= FIT_FIX_MAX_ASKS) break;
  }
  return { asks };
}

/* The mock's answers (TRACELY_MOCK=1), never a model's judgment. Write: each
 * flagged sentence becomes its suggested fix, or the first source's quote;
 * a conclusion after it that says "can easily" is taken down to "can more
 * easily", so the keyless product shows a passage fixed together. Plan: the
 * sentence without its figures. */
export function mockFitFix({ passage, sources, own }) {
  let source = 0, cites = 0;
  const sentences = passage.map((p, i) => {
    if (p.state === "ok") return p.text.replace(/\bcan easily\b/i, "can more easily");
    if (p.fix) return p.fix;
    if (sources.length && !source) { source = 1; cites = i + 1; return `${sources[0].quote.replace(/[\s.!?]+$/, "")}.`; }
    return own ? "This point stands on the reasoning around it." : "";
  });
  return { job: "mock", sentences: sentences.every(Boolean) ? sentences : [], source, cites, direction: "weaker", fits: true };
}
export function mockFitPlan({ passage }) {
  const p = passage.find((x) => x.state !== "ok") ?? passage[0];
  const bare = p.text.replace(/[\s.!?]+$/, "").replace(/\s*\d[\d,.]*\s*(?:%|percent)?/g, "").replace(/\s{2,}/g, " ").trim();
  return { job: "mock", asks: [`It is well documented that ${bare.charAt(0).toLowerCase()}${bare.slice(1)}.`] };
}

const CACHE_MAX = 2_000;
const cache = new Map(); // sha256 of the clamped request -> answer, oldest first
export const fitFixKey = (input) => createHash("sha256").update(JSON.stringify(input)).digest("hex");
export function cachedFitFix(key) {
  if (!cache.has(key)) return null;
  const answer = cache.get(key);
  cache.delete(key);
  cache.set(key, answer); // most recently used last
  return answer;
}
export function rememberFitFix(key, answer) {
  cache.set(key, answer);
  while (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value);
}
export function clearFitFixCache() {
  cache.clear();
}

const plus = (a, b) => {
  const out = { ...a };
  for (const [k, v] of Object.entries(b ?? {})) if (typeof v === "number") out[k] = (out[k] ?? 0) + v;
  return out;
};

// `call` is the model seam, for the tests.
export async function runFitFix({ input, model, effort, mock = false, call = structuredCall }) {
  const chosenModel = ALLOWED_MODELS.has(model) ? model : DEFAULT_MODEL;
  const plan = input.step === "plan";
  const validate = plan ? validateFitPlan : validateFitFix;
  if (mock) return { answer: validate((plan ? mockFitPlan : mockFitFix)(input), input), model: `${chosenModel} (mock)`, usage: { input: 0, output: 0, cached: 0 } };
  const { name, schema } = plan ? FIT_PLAN_SCHEMA : FIT_FIX_SCHEMA;
  const ask = (user) => call({
    model: chosenModel, system: plan ? FIT_PLAN_SYSTEM : FIT_FIX_SYSTEM, user,
    schema, maxTokens: FIT_FIX_MAX_TOKENS, what: plan ? "fix plan" : "fix in context", name, effort,
  });
  const user = fitFixMessage(input);
  const raw = await ask(user);
  if (plan) return { answer: validate(raw.parsed, input), model: raw.model, usage: raw.usage };
  const first = judgeFitFix(raw.parsed, input);
  if (!first.why) return { answer: first.answer, model: raw.model, usage: raw.usage };
  // Once more, told what was wrong. A second failure costs what it cost and leaves the first answer.
  try {
    const again = await ask(`${user}\n\nYOUR LAST ANSWER: ${raw.parsed.sentences.map((s) => line(s, 800)).join(" ")}\nWHY IT WON'T DO: ${first.why}\nWrite a better one.`);
    const second = judgeFitFix(again.parsed, input);
    // Neither is right: a usable one over none, and the second over the first.
    return { answer: second.answer.sentences.length ? second.answer : first.answer, model: again.model, usage: plus(raw.usage, again.usage) };
  } catch (err) {
    return { answer: first.answer, model: raw.model, usage: plus(raw.usage, err?.llm?.usage) };
  }
}
