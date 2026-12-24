/* The receipt a source search shows (lib/sourceVerify.js): read what every
 * source itself says, judge it against the claim, and offer it as backing
 * only with the words from it that back the sentence — checked to be there.
 * Owner, 2026-10-04: Ord & Davies (2022) was offered for a sentence it never
 * makes; 2026-10-07: of 51 sources ranked relevant, three judges found 16
 * (31%) back the sentence. The model is a fake here; what is tested is
 * everything around it — the text it is given, the quote check, and what its
 * verdicts (or its silence) do to the list. */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { setHostResolver } from "../lib/citeMeta.js";
import {
  abstractFromIndex, pageText, claimTerms, abstractSettles, selectExcerpts, sentenceBefore, foldForMatch, matchQuote, openAccessPage,
  gatherEvidence, applyVerdicts, markUnverified, verifySources, VERIFY_SYSTEM, VERIFY_SCHEMA, OPENALEX_WORK, EXCERPT_CHARS, EXCERPT_WINDOWS, MAX_QUOTE_CHARS,
  READ_OUTCOMES,
} from "../lib/sourceVerify.js";

// A stubbed fetch never needs DNS; safeFetch still checks every host, against this.
test.before(() => setHostResolver(async () => [{ address: "93.184.216.34" }]));
test.after(() => setHostResolver(null));

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SERVER = readFileSync(path.join(HERE, "..", "server.js"), "utf8");
const FACTCHECK = readFileSync(path.join(HERE, "..", "lib", "factcheck.js"), "utf8");
const LIVE = JSON.parse(readFileSync(path.join(HERE, "fixtures", "retraction", "live-2026-10-07.json"), "utf8"));

const ORD_ABSTRACT = "'Levelling UP' has taken on considerable significance in the policy discourses of the Johnson conservative government. Youth work can be the best placed service for (re)investment. The investment required must be seen in the context of the huge austerity cuts to youth services in England which disproportionately affected disadvantaged communities.";
const toIndex = (text) => { const idx = {}; text.split(" ").forEach((w, i) => { (idx[w] ??= []).push(i); }); return idx; };
const FILLER = "Unrelated filler about digital life and schools. ".repeat(60);
const GOVUK = `<html><head><title>Youth Matters</title><script>var x = "73% fake";</script><style>p{}</style></head><body><nav>Menu Cookies</nav>
<h1>Youth Matters: State of the Nation</h1><p>Young people told us about loneliness and the cost of living in every region.</p>
<p>${FILLER}</p>
<p>Between 2010/11 and 2022/23, spending on youth facilities fell by 73%, leaving gaps in services across much of the country (DCMS, 2024).</p>
<p>${FILLER}</p></body></html>`;
const CLAIM = "Investment in youth facilities has fallen by 73% between 2010/11 and 2022/23.";

function fakeFetch(routes) {
  const hits = [];
  const f = async (url) => {
    const u = String(url);
    hits.push(u);
    for (const [k, v] of Object.entries(routes)) if (u.includes(k)) {
      return { ok: v.status ? v.status < 400 : true, status: v.status ?? 200, headers: { get: (h) => (h.toLowerCase() === "content-type" ? v.type ?? "text/html" : null) }, json: async () => v.json, text: async () => v.text ?? "" };
    }
    return { ok: false, status: 404, headers: { get: () => null }, json: async () => ({}), text: async () => "" };
  };
  f.hits = hits;
  return f;
}
const OPENALEX = OPENALEX_WORK.replace("https://", "");

// ── reading ───────────────────────────────────────────────────────────────

test("an OpenAlex abstract is rebuilt in word order", () => {
  assert.equal(abstractFromIndex({ cuts: [3], "huge": [2], "the": [0, 4], "after": [1], "budget": [5] }), "the after huge cuts the budget");
  assert.equal(abstractFromIndex(null), "");
});

test("a page's text: no scripts, styles or navigation, entities decoded, a block's end a sentence end", () => {
  const t = pageText(GOVUK);
  assert.ok(t.includes("spending on youth facilities fell by 73%"));
  assert.ok(!t.includes("fake") && !t.includes("Menu Cookies"));
  assert.equal(pageText("<p>A &amp; B</p>"), "A & B.");
  assert.equal(pageText("<div>One</div><div>Two</div>"), "One. Two.");
  assert.equal(pageText("a < b and <!-- hidden --> c"), "a < b and c");
  assert.equal(pageText("<p>kept</p><script>never closed"), "kept.", "an unclosed script ends the text");
});

test("a hostile page cannot hold the thread: unclosed tags are one linear pass", () => {
  const evil = "<script".repeat(150_000) + "<a".repeat(150_000);
  const t0 = Date.now();
  pageText(evil);
  assert.ok(Date.now() - t0 < 1500, `took ${Date.now() - t0} ms`);
});

test("the claim's terms: figures without commas or %, plurals folded, function words out", () => {
  const t = claimTerms("Spending on youth facilities fell by 73% — 1,200 centres closed in 2023.");
  assert.deepEqual([...t.numbers].sort(), ["1200", "2023", "73"]);
  assert.ok(t.words.has("facility") && t.words.has("youth") && t.words.has("centre"));
  assert.ok(!t.words.has("the") && !t.words.has("by"));
});

test("a raised decimal point is a decimal point (The Lancet's \"1·27 million\")", () => {
  assert.deepEqual([...claimTerms("1·27 million deaths (95% UI 0·911–1·71)").numbers].sort(), ["0.911", "1.27", "1.71", "95"]);
  assert.deepEqual([...claimTerms("a list · of 3 · things").numbers], ["3"], "a dot between words is not one");
  const claim = "A 2019 global analysis attributed 1.27 million deaths directly to bacterial antimicrobial resistance.";
  const near = "Deaths associated with bacterial antimicrobial resistance were studied in the 2019 global analysis. ".repeat(12);
  const page = `${near}${"Methods were set out in the appendix. ".repeat(30)}We estimated that 1·27 million deaths were attributable to it. ${"Funding is listed below. ".repeat(40)}`;
  assert.ok(selectExcerpts([{ from: "page", text: page }], claim).some((p) => /1·27 million deaths/.test(p.text)), "the passage with the figure is picked, printed as the source prints it");
});

test("an abstract settles it only when it carries every figure and most of the words", () => {
  assert.equal(abstractSettles("Spending on youth facilities fell by 73% between 2010/11 and 2022/23.", CLAIM), true);
  assert.equal(abstractSettles("Spending on youth facilities fell sharply over the decade.", CLAIM), false, "the figure is missing: the full text is where it lives");
  assert.equal(abstractSettles(ORD_ABSTRACT, "Support for youth leadership has increased."), false);
});

// ── which passages the judge reads ───────────────────────────────────────

test("excerpts: the best passages from the WHOLE text, about 3 x 600 characters, in document order", () => {
  const text = pageText(GOVUK);
  assert.ok(text.length > 4000, "a long page");
  const ex = selectExcerpts([{ from: "page", text }], CLAIM);
  assert.ok(ex.length >= 1 && ex.length <= EXCERPT_WINDOWS);
  for (const p of ex) {
    assert.equal(p.from, "page");
    assert.ok(p.text.length <= EXCERPT_CHARS, `passage of ${p.text.length}`);
    assert.ok(text.includes(p.text), "every passage is a contiguous span of the source");
  }
  assert.ok(ex.some((p) => /spending on youth facilities fell by 73%/.test(p.text)), "the sentence two thousand characters in is found");
  const at = ex.map((p) => text.indexOf(p.text));
  assert.deepEqual(at, [...at].sort((a, b) => a - b), "document order");
});

test("excerpts: a short text is kept whole; nothing in common → the opening, so the judge can say 'topic'", () => {
  assert.deepEqual(selectExcerpts([{ from: "abstract", text: ORD_ABSTRACT }], CLAIM), [{ from: "abstract", text: ORD_ABSTRACT }]);
  const long = "Bananas are berries botanically. ".repeat(100);
  const ex = selectExcerpts([{ from: "page", text: long }], "Napoleon was of average height.");
  assert.equal(ex.length, 1);
  assert.ok(long.startsWith(ex[0].text) && ex[0].text.length <= EXCERPT_CHARS);
  assert.deepEqual(selectExcerpts([], CLAIM), []);
});

test("excerpts: passages cover different parts of the claim, from the abstract and the page both", () => {
  const abstract = `We studied youth facilities across England. ${"Background on methods and sampling. ".repeat(30)}`;
  const page = `${"Introductory material about policy. ".repeat(40)}Results: spending fell by 73% between 2010/11 and 2022/23. ${"Discussion of other things. ".repeat(40)}`;
  const ex = selectExcerpts([{ from: "abstract", text: abstract }, { from: "page", text: page }], CLAIM);
  assert.ok(ex.some((p) => p.from === "page" && /fell by 73%/.test(p.text)), "the figure, from the full text");
  assert.ok(ex.some((p) => p.from === "abstract" && /youth facilities/.test(p.text)), "and the subject, from the abstract");
});

// The UN's 2025 page and the owner's essay (eval/essays/04): the sentence is
// about Sub-Saharan Africa only because the one before it says so, and the line
// on exactly that, right after a picked passage, was never shown to the judge.
const FLAT = "The result is that the absolute number of people without power has stayed nearly flat while the percentage slowly falls.";
const SSA = "Roughly half the population of Sub-Saharan Africa still lacks access to electricity, a share that has barely improved in two decades.";
const UN_LINE = "By contrast, sub-Saharan Africa saw little change, its unconnected population barely moving from 566 million to 565 million despite wider coverage.";
const UN_PAGE = [
  "The world is short of its energy goals. ".repeat(12),
  "The absolute number of people without power fell slowly to 666 million, and the percentage without power falls each year. ".repeat(4),
  UN_LINE,
  " Clean cooking is a separate goal with its own targets and funding. ".repeat(12),
  "The number of people without clean cooking stayed nearly flat as a percentage. ".repeat(6),
  "Off-grid systems are the result of new business models. ".repeat(12),
  "People without power pay more for light, and the result is slowly rising debt. ".repeat(6),
].join("");

test("the sentence before the claim, from the writer's text", () => {
  assert.equal(sentenceBefore(`Energy plans assume power. ${SSA}\n\n${FLAT} More follows.`, FLAT), SSA);
  assert.equal(sentenceBefore(`${FLAT} More follows.`, FLAT), "", "the claim opens the text");
  assert.equal(sentenceBefore("Something else entirely.", FLAT), "", "the claim is not in it");
  assert.equal(sentenceBefore("It fell. Prices rose. It fell.", "It fell."), "", "too short to place");
  assert.equal(sentenceBefore("", FLAT), "");
  assert.equal(sentenceBefore(null, null), "");
});

test("excerpts: the sentence before the claim picks ONE more passage and never costs the claim one of its own", () => {
  const texts = [{ from: "page", text: UN_PAGE }];
  const alone = selectExcerpts(texts, FLAT);
  assert.equal(alone.length, EXCERPT_WINDOWS);
  assert.ok(!alone.some((p) => p.text.includes(UN_LINE)), "what the claim alone picks leaves the line out");
  const both = selectExcerpts(texts, FLAT, { before: SSA });
  assert.equal(both.length, EXCERPT_WINDOWS + 1);
  for (const p of alone) assert.ok(both.some((q) => q.text === p.text), "every passage the claim picked is still there, word for word");
  assert.ok(both.some((p) => p.text.includes(UN_LINE)), "and the line about the place the writer meant is there too");
  const at = both.map((p) => UN_PAGE.replace(/\s+/g, " ").indexOf(p.text));
  assert.ok(at.every((x) => x >= 0) && at.every((x, i) => i === 0 || x > at[i - 1]), "contiguous spans, in document order");
  assert.ok(both.every((p) => p.text.length <= EXCERPT_CHARS));
  assert.deepEqual(selectExcerpts(texts, FLAT, { before: "" }), alone, "no sentence before: as it always was");
  assert.deepEqual(selectExcerpts(texts, FLAT, { before: "Xylophones!" }), alone, "one that shares nothing with the source adds nothing");
});

test("verifySources: the writer's text only picks passages; the judge is shown the claim alone", async () => {
  const fetchImpl = fakeFetch({ "un.example": { text: `<html><body><p>${UN_PAGE}</p></body></html>` } });
  const asked = async (context) => {
    let user = "";
    const sources = [{ title: "SDG report", url: "https://un.example/goal-7", stance: "context" }];
    await verifySources({ claim: FLAT, sources, model: "m", fetchImpl, context, call: async (a) => { user = a.user; return { parsed: { verdicts: [{ id: 0, verdict: "topic", scope: "unsure", quote: "" }] } }; } });
    return user;
  };
  const withIt = await asked(`${SSA} ${FLAT}`);
  assert.ok(withIt.includes(UN_LINE), "the line reaches the judge");
  assert.ok(withIt.startsWith(`CLAIM:\n${FLAT}\n`) && !withIt.includes(SSA), "and the writer's sentence before does not");
  assert.ok(!(await asked("")).includes(UN_LINE), "without the writer's text, as before");
});

// ── is the quote really there? ───────────────────────────────────────────

const PASSAGES = [
  { from: "abstract", text: "We find that teenagers’ sleep rose by 25 minutes — a “substantial” gain — when start times moved later." },
  { from: "page", text: "Between 2010/11 and 2022/23, spending on youth facilities fell by 73%, leaving gaps in services. Rates were 73.5% in Wales." },
];

test("quote folding: whitespace, smart quotes, dashes, case and invisible characters only", () => {
  assert.equal(foldForMatch("  It’s  “Fine” — OK­.  ").text, "it's \"fine\" - ok.");
  const { text, map } = foldForMatch("A  B");
  assert.equal(text, "a b");
  assert.deepEqual(map, [0, 1, 3]);
});

test("a quote is found in spite of quote style, dash style, case, line breaks and its own wrapping — and the receipt is the source's characters", () => {
  const m = matchQuote("\"Teenagers' sleep rose by 25 minutes - a \"substantial\"\ngain\"", PASSAGES);
  assert.ok(m);
  assert.equal(m.from, "abstract");
  assert.equal(m.text, "teenagers’ sleep rose by 25 minutes — a “substantial” gain", "curly quotes and the em dash as the source wrote them");
  const p = matchQuote("…spending on youth facilities fell by 73%.", PASSAGES);
  assert.equal(p.from, "page");
  assert.equal(p.text, "spending on youth facilities fell by 73%");
});

test("a quote that is not verbatim is not found: a paraphrase, a changed word, words stitched across a gap, across two excerpts", () => {
  assert.equal(matchQuote("spending on youth services fell by 73%", PASSAGES), null, "one word changed");
  assert.equal(matchQuote("youth facility spending dropped 73 percent", PASSAGES), null, "a paraphrase");
  assert.equal(matchQuote("teenagers’ sleep rose ... when start times moved later", PASSAGES), null, "an ellipsis stitching two spans");
  assert.equal(matchQuote("when start times moved later. Between 2010/11", PASSAGES), null, "two excerpts are not one text");
  assert.equal(matchQuote("fell by 73%", PASSAGES), null, "too short to be a receipt");
  assert.equal(matchQuote("", PASSAGES), null);
});

test("near misses on a word boundary are not found: 73 is not 73.5 or 735, and no half words", () => {
  const P = [{ from: "page", text: "Rates were 73.5% in Wales and 735 schools closed in Scotland." }];
  assert.equal(matchQuote("Rates were 73", P), null);
  assert.equal(matchQuote("and 73 schools closed", P), null);
  assert.equal(matchQuote("ates were 73.5% in Wales", P), null, "starts mid-word");
  assert.ok(matchQuote("Rates were 73.5% in Wales", P));
});

test("a quote in a script without spaces is a receipt by its length, not a word count (Codex review A1)", () => {
  const ZH = [{ from: "abstract", text: "研究发现，青少年设施支出下降了73%，并不会影响学习成绩。睡眠不足会降低注意力。" }];
  // An exact clause: one "word" by spaces, so it was never a receipt.
  const m = matchQuote("“青少年设施支出下降了73%”", ZH);
  assert.equal(m?.text, "青少年设施支出下降了73%");
  assert.equal(m?.from, "abstract");
  assert.ok(matchQuote("睡眠不足会降低注意力。", ZH), "a whole sentence, with its full stop");
  assert.equal(
    matchQuote("「研究发现，青少年设施支出下降了73%，并不会影响学习成绩。」", ZH)?.text,
    "研究发现，青少年设施支出下降了73%，并不会影响学习成绩",
    "its full stop and corner quotes are wrapping: no space follows \"。\", and the next sentence starts beside it"
  );
  assert.equal(matchQuote("下降了73%", ZH), null, "too short, like \"fell by 73%\"");
  assert.equal(matchQuote("睡眠不足", ZH), null, "a phrase, not a statement");
  assert.equal(matchQuote("会影响学习成绩", ZH), null, "inside \"并不会…\": the negation beside it is a letter, so no boundary");
  assert.equal(matchQuote("青少年设施支出", ZH), null, "ends mid-clause, beside a letter");
  assert.equal(matchQuote("青少年设施支出上升了73%", ZH), null, "one character changed");

  const JA = [{ from: "page", text: "調査の結果、喫煙はがんの主な原因である。" }];
  assert.ok(matchQuote("喫煙はがんの主な原因である", JA));

  const KO = [{ from: "page", text: "연구에 따르면 흡연은 암을 유발한다." }];
  assert.ok(matchQuote("흡연은 암을 유발한다", KO), "three Korean words: no longer too short");
  assert.equal(matchQuote("암을 유발한다", KO), null, "two words");

  const TH = [{ from: "page", text: "งานวิจัยพบว่า การสูบบุหรี่ทำให้เกิดมะเร็งปอด" }];
  assert.ok(matchQuote("การสูบบุหรี่ทำให้เกิดมะเร็งปอด", TH));
  assert.equal(matchQuote("งานวิจัยพบว่า", TH), null, "Thai counts letters one for one: 13 is too short");
});

test("the English rule did not move: three words and fifteen characters", () => {
  const P = [{ from: "page", text: "Spending on youth facilities fell by 73% in ten years." }];
  assert.equal(matchQuote("fell by 73%", P), null);
  assert.equal(matchQuote("youth facilities", P), null, "two words");
  assert.ok(matchQuote("facilities fell by 73%", P));
});

// ── what is read ──────────────────────────────────────────────────────────

test("every source is read — the abstract for a DOI, else the page; a wall, an error or a PDF with no text leaves it unread", async () => {
  const sources = [
    { title: "Ord & Davies", url: "https://doi.org/10.1177/02690942221098971", stance: "supports" },
    { title: "GOV.UK", url: "https://www.gov.uk/youth", stance: "supports" },
    { title: "Context too", url: "https://example.org/ctx", stance: "context" },
    { title: "Walled", url: "https://paywall.example/x", stance: "supports" },
    { title: "Challenge", url: "https://cf.example/x", stance: "supports" },
    { title: "A PDF", url: "https://files.example/report.pdf", stance: "supports" },
  ];
  const fetchImpl = fakeFetch({
    [OPENALEX]: { json: { abstract_inverted_index: toIndex(ORD_ABSTRACT), is_retracted: false } },
    "www.gov.uk/youth": { text: GOVUK },
    "example.org/ctx": { text: `<p>${FILLER} Youth facilities matter.</p>` },
    "paywall.example": { status: 403, text: "denied" },
    "cf.example": { text: `<html><head><title>Just a moment...</title></head><body>${FILLER}</body></html>` },
    "files.example": { type: "application/pdf" },
  });
  const { evidence, retracted, reads } = await gatherEvidence(sources, CLAIM, { fetchImpl, deadlineMs: 2000 });
  assert.deepEqual(evidence.map((e) => e.i), [0, 1, 2], "the context source is read too; the walled and challenged ones are not, nor a PDF with no text in it");
  assert.deepEqual(retracted, []);
  assert.deepEqual(reads, { abstract: 1, page: 2, http: 1, blocked: 1, pdf: 1 }, "each source's outcome, counted");
  assert.equal(evidence[0].passages[0].from, "abstract");
  assert.match(evidence[0].passages[0].text, /austerity cuts to youth services/);
  assert.ok(evidence[1].passages.some((p) => /fell by 73%/.test(p.text)));
});

test("why a source went unread is counted by kind, from a fixed list (Codex review S1)", async () => {
  const one = async (source, fetchImpl, opts = {}) => (await gatherEvidence([source], CLAIM, { fetchImpl, deadlineMs: 2000, ...opts })).reads;
  const page = (url) => ({ title: "T", url, stance: "context" });
  assert.deepEqual(await one(page("https://api.example/x"), fakeFetch({ "api.example": { type: "application/json", text: "{}" } })), { "not-html": 1 });
  assert.deepEqual(await one(page("https://pdfs.example/x"), fakeFetch({ "pdfs.example": { type: "application/pdf" } })), { pdf: 1 }, "a PDF by its content type, not only its address");
  assert.deepEqual(await one(page("https://short.example/x"), fakeFetch({ "short.example": { text: "<p>Hi.</p>" } })), { thin: 1 });
  assert.deepEqual(await one({ title: "No link", url: "", stance: "context" }, fakeFetch({})), { "no-text": 1 });
  assert.deepEqual(await one(page("https://down.example/x"), async () => { throw new TypeError("fetch failed"); }), { network: 1 });
  const hang = (url, init) => new Promise((_, reject) => init.signal.addEventListener("abort", () => reject(new Error("aborted"))));
  assert.deepEqual(await one(page("https://slow.example/x"), hang, { deadlineMs: 30 }), { deadline: 1 });
  assert.deepEqual(await one(page("https://doi.org/10.1234/gone"), fakeFetch({ [OPENALEX]: { json: { is_retracted: true } } })), { retracted: 1 });

  const prev = setHostResolver(async (host) => (host === "private.example" ? [{ address: "10.0.0.7" }] : []));
  try {
    assert.deepEqual(await one(page("https://nowhere.example/x"), fakeFetch({})), { dns: 1 });
    assert.deepEqual(await one(page("https://private.example/x"), fakeFetch({})), { refused: 1 });
  } finally {
    setHostResolver(prev);
  }
  for (const o of ["abstract", "page", "abstract+page", "retracted", "pdf", "not-html", "http", "blocked", "thin", "deadline", "dns", "refused", "network", "no-text"]) {
    assert.ok(READ_OUTCOMES.includes(o), o);
  }
});

test("verifySources times its read, judge and trim, and passes the read outcomes on", async () => {
  const fetchImpl = fakeFetch({ "www.gov.uk/youth": { text: GOVUK }, "paywall.example": { status: 403 } });
  const sources = [{ title: "GOV.UK", url: "https://www.gov.uk/youth", stance: "context" }, { title: "Walled", url: "https://paywall.example/x", stance: "context" }];
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const call = async (req) => {
    await sleep(40);
    return req.name === "verdicts" ? { parsed: { verdicts: [{ id: 0, verdict: "topic", quote: "" }] } } : { parsed: null };
  };
  const r = await verifySources({ claim: CLAIM, sources, model: "m", call, fetchImpl, partial: true, context: "" });
  assert.deepEqual(r.reads, { page: 1, http: 1 });
  assert.ok(r.stages.judge >= 30, `the judge call's time (${r.stages.judge} ms)`);
  assert.ok(r.stages.trim >= 30, `nothing backed, so the detail check ran (${r.stages.trim} ms)`);
  assert.ok(Number.isInteger(r.stages.read) && r.stages.read >= 0);

  const failed = await verifySources({ claim: CLAIM, sources: [{ title: "GOV.UK", url: "https://www.gov.uk/youth", stance: "context" }], model: "m", fetchImpl,
    call: async () => { await sleep(40); throw new Error("down"); } });
  assert.ok(failed.stages.judge >= 30, "a failed judge call is timed too");
  assert.equal(failed.stages.trim, 0);
});

test("a DOI whose abstract does not settle it: the open-access copy is read too, never a PDF", async () => {
  const work = {
    abstract_inverted_index: toIndex("We studied youth facilities in England over a decade and describe the changes in provision."),
    is_retracted: false,
    best_oa_location: { is_oa: true, landing_page_url: "https://repository.example/oa/123", pdf_url: "https://repository.example/oa/123.pdf" },
    open_access: { is_oa: true, oa_url: "https://repository.example/oa/123.pdf" },
  };
  assert.equal(openAccessPage(work), "https://repository.example/oa/123");
  assert.equal(openAccessPage({ open_access: { oa_url: "http://www.thelancet.com/article/S0140673620311806/pdf" } }), "", "the live Surgisphere oa_url is a PDF: skipped");
  assert.equal(openAccessPage(LIVE.openalex.wakefield1998), "", "closed: nothing to read");
  const fetchImpl = fakeFetch({ [OPENALEX]: { json: work }, "repository.example/oa/123": { text: GOVUK } });
  const { evidence } = await gatherEvidence([{ title: "Study", url: "https://doi.org/10.1234/abc", stance: "context" }], CLAIM, { fetchImpl, deadlineMs: 2000 });
  assert.deepEqual([...new Set(evidence[0].passages.map((p) => p.from))].sort(), ["abstract", "page"]);
  assert.ok(evidence[0].passages.some((p) => p.from === "page" && /fell by 73%/.test(p.text)));

  const settles = { ...work, abstract_inverted_index: toIndex("Between 2010/11 and 2022/23 spending on youth facilities fell by 73% in England.") };
  const quiet = fakeFetch({ [OPENALEX]: { json: settles }, "repository.example": { text: GOVUK } });
  await gatherEvidence([{ title: "Study", url: "https://doi.org/10.1234/abc", stance: "context" }], CLAIM, { fetchImpl: quiet, deadlineMs: 2000 });
  assert.ok(!quiet.hits.some((u) => u.includes("repository.example")), "an abstract that settles it: no second read");
});

test("OpenAlex's is_retracted (live: Wakefield 1998, the Lancet's 2010 notice, Surgisphere 2020) marks the source for dropping, unread", async () => {
  for (const k of ["wakefield1998", "wakefieldNotice2010", "surgisphere2020"]) assert.equal(LIVE.openalex[k].is_retracted, true, k);
  assert.equal(LIVE.openalex.winnebeck2019.is_retracted, false);
  const s = { title: "Ileal-lymphoid-nodular hyperplasia", url: "https://doi.org/10.1016/S0140-6736(97)11096-0", stance: "supports" };
  const fetchImpl = fakeFetch({ [OPENALEX]: { json: LIVE.openalex.wakefield1998 } });
  const { evidence, retracted } = await gatherEvidence([s], "The MMR vaccine causes autism.", { fetchImpl, deadlineMs: 2000 });
  assert.deepEqual(evidence, []);
  assert.deepEqual(retracted, [s]);
});

// ── what the verdicts do ──────────────────────────────────────────────────

test("backs with a quote that is there: supports, verified, the quote, where it was read — and the snippet is the quote", () => {
  const sources = [
    { title: "Ord & Davies", stance: "supports", snippet: "Says support for youth leadership increased." },
    { title: "GOV.UK", stance: "context", snippet: "model's paraphrase" },
    { title: "Contradicts", stance: "supports", snippet: "s" },
  ];
  const evidence = [
    { i: 0, passages: [{ from: "abstract", text: ORD_ABSTRACT }] },
    { i: 1, passages: [{ from: "page", text: "Between 2010/11 and 2022/23, spending on youth facilities fell by 73%, leaving gaps in services." }] },
    { i: 2, passages: [{ from: "abstract", text: "Spending on youth facilities rose by 12% between 2010/11 and 2022/23." }] },
  ];
  const t = applyVerdicts(sources, evidence, [
    { id: 0, verdict: "topic", quote: "" },
    { id: 1, verdict: "backs", quote: "spending on youth facilities fell by 73%" },
    { id: 2, verdict: "contradicts", scope: "same", quote: "Spending on youth facilities rose by 12%" },
  ]);
  assert.deepEqual(t, { changed: 3, quoted: 2, unquoted: 0, figures: 0, years: 0, scope: 0, stale: 0, unjudged: 0 });
  assert.deepEqual(sources[0], { title: "Ord & Davies", stance: "context", snippet: "Says support for youth leadership increased.", verified: true, readFrom: "abstract" }, "on the topic, read, not backing: no quote");
  assert.deepEqual(sources[1], { title: "GOV.UK", stance: "supports", snippet: "“spending on youth facilities fell by 73%”", verified: true, readFrom: "page", quote: "spending on youth facilities fell by 73%" });
  assert.equal(sources[2].stance, "refutes");
  assert.equal(sources[2].quote, "Spending on youth facilities rose by 12%");
});

test("a verdict whose quote is not in the text falls to topic; a source the judge skipped is unverified", () => {
  const sources = [{ stance: "supports", snippet: "orig" }, { stance: "supports", snippet: "orig" }, { stance: "context" }];
  const evidence = [{ i: 0, passages: [{ from: "page", text: "The report covers loneliness among young people in England." }] }, { i: 1, passages: [{ from: "abstract", text: "Anything at all that was read here." }] }, { i: 2, passages: [{ from: "page", text: "x".repeat(100) }] }];
  const t = applyVerdicts(sources, evidence, [{ id: 0, verdict: "backs", quote: "an invented line that is not there at all" }, { id: 2, verdict: "nonsense", quote: "" }]);
  assert.deepEqual(t, { changed: 2, quoted: 0, unquoted: 1, figures: 0, years: 0, scope: 0, stale: 0, unjudged: 2 });
  assert.deepEqual(sources[0], { stance: "context", snippet: "orig", verified: true, readFrom: "page" }, "read, but the receipt was not real: not backing");
  assert.deepEqual(sources[1], { stance: "context", snippet: "orig", verified: false }, "no verdict came back: unverified");
  assert.equal(sources[2].verified, false, "an answer outside the enum is no verdict");
});

test("a backs whose quote does not show the sentence's figure falls to topic (claimFigures.js); contradicts and figure-free claims are untouched", () => {
  const claim = "Teenagers require between eight and ten hours of sleep per night, and roughly 70 percent of them get less than seven.";
  const sources = [{ stance: "supports" }, { stance: "supports" }, { stance: "supports" }];
  const evidence = [
    { i: 0, passages: [{ from: "page", text: "The academy recommends that teenagers 13 to 18 years of age should sleep 8 to 10 hours per 24 hours." }] },
    { i: 1, passages: [{ from: "abstract", text: "Overall, 72.7% of high school students reported sleeping less than 7 hours on school nights." }] },
    { i: 2, passages: [{ from: "page", text: "Only about 27 percent of teens sleep seven hours or more on a school night." }] },
  ];
  const t = applyVerdicts(sources, evidence, [
    { id: 0, verdict: "backs", quote: "teenagers 13 to 18 years of age should sleep 8 to 10 hours per 24 hours" },
    { id: 1, verdict: "backs", quote: "72.7% of high school students reported sleeping less than 7 hours on school nights" },
    { id: 2, verdict: "contradicts", scope: "same", quote: "Only about 27 percent of teens sleep seven hours or more on a school night" },
  ], claim);
  assert.deepEqual(t, { changed: 2, quoted: 2, unquoted: 0, figures: 1, years: 0, scope: 0, stale: 0, unjudged: 0 });
  assert.deepEqual(sources[0], { stance: "context", verified: true, readFrom: "page" }, "8 to 10 hours shows none of the 70 percent: read, on the topic, no receipt");
  assert.equal(sources[1].stance, "supports", "72.7% is roughly 70 percent");
  assert.equal(sources[2].stance, "refutes", "a contradiction is the judge's alone");
  // No claim (an older caller): the rule does not run.
  const again = [{ stance: "supports" }];
  applyVerdicts(again, [evidence[0]].map((e) => ({ ...e, i: 0 })), [{ id: 0, verdict: "backs", quote: "teenagers 13 to 18 years of age should sleep 8 to 10 hours per 24 hours" }]);
  assert.equal(again[0].stance, "supports");
});

/* ── scope: a figure for something else contradicts nothing (owner, 2026-10-30) ──
 * A lookup called the matcha sentence below a False claim, from Grand View
 * Research's separate Matcha TEA Market report. Its Matcha Market report
 * states the sentence's figures. The excerpts here are written for the test. */
const MATCHA = "The global matcha market will grow from $5.5 billion in 2026 to $8.9 billion in 2033 (Grand View Research).";
const MATCHA_TEA = { i: 0, passages: [{ from: "page", text: "The global matcha tea market was valued at USD 1.03 billion in 2026 and is expected to reach USD 1.75 billion by 2033, a CAGR of 7.8%." }] };
const MATCHA_ALL = { i: 1, passages: [{ from: "page", text: "The global matcha market is projected to grow from USD 5.5 billion in 2026 to USD 8.9 billion by 2033, a CAGR of 7.1%." }] };
const TEA_QUOTE = "The global matcha tea market was valued at USD 1.03 billion in 2026 and is expected to reach USD 1.75 billion by 2033";

test("the matcha regression: another market's figures are topic, and the cited report's own figures back it", () => {
  const sources = [{ title: "Matcha Tea Market Size Report, 2033", stance: "context" }, { title: "Matcha Market Size Report, 2033", stance: "context" }];
  const t = applyVerdicts(sources, [MATCHA_TEA, MATCHA_ALL], [
    { id: 0, verdict: "contradicts", scope: "different", quote: TEA_QUOTE },
    { id: 1, verdict: "backs", scope: "same", quote: "The global matcha market is projected to grow from USD 5.5 billion in 2026 to USD 8.9 billion by 2033" },
  ], MATCHA);
  assert.deepEqual([sources[0].stance, sources[0].verified, sources[0].quote], ["context", true, undefined], "the tea market is not the matcha market: read, on the topic, no receipt");
  assert.equal(sources[1].stance, "supports", "the cited report states $5.5 billion and $8.9 billion");
  assert.equal(t.scope, 1);
});

test("the matcha regression with only the tea report found: nothing refutes it, so the lookup ends unverified, never false", () => {
  for (const scope of ["different", "unsure", undefined, "SAME", ""]) {
    const sources = [{ stance: "context" }];
    const t = applyVerdicts(sources, [MATCHA_TEA], [{ id: 0, verdict: "contradicts", ...(scope === undefined ? {} : { scope }), quote: TEA_QUOTE }], MATCHA);
    assert.equal(sources[0].stance, "context", `scope ${scope}: no contradiction`);
    assert.deepEqual([t.scope, t.quoted, t.unquoted], [1, 0, 0], `scope ${scope}: counted as the scope rule's, not an unquoted receipt`);
  }
});

test("a contradiction about the same thing still stands: a wrong date, a wrong figure, the opposite direction", () => {
  const cases = [
    ["World War II ended in 1943.", "The Second World War ended in 1945 with the surrender of Japan."],
    ["The global matcha market will reach $12 billion in 2033 (Grand View Research).", "The global matcha market is projected to reach USD 8.9 billion by 2033."],
    ["Spending on youth facilities in England rose by 73% between 2010/11 and 2022/23.", "Between 2010/11 and 2022/23, spending on youth facilities in England fell by 73%."],
  ];
  for (const [claim, text] of cases) {
    const sources = [{ stance: "context" }];
    const t = applyVerdicts(sources, [{ i: 0, passages: [{ from: "page", text }] }], [{ id: 0, verdict: "contradicts", scope: "same", quote: text.replace(/\.$/, "") }], claim);
    assert.equal(sources[0].stance, "refutes", claim);
    assert.equal(t.scope, 0);
  }
});

test("the same rule beyond markets: population, survey, measurement and economic figures for something else are topic", () => {
  const cases = [
    // a city is not its metro area
    ["Tokyo has a population of about 37 million people.", "The city of Tokyo proper has about 14 million residents."],
    // a survey of teenagers is not a survey of adults
    ["A 2023 Pew survey found that 46% of U.S. adults use TikTok.", "A 2023 Pew Research Center survey found that 63% of U.S. teens use TikTok."],
    // water's boiling point at sea level is not at altitude
    ["Water boils at 100 degrees Celsius at sea level.", "At an altitude of 2,000 metres, water boils at about 93 degrees Celsius."],
    // revenue is not profit, and another year is another figure
    ["Apple's revenue was $383 billion in fiscal 2023.", "Apple reported net income of $97 billion for fiscal 2023."],
    ["U.S. GDP grew 2.5% in 2023.", "U.S. GDP grew 1.9% in 2022."],
  ];
  for (const [claim, text] of cases) {
    const sources = [{ stance: "context" }];
    applyVerdicts(sources, [{ i: 0, passages: [{ from: "page", text }] }], [{ id: 0, verdict: "contradicts", scope: "different", quote: text.replace(/\.$/, "") }], claim);
    assert.equal(sources[0].stance, "context", claim);
  }
});

test("several statistics in one sentence: each is judged on its own, so one contradicted at the same scope still refutes it", () => {
  const claim = "Tokyo has about 14 million residents, and 40 percent of them are over 60.";
  const sources = [{ title: "Tokyo Metropolitan Government", stance: "context" }, { title: "Greater Tokyo Area", stance: "context" }];
  applyVerdicts(sources, [
    { i: 0, passages: [{ from: "page", text: "About 23 percent of Tokyo's residents are over 60, according to the 2020 census." }] },
    { i: 1, passages: [{ from: "page", text: "The Greater Tokyo Area is home to about 37 million people." }] },
  ], [
    { id: 0, verdict: "contradicts", scope: "same", quote: "About 23 percent of Tokyo's residents are over 60" },
    { id: 1, verdict: "contradicts", scope: "different", quote: "The Greater Tokyo Area is home to about 37 million people" },
  ], claim);
  assert.equal(sources[0].stance, "refutes", "the second figure, same city, same measure: a real contradiction");
  assert.equal(sources[1].stance, "context", "the metro area's figure says nothing about the city's");
});

test("scope never touches backs (#327: a stricter judge lost most good backs)", () => {
  const sources = [{ stance: "context" }];
  applyVerdicts(sources, [MATCHA_ALL].map((e) => ({ ...e, i: 0 })), [{ id: 0, verdict: "backs", scope: "unsure", quote: "The global matcha market is projected to grow from USD 5.5 billion in 2026 to USD 8.9 billion by 2033" }], MATCHA);
  assert.equal(sources[0].stance, "supports");
});

test("verifySources: one judge call carries the scope; a contradicts about something else ends as topic and is counted", async () => {
  const page = `<html><head><title>Matcha Tea Market</title></head><body><main><p>${MATCHA_TEA.passages[0].text}</p><p>${FILLER}</p></main></body></html>`;
  const fetchImpl = fakeFetch({ "tea.example": { text: page } });
  const sources = [{ title: "Matcha Tea Market Size Report", url: "https://tea.example/matcha-tea-market", stance: "context" }];
  let calls = 0;
  const call = async () => { calls++; return { parsed: { verdicts: [{ id: 0, verdict: "contradicts", scope: "different", quote: TEA_QUOTE }] }, usage: { input: 900, output: 60, cached: 0, cacheWrite: 0 } }; };
  const r = await verifySources({ claim: MATCHA, sources, model: "gpt-5.6-luna", call, fetchImpl });
  assert.equal(calls, 1, "no second call");
  assert.deepEqual([r.checked, r.scope, sources[0].stance, sources[0].verified], [1, 1, "context", true]);
});

test("the judge is asked for scope in the same call, and told what a different scope is", () => {
  const item = VERIFY_SCHEMA.properties.verdicts.items;
  assert.ok(item.required.includes("scope"));
  assert.deepEqual(item.properties.scope.enum, ["same", "different", "unsure"]);
  assert.match(VERIFY_SYSTEM, /about the SAME thing the claim is about/);
  assert.match(VERIFY_SYSTEM, /the "matcha tea market" is not the "matcha market"/);
  assert.match(VERIFY_SYSTEM, /Different numbers alone never make a contradiction/);
  assert.match(VERIFY_SYSTEM, /judge each on its own/);
  assert.match(VERIFY_SYSTEM, /another report of theirs is judged like any other source/);
  assert.match(VERIFY_SYSTEM, /A "contradicts" whose scope is not "same" is discarded as "topic"/);
});

test("a long quote is cut for display at a word, still the source's own words", () => {
  const long = `${"Youth facilities across England were studied in great detail over many years ".repeat(6)}and spending fell by 73%.`;
  const sources = [{ stance: "context" }];
  applyVerdicts(sources, [{ i: 0, passages: [{ from: "page", text: long }] }], [{ id: 0, verdict: "backs", quote: long }]);
  assert.equal(sources[0].stance, "supports");
  assert.ok(sources[0].quote.length <= MAX_QUOTE_CHARS + 1 && sources[0].quote.endsWith("…"));
  assert.ok(long.startsWith(sources[0].quote.slice(0, -1)));
});

test("unverified: never supports or refutes, no receipt", () => {
  for (const stance of ["supports", "refutes", "context"]) {
    const s = { stance, quote: "q", readFrom: "page", verified: true };
    markUnverified(s);
    assert.deepEqual(s, { stance: "context", verified: false });
  }
});

test("verifySources: unreadable → context + verified:false; one call for the rest; a judge failure unverifies everything it read", async () => {
  const fetchImpl = fakeFetch({ "www.gov.uk/youth": { text: GOVUK }, "paywall.example": { status: 403 } });
  const sources = [
    { title: "GOV.UK", url: "https://www.gov.uk/youth", stance: "context", snippet: "s" },
    { title: "Walled", url: "https://paywall.example/x", stance: "supports", snippet: "s" },
  ];
  let calls = 0, sent = null;
  const call = async (req) => { calls++; sent = req; return { parsed: { verdicts: [{ id: 0, verdict: "backs", quote: "spending on youth facilities fell by 73%" }] }, usage: { input: 900, output: 60, cached: 0, cacheWrite: 0 } }; };
  const r = await verifySources({ claim: CLAIM, sources, model: "gpt-5.6-luna", call, fetchImpl });
  assert.equal(calls, 1);
  assert.equal(sent.effort, "low");
  assert.equal(sent.system, VERIFY_SYSTEM);
  assert.equal(sent.schema, VERIFY_SCHEMA);
  assert.match(sent.user, /SOURCE 0: GOV\.UK\n"""\n/);
  assert.doesNotMatch(sent.user, /SOURCE 1/, "nothing was read, so nothing is judged");
  assert.deepEqual([r.checked, r.changed, r.quoted, r.unread, r.usage.input], [1, 2, 1, 1, 900]);
  assert.deepEqual([sources[0].stance, sources[0].verified, sources[0].readFrom], ["supports", true, "page"]);
  assert.deepEqual(sources[1], { title: "Walled", url: "https://paywall.example/x", stance: "context", snippet: "s", verified: false }, "the search said supports; unread, it is never backing");

  const kept = [{ title: "GOV.UK", url: "https://www.gov.uk/youth", stance: "supports" }];
  const boom = async () => { throw Object.assign(new Error("model down"), { llm: { usage: { input: 5, output: 0 } } }); };
  const f = await verifySources({ claim: CLAIM, sources: kept, model: "m", call: boom, fetchImpl });
  assert.deepEqual([kept[0].stance, kept[0].verified], ["context", false], "read but never judged: not backing");
  assert.equal(f.usage.input, 5, "what a failed call billed is still reported");
  assert.match(f.error, /model down/);

  const none = [{ url: "https://paywall.example/y", stance: "refutes" }];
  const nothing = await verifySources({ claim: "x", sources: none, model: "m", call: async () => { throw new Error("not called"); }, fetchImpl });
  assert.deepEqual([nothing.checked, nothing.unread, none[0].stance, none[0].verified], [0, 1, "context", false], "nothing read: no call, nothing backing");
});

test("the judge works from the text alone, defaults to topic, is told topic includes the on-topic source that says something else, and must quote", () => {
  assert.match(VERIFY_SYSTEM, /Judge from that text ONLY/);
  assert.match(VERIFY_SYSTEM, /This is the answer whenever you are unsure/);
  assert.match(VERIFY_SYSTEM, /"facilities" or "services" when the text means the same figure/);
  assert.match(VERIFY_SYSTEM, /A source about the same subject that does not state this sentence's specific proposition is "topic"/);
  assert.match(VERIFY_SYSTEM, /character for character, as one contiguous span: no ellipses/);
  assert.match(VERIFY_SYSTEM, /a verdict whose quote is not there is discarded as "topic"/);
  assert.match(VERIFY_SCHEMA.properties.verdicts.items.properties.quote.description, /at most 300 characters/);
});

test("wired: after the page lookups, billed with the search, retracted dropped, tallies kept out of the frozen response", () => {
  assert.match(FACTCHECK, /await verifySources\(\{ claim, correction, sources: merged, model,\s+onProgress:/); // the live search watches it (ext-live-search.test.js)
  assert.match(FACTCHECK, /usage: judged\.usage \? addUsage\(usage, judged\.usage\) : usage/);
  assert.match(FACTCHECK, /const gone = new Set\(verified\.retracted \?\? \[\]\);/);
  assert.match(SERVER, /answer = await findSources\(/);
  assert.match(SERVER, /const \{ webSearchCalls, webSearchActions, enriched, dropped, verified, retracted, stages, reads, pages, via, cheapOrigin, cheapPicked, provider: searchApi, providerSearches, providerMicroCents, \.\.\.result \} = answer;/, "the tallies never reach the extension");
  assert.match(SERVER, /tallyStages\(url\.pathname, gate\.pool, timing, \{ reads, backed \}\);/, "each search's stages go to the hourly lines");
  assert.match(SERVER, /const \{ tally, stages, reads, \.\.\.result \} = await appCall\(gate, \{\s+task: "verify",/, "nor the desktop's");
  assert.match(SERVER, /verified=\$\{verified\?\.checked \?\? 0\}\/\$\{verified\?\.changed \?\? 0\} quoted=\$\{verified\?\.quoted \?\? 0\} unquoted=\$\{verified\?\.unquoted \?\? 0\} figures=\$\{verified\?\.figures \?\? 0\} years=\$\{verified\?\.years \?\? 0\} scope=\$\{verified\?\.scope \?\? 0\} stale=\$\{verified\?\.stale \?\? 0\} partial=\$\{verified\?\.partial \?\? 0\} unread=\$\{verified\?\.unread \?\? 0\} retracted=\$\{retracted \?\? 0\}/);
  assert.match(FACTCHECK, /partial: true, tell, enrich \}\)/, "OpenAI's search asks for the detail check");
  assert.match(FACTCHECK, /partial, context: context \? claimWindow\(context, claim\) : "", pages \}\)/, "with the claim's paragraph, reading through the search's shared pages");
});
