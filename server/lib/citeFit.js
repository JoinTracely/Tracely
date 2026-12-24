/* The wrong-source check (lib/prompts/citeFit.js): whether the source a
 * cited sentence names could be where its claim comes from. POST /api/check
 * runs it after the fact check, only when the extension asks (`citeFit:
 * true`, 2.21.60) and only on the cited sentences the check called accurate
 * or doubted only for who is cited: any other false or doubtful sentence
 * already has a card, and the check's own pinned prompt is untouched. One call per check, the fast model at low. A
 * "false" that is only about who is cited needs no call (citationOnlyFixes).
 *
 * Only "wrong" changes anything: that sentence's finding becomes
 * "wrong_source", which only a build that asked for it ever receives.
 * "fits" and "unsure" leave the check's "accurate" as it was.
 *
 * Since 2026-12-23 the paper's own Works Cited entry goes with each citation
 * (owner: a true sentence on Apollo 11's audience cited "(Wolfe)", listed as
 * Tom Wolfe's "The Right Stuff", and "Isnt this supposed to have yellow?").
 * MLA's bare "(Wolfe)" was no citation here, and the model saw a surname. */

import { structuredCall, chooseModel } from "./llm.js";
import { CITE_FIT_SYSTEM, CITE_FIT_SCHEMA } from "./prompts/citeFit.js";

export const CITE_FIT_MAX = 12; // cited sentences judged per check
// The output ceiling, reasoning included; server.js WORST_CALL["/api/check"] holds a whole check's worth for it.
export const CITE_FIT_MAX_TOKENS = 3_000;

// "(OECD, 2023)", "(Miao & Holmes, 2023)", "(Smith et al., 2019, p. 4)", "(CDC, n.d.)": who, before the year.
const AUTHOR_YEAR = /^([\p{Lu}][^()]{0,90}?),?\s+(?:(?:1[5-9]|20)\d\d[a-z]?|n\.\s?d\.)(?:\s*,[^()]*)?$/u;
// MLA's author and page: "(Klein 45)", "(Lee and Park 12-14)".
const AUTHOR_PAGE = /^([\p{Lu}][\p{L}'’-]+(?:\s+(?:and|&)\s+[\p{Lu}][\p{L}'’-]+|\s+et al\.)?)\s+\d{1,4}(?:[-–]\d{1,4})?$/u;

// MLA's name alone: "(Wolfe)", "(Lee and Park)", "(NASA)", "(World Health Organization)". A citation only when the list has its entry: "(Optional)" and "(Apollo)" look the same.
const NAME_ALONE = /^[\p{Lu}][\p{L}&.'’-]*(?:\s+[\p{L}&.'’-]+){0,9}$/u;

// The heading a paper's list of sources sits under, as students write it ("Work Cited" too).
const LIST_HEAD = /^\W{0,3}(?:works?[ -]?(?:cited|consulted|referenced)|cited works?|references?(?: (?:list|cited|page))?|list of (?:references|sources)|(?:annotated |selected )?bibliography|literature cited|sources?(?: (?:cited|used|consulted))?)\W{0,3}$/i;
const ENTRY_MAX = 300; // characters of an entry the model reads: author, title, publisher and year come first
const LIST_MARK = /^(?:[-•●○■▪◦*–]\s*|\[?\d{1,3}[.)\]]\s*)/;

/* The entry a citation's name belongs to in the paper's own list, "" when
 * there is no list or none starts with that name. Initials find the name they
 * stand for: "NASA", and "CDC" for the Centers for Disease Control and
 * Prevention, whose own initials run one longer. */
const standsFor = (letters, initials) => letters[0] === initials[0] && initials.length >= letters.length && initials.length <= letters.length + 1
  && [...letters].every(((i) => (ch) => (i = initials.indexOf(ch, i) + 1) > 0)(0));
export function entryOf(name, text) {
  const first = String(name ?? "").split(/\s+(?:and|&)\s+|\s+et al\b|,/)[0].trim().toLowerCase();
  if (first.length < 2) return "";
  const lines = String(text ?? "").split(/[\r\n\f\v]+/).map((l) => l.replace(/\u00a0/g, " ").trim());
  const head = lines.findLastIndex((l) => LIST_HEAD.test(l));
  if (head < 0) return "";
  const letters = /^[\p{Lu}&.]{2,10}$/u.test(String(name).trim()) ? first.replace(/[^\p{L}]/gu, "") : "";
  for (const line of lines.slice(head + 1)) {
    const entry = line.replace(LIST_MARK, "");
    if (entry.length < 15) continue;
    if (entry.toLowerCase().startsWith(first) && !/^[\p{L}\p{N}]/u.test(entry.slice(first.length))) return entry.slice(0, ENTRY_MAX);
    const initials = letters ? entry.split(/[.(]/)[0].split(/\s+/).filter((w) => /^\p{Lu}/u.test(w)).map((w) => w[0].toLowerCase()).join("") : "";
    if (initials && standsFor(letters, initials)) return entry.slice(0, ENTRY_MAX);
  }
  return "";
}

/* The name a sentence's citation gives, "" when it has none a reader could
 * judge: a numbered [1], a footnote, a quoted title, a "Doc 3". The last one
 * when there are several: a sentence's citation is usually at its end. A name
 * alone needs the paper's text, for the entry that makes it a citation. */
export function citedName(sentence, text = "") {
  return citesOf(sentence, (name) => entryOf(name, text)).at(-1)?.name ?? "";
}
// Every such citation, with where it stands; `listed` says whether a name alone is one.
function citesOf(sentence, listed) {
  const out = [];
  for (const m of String(sentence ?? "").matchAll(/\(([^()\n]{2,120})\)/g)) {
    const inner = m[1].trim();
    if (/^Doc(?:ument)?\.?\s*\d/i.test(inner)) continue;
    const hit = inner.match(AUTHOR_YEAR) ?? inner.match(AUTHOR_PAGE);
    const name = hit ? hit[1].replace(/[,\s]+$/, "").trim() : NAME_ALONE.test(inner) && listed(inner) ? inner : "";
    if (name) out.push({ name, start: m.index, end: m.index + m[0].length });
  }
  return out;
}

/* A "false" that is only about who is cited. Found 2026-12-23 in the measured
 * run: true facts cited to the wrong body came back "false" ("The statistic is
 * accurate, but the cited authority is misattributed") with a rewrite whose
 * one change was a citation the model wrote itself, "(IMF, 2022)" made
 * "(UNESCO Institute for Statistics, 2024)". The extension already showed
 * those as "Wrong source cited" (its citationOnlyFix), and its Fix it typed
 * that citation, a work nobody had looked up. Here it is wrong_source with
 * nothing to paste, so the card searches for a real one. A rewrite that
 * changes a word of the claim, or only the citation's year, is left alone.
 * What it puts there need not read as a citation: "(Orwell 12)" came back as
 * "(2015 student-health survey)". One with a figure in it, "(it was 60
 * percent)", may be correcting the claim, so it stays "false". */
const wordsOnly = (s) => s.toLowerCase().replace(/[^\p{L}\p{N}%]+/gu, " ").trim();
const withoutCites = (s, cites) => wordsOnly([...cites].reverse().reduce((t, c) => `${t.slice(0, c.start)} ${t.slice(c.end)}`, String(s)));
const bracketsOf = (s) => [...String(s ?? "").matchAll(/\([^()\n]{2,120}\)/g)].map((m) => ({ text: m[0], start: m.index, end: m.index + m[0].length }));
export function citationOnlyFixes(sentences, findings, text = "") {
  const said = new Map((sentences ?? []).map((s) => [s.id, String(s.text ?? "")]));
  return (findings ?? []).map((f) => {
    if (f?.verdict !== "false" || !f.revision || !said.has(f.id)) return f;
    const was = citesOf(said.get(f.id), (name) => entryOf(name, text)), now = citesOf(f.revision, () => true);
    const gone = was.find((c) => !now.some((x) => x.name === c.name)), put = now.find((c) => !was.some((x) => x.name === c.name));
    if (!gone) return f;
    const added = put ? now : [...now, ...bracketsOf(f.revision).filter((b) => !said.get(f.id).includes(b.text) && !now.some((c) => c.start === b.start) && !/\d/.test(b.text.replace(/\b(?:19|20)\d\d\b/g, "")))].sort((a, b) => a.start - b.start);
    if (added.length < was.length || withoutCites(said.get(f.id), was) !== withoutCites(f.revision, added)) return f;
    return { id: f.id, verdict: "wrong_source", explanation: `The fact is right, but the source looks wrong: ${put ? `likely ${put.name}, ` : ""}not ${gone.name}.`, revision: "", confidence: "medium", source: put ? put.name.slice(0, 80) : "" };
  });
}

/* A doubt that is only about who is cited, by the check's own words: it says
 * the fact holds, or that it is misattributed, and faults the attribution.
 * 2026-12-23: "The brain uses about 20 percent of the body's energy (Orwell,
 * 1949)." came back questionable ("The figure is broadly accurate, but the
 * specific Orwell attribution cannot be verified"), so it was shown as a claim
 * in doubt and never as a wrong source. Every such line of the measured run is
 * one (eval/citefit/runs/2026-12-23.json: five of the twelve not called
 * accurate, and none of the seven about the claim). It only ever counts
 * beside the wrong-source check's own "wrong". */
const FACT_HOLDS = /\b(?:is|are|was|were|appears?|seems?|looks?)\s+(?:(?:broadly|largely|generally|roughly|essentially|otherwise|itself|still|also)\s+){0,2}(?:accurate|correct|right|true|plausible|sound|well[- ]established|well[- ]supported)\b|\bmis(?:attributed|identified|credited)\b/i;
const ABOUT_SOURCE = /\b(?:(?:mis)?attribut\w+|mis(?:identified|credited)|cited|citation|citing|source|agency|authority|publisher)\b/i;
export const doubtsOnlySource = (explanation) => FACT_HOLDS.test(String(explanation ?? "")) && ABOUT_SOURCE.test(String(explanation ?? ""));
const worthAsking = (f) => f?.verdict === "accurate" || ((f?.verdict === "questionable" || f?.verdict === "false") && doubtsOnlySource(f.explanation));

/* The sentences worth asking about: cited, and called accurate by the check or
 * doubted only for who is cited (worthAsking). With no findings yet (null: the
 * live check, which asks beside the check and not after it), every cited one:
 * applyCiteFit still changes only those. */
export function citeFitCandidates(sentences, findings, text = "") {
  const ask = findings === null ? null : new Set((findings ?? []).filter(worthAsking).map((f) => f.id));
  const out = [];
  for (const s of sentences ?? []) {
    if (ask && !ask.has(s.id)) continue;
    const cited = citedName(s.text, text);
    const entry = cited ? entryOf(cited, text) : "";
    if (cited) out.push({ id: s.id, text: s.text, cited, ...(entry ? { entry } : {}) });
    if (out.length >= CITE_FIT_MAX) break;
  }
  return out;
}

function userPrompt(items) {
  return `ITEMS:\n${items.map((x) => `[${x.id}] ${x.text}\ncited: ${x.cited}${x.entry ? `\nentry: ${x.entry}` : ""}`).join("\n\n")}\n\nAnswer one item per id.`;
}

/* What an answer says about its item. With a Works Cited entry it is decided
 * here, from whether the model knows the work and whether the claim is inside
 * what it covers: asked for the verdict outright, it knew The Right Stuff is
 * about the Mercury astronauts and still said "unsure" two times in three. A
 * citation with no entry is judged by who is cited, the model's own "fit". */
function fitOf(v, entry) {
  if (entry && typeof v.known === "boolean" && ["yes", "no", "unclear"].includes(v.inside)) {
    return v.known && v.inside === "no" ? "wrong" : v.known && v.inside === "yes" ? "fits" : "unsure";
  }
  return ["wrong", "fits", "unsure"].includes(v.fit) ? v.fit : "unsure";
}

/* One answer per item it was asked about; anything else is dropped. A
 * "wrong" with no explanation is "unsure": the student would be told a
 * citation is wrong without being told why. */
export function validateCiteFit(parsed, items) {
  const ids = new Map((items ?? []).map((x) => [x.id, x]));
  const seen = new Set();
  const out = [];
  for (const v of Array.isArray(parsed?.items) ? parsed.items : []) {
    if (!v || !ids.has(v.id) || seen.has(v.id)) continue;
    seen.add(v.id);
    let fit = fitOf(v, ids.get(v.id).entry);
    const explanation = fit === "wrong" ? String(v.explanation ?? "").trim().slice(0, 300) : "";
    if (fit === "wrong" && explanation.length < 8) fit = "unsure";
    out.push({ id: v.id, fit, source: fit === "wrong" ? String(v.source ?? "").trim().slice(0, 80) : "", explanation: fit === "wrong" ? explanation : "" });
  }
  return out;
}

// The mock server's answer, by keyword, so a test page shows the card: three agencies outside their remit.
const MOCK_REMIT = [
  [/^NASA$/i, /\b(?:space|planets?|Venus|Mars|Mercury|Jupiter|moon|Sun|orbit\w*|rotat\w*|astronauts?|rockets?|climate|galax\w*|stars?)\b/i],
  [/^(?:CDC|Centers for Disease Control and Prevention)$/i, /\b(?:health|disease\w*|sleep|vaccin\w*|infect\w*|obesity|injur\w*|teen\w*|adolescen\w*)\b/i],
  [/^OECD$/i, /\b(?:PISA|econom\w*|education\w*|students?|schools?|tax\w*|GDP|mathematics|countries)\b/i],
];
function mockCiteFit(items) {
  return items.map((x) => {
    if (/The Right Stuff/i.test(x.entry ?? "")) {
      return /\b(?:Mercury|test pilots?|Yeager|Glenn)\b/i.test(x.text)
        ? { id: x.id, fit: "fits", source: "", explanation: "" }
        : { id: x.id, fit: "wrong", source: "NASA", explanation: "The Right Stuff is about the Mercury astronauts, not Apollo 11; cite NASA. (mock)" };
    }
    const remit = MOCK_REMIT.find(([who]) => who.test(x.cited));
    return remit && !remit[1].test(x.text)
      ? { id: x.id, fit: "wrong", source: "another publisher", explanation: `${x.cited} does not publish this kind of claim; cite who does. (mock)` }
      : { id: x.id, fit: "fits", source: "", explanation: "" };
  });
}

export async function runCiteFit({ items, model, effort, mock = false, timeoutMs = undefined, maxTokens = CITE_FIT_MAX_TOKENS, call = structuredCall }) {
  const chosenModel = chooseModel(model);
  if (!items?.length) return { verdicts: [], model: chosenModel, usage: null };
  if (mock) return { verdicts: mockCiteFit(items), model: `${chosenModel} (mock)`, usage: { input: 0, output: 0, cached: 0 } };
  const raw = await call({
    model: chosenModel, system: CITE_FIT_SYSTEM, user: userPrompt(items),
    schema: CITE_FIT_SCHEMA.schema, maxTokens, what: "citation fit", name: CITE_FIT_SCHEMA.name, effort, timeoutMs,
  });
  return { verdicts: validateCiteFit(raw.parsed, items), model: raw.model, usage: raw.usage };
}

// The check's findings with each "wrong" in place of its "accurate", or of a doubt that is only about the source.
export function applyCiteFit(findings, verdicts) {
  const wrong = new Map((verdicts ?? []).filter((v) => v.fit === "wrong").map((v) => [v.id, v]));
  return (findings ?? []).map((f) => {
    const v = wrong.get(f.id);
    return v && worthAsking(f)
      ? { id: f.id, verdict: "wrong_source", explanation: v.explanation, revision: "", confidence: "medium", ...(v.source ? { source: v.source } : {}) }
      : f;
  });
}
