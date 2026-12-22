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
 * nowhere, or something "remains uncertain" right before a sentence that
 * concludes from it (validateFitFix). Answers are kept in memory by what was
 * asked, so asking again costs nothing. */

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

const STATE = { ok: "OK", wrong: "WRONG", missing: "NOT FOUND (no source online says this)" };
export function fitFixMessage({ step, opening, before, passage, after, sources, own }) {
  return [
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
    step === "write" ? `Fix the PASSAGE: ${passage.length} ${passage.length === 1 ? "sentence" : "sentences"}, in order.` : "Write the two asks.",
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
const UNNAMED_WORK = /\b(?:an?|one|some|several|many|recent|new|\d{4})\s+(?:[\w-]+\s+){0,2}?(?:stud(?:y|ies)|reports?|surveys?|research(?:ers)?|polls?|experts?)\b|\b(?:stud(?:y|ies)|research(?:ers)?|surveys?|reports?)\s+(?:has|have|show|shows|showed|suggests?|found|finds?|indicates?)\b/i;

/* The model's answer as the extension may use it, or no answer:
 * { sentences: [], source: 0, cites: 0, direction: "same" }. */
export const NO_FIT = Object.freeze({ sentences: [], source: 0, cites: 0, direction: "same" });
export function validateFitFix(parsed, input) {
  const { passage, sources, after, own } = input;
  if (parsed?.fits !== true || !Array.isArray(parsed.sentences) || parsed.sentences.length !== passage.length) return NO_FIT;
  if (parsed.sentences.some((s) => typeof s !== "string" || /[\r\n]/.test(s.trim()))) return NO_FIT;
  const out = parsed.sentences.map((s) => line(s, 1_600));
  const source = Number.isInteger(parsed.source) && parsed.source >= 1 && parsed.source <= sources.length ? parsed.source : 0;
  let cites = source && Number.isInteger(parsed.cites) && parsed.cites >= 1 && parsed.cites <= passage.length ? parsed.cites : 0;
  if (source && !cites) cites = passage.findIndex((p) => p.state !== "ok") + 1;
  const quote = source ? sources[source - 1].quote : "";
  const around = [input.opening, input.before, after].join(" ");
  for (let i = 0; i < out.length; i++) {
    const p = passage[i];
    if (!out[i] || !oneSentence(out[i]) || out[i].length > p.text.length * 2.5 + 80) return NO_FIT;
    if (/^\s*according to\b/i.test(out[i]) && !/^\s*according to\b/i.test(p.text)) return NO_FIT;
    // It ends as the writer's did.
    if (/[.!?]["”’)]*$/.test(p.text) && !/[.!?]["”’)]*$/.test(out[i])) out[i] += (p.text.match(/[.!?](?=["”’)]*$)/) ?? ["."])[0];
    const changed = said(out[i]) !== said(p.text);
    if (!changed) { if (p.state !== "ok") return NO_FIT; out[i] = p.text; continue; } // a flagged sentence left as it was is not fixed
    const cited = cites === i + 1;
    /* Where its figures may come from: the source's quote alone when it is
     * cited; else what is known to be right. A figure nothing online backs
     * may not stay in a sentence that cites nothing. */
    const known = new Set(cited ? figures(quote) : [...figures(p.why), ...figures(p.fix), ...figures(around), ...figures(quote),
      ...(p.state === "missing" ? [] : passage.flatMap((x) => (x.state === "missing" ? [] : figures(x.text))))]);
    if (figures(out[i]).some((n) => !known.has(n))) return NO_FIT;
    if (p.state === "missing" && !cited && (UNNAMED_WORK.test(out[i]) || (!own && !p.fix))) return NO_FIT;
  }
  // Nothing unsettled just before a sentence that concludes from it, inside the passage or right after it.
  const run = [...out, after];
  for (let i = 0; i < out.length; i++) if (UNSETTLED.test(out[i]) && CONCLUDES.test(run[i + 1] ?? "")) return NO_FIT;
  return { sentences: out, source, cites, direction: ["same", "weaker", "opposite"].includes(parsed.direction) ? parsed.direction : "weaker" };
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
    if (ask.split(" ").length < 4 || !oneSentence(ask) || asked.has(said(ask)) || UNSETTLED.test(ask) || figures(ask).some((n) => !known.has(n))) continue;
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
    return own ? `This point is worth thinking about on its own.` : "";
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

export async function runFitFix({ input, model, effort, mock = false }) {
  const chosenModel = ALLOWED_MODELS.has(model) ? model : DEFAULT_MODEL;
  const plan = input.step === "plan";
  const validate = plan ? validateFitPlan : validateFitFix;
  if (mock) return { answer: validate((plan ? mockFitPlan : mockFitFix)(input), input), model: `${chosenModel} (mock)`, usage: { input: 0, output: 0, cached: 0 } };
  const { name, schema } = plan ? FIT_PLAN_SCHEMA : FIT_FIX_SCHEMA;
  const raw = await structuredCall({
    model: chosenModel, system: plan ? FIT_PLAN_SYSTEM : FIT_FIX_SYSTEM, user: fitFixMessage(input),
    schema, maxTokens: FIT_FIX_MAX_TOKENS, what: plan ? "fix plan" : "fix in context", name, effort,
  });
  return { answer: validate(raw.parsed, input), model: raw.model, usage: raw.usage };
}
