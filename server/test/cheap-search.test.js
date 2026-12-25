/* Cheaper searches first, OpenAI's as their fallback (lib/searchApi.js,
 * factcheck.js cheapFirst). Owner, 2026-10-24: "implement the system with
 * openai's search as a fallback", then yes to free scholarly databases
 * beside it. The rule the tests hold: no source search ends with fewer
 * backing sources than OpenAI's search alone gives it, a cheaper search that
 * answers charges no web_search fee, and with no mode set nothing changes. */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PROVIDERS, searchProvider, searchQueryFor, candidateResults, openAlexCandidates, strongFirst, citedNames, standardIds, namesStandard } from "../lib/searchApi.js";
import { cheapFirst, findSources, lookupAnswer } from "../lib/factcheck.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CLAIM = "Most high school students in the United States sleep fewer than 8 hours on school nights (CDC, 2023).";
const realFetch = globalThis.fetch;
test.afterEach(() => { globalThis.fetch = realFetch; });

test("no mode, an unknown one, or Brave with no key: off, and every search is OpenAI's as before", () => {
  assert.equal(searchProvider({}), null);
  assert.equal(searchProvider({ TRACELY_SEARCH_PROVIDER: "brave" }), null, "no key");
  assert.equal(searchProvider({ TRACELY_SEARCH_PROVIDER: "altavista", BRAVE_SEARCH_API_KEY: "k" }), null);
  assert.equal(searchProvider({ TRACELY_SEARCH_PROVIDER: "toString", toString: "k" }), null, "only a mode of ours");
  // Left out on purpose (the comparison of 2026-10-24): a scraper of Google's results, and Semantic Scholar's non-commercial data.
  assert.equal(searchProvider({ TRACELY_SEARCH_PROVIDER: "serper", SERPER_API_KEY: "k" }), null);
  assert.equal(searchProvider({ TRACELY_SEARCH_PROVIDER: "semanticscholar" }), null);
  assert.deepEqual(Object.keys(PROVIDERS), ["brave"]);
});

test("the modes: OpenAlex alone needs no key and charges nothing; Brave brings OpenAlex with it, at Brave's price", () => {
  const free = searchProvider({ TRACELY_SEARCH_PROVIDER: "OpenAlex" });
  assert.equal(free.name, "openalex");
  assert.equal(free.microCentsPerQuery, 0);
  const brave = searchProvider({ TRACELY_SEARCH_PROVIDER: " Brave ", BRAVE_SEARCH_API_KEY: "k" });
  assert.equal(brave.name, "brave+openalex");
  assert.equal(brave.microCentsPerQuery, 500_000, "Brave's $5 per 1,000: half a cent a search");
  assert.equal(searchProvider({ TRACELY_SEARCH_PROVIDER: "brave", BRAVE_SEARCH_API_KEY: "k", TRACELY_SEARCH_PRICE_PER_1K_USD: "3" }).microCentsPerQuery, 300_000, "the plan's own price");
  assert.equal(searchProvider({ TRACELY_SEARCH_PROVIDER: "brave", BRAVE_SEARCH_API_KEY: "k", TRACELY_SEARCH_PRICE_PER_1K_USD: "nonsense" }).microCentsPerQuery, 500_000);
});

test("the query is the sentence without its citation, quote marks or brackets; only the query leaves", () => {
  assert.equal(searchQueryFor(CLAIM), "Most high school students in the United States sleep fewer than 8 hours on school nights .");
  assert.equal(searchQueryFor('The report said "half of teens" were tired [3] (Smith and Lee, 2019; WHO, n.d.).'), "The report said half of teens were tired .");
  assert.equal(searchQueryFor("x".repeat(900)).length, 350);
});

test("results worth reading: web pages, PDFs too, one per address, no videos, social posts or shops, at most six; each keeps who found it", () => {
  const got = candidateResults([
    { url: "https://www.cdc.gov/sleep/data-research/facts-stats/high-school-students.html", title: "Sleep and high school students", snippet: "About 7 in 10…", origin: "brave" },
    { url: "https://cdc.gov/sleep/data-research/facts-stats/high-school-students.html/", title: "dup" },
    { url: "https://www.youtube.com/watch?v=1", title: "video" },
    { url: "https://m.facebook.com/post", title: "post" },
    { url: "https://example.org/report.pdf", title: "pdf" },
    { url: "ftp://example.org/x", title: "ftp" },
    { url: "not a url", title: "junk" },
    ...Array.from({ length: 8 }, (_, i) => ({ url: `https://site${i}.org/a`, title: `S${i}` })),
  ]);
  assert.equal(got.length, 6);
  assert.equal(got[0].url, "https://www.cdc.gov/sleep/data-research/facts-stats/high-school-students.html");
  assert.equal(got[0].origin, "brave");
  assert.equal(got[1].url, "https://example.org/report.pdf", "a report's PDF is read since 2026-12-24");
  assert.ok(!got.some((r) => /youtube|facebook|ftp|dup/.test(r.url + r.title)));
});

// A fake web: Brave's answer, OpenAlex's answer, or a refusal from either.
function fakeWeb({ brave = [], openalex = [], braveStatus = 200, openalexStatus = 200 } = {}) {
  const seen = [];
  globalThis.fetch = async (url, init = {}) => {
    seen.push({ url: String(url), init });
    if (String(url).includes("search.brave.com")) return new Response(JSON.stringify({ web: { results: brave } }), { status: braveStatus });
    if (String(url).includes("api.openalex.org")) return new Response(JSON.stringify({ results: openalex }), { status: openalexStatus });
    return new Response("{}", { status: 404 });
  };
  return seen;
}
const work = (doi, title, abstract, extra = {}) => ({ doi: doi ? `https://doi.org/${doi}` : null, display_name: title, abstract_inverted_index: Object.fromEntries(abstract.split(" ").map((w, i) => [w, [i]])), publication_year: 2020, ...extra });

test("Brave: its request, and its results read into {url, title, snippet}", async () => {
  const seen = fakeWeb({ brave: [{ url: "https://a.org/x", title: "A <strong>page</strong>", description: "It &amp; says <b>so</b>." }] });
  const r = await PROVIDERS.brave.search("sleep teens", "bk", AbortSignal.timeout(2000));
  assert.deepEqual(r, [{ url: "https://a.org/x", title: "A page", snippet: "It & says so." }]);
  assert.match(seen[0].url, /^https:\/\/api\.search\.brave\.com\/res\/v1\/web\/search\?q=sleep%20teens&count=10&country=us/);
  assert.equal(seen[0].init.headers["X-Subscription-Token"], "bk");
  fakeWeb({ braveStatus: 429 });
  await assert.rejects(PROVIDERS.brave.search("q", "bk", AbortSignal.timeout(2000)), /brave answered 429/);
});

test("OpenAlex: only papers about the sentence, the best three, each by its DOI, with who is asking and the key when set", async () => {
  const seen = fakeWeb({ openalex: [
    work("10.1/sleep", "Insufficient sleep among high school students in the United States", "Most high school students sleep fewer than 8 hours on school nights according to national survey data"),
    work("10.1/fish", "Coral reef fish populations", "Reef fish populations declined in warming oceans"),
    work(null, "Teen sleep and school start times", "High school students sleep fewer hours on school nights", { open_access: { oa_url: "https://repo.edu/paper" } }),
    work(null, "Sleep in United States high school students: no copy", "students sleep fewer than 8 hours"),
    work("10.1/a", "High school students sleep hours United States", "students sleep fewer than 8 hours school nights"),
    work("10.1/b", "School nights sleep of United States high school students", "students sleep fewer than 8 hours"),
  ] });
  const r = await openAlexCandidates(searchQueryFor(CLAIM), CLAIM, { apiKey: "oak" });
  assert.equal(r.length, 3, "the best three");
  assert.ok(r.every((x) => x.origin === "openalex" && x.snippet === ""));
  assert.ok(!r.some((x) => /fish|no copy/i.test(x.title)), "off the sentence's subject, or nothing to read");
  assert.ok(r.some((x) => x.url === "https://doi.org/10.1/sleep"));
  assert.match(seen[0].url, /api\.openalex\.org\/works\?search=Most%20high%20school/);
  assert.match(seen[0].url, /&api_key=oak$/);
  assert.match(seen[0].init.headers["User-Agent"], /mailto:info@jointracely\.com/);
});

test("Brave and OpenAlex at once: all of Brave's, then OpenAlex's; Brave paid for only when it answered; it throws only when neither did", async () => {
  const brave = searchProvider({ TRACELY_SEARCH_PROVIDER: "brave", BRAVE_SEARCH_API_KEY: "bk" });
  const pages = Array.from({ length: 7 }, (_, i) => ({ url: `https://p${i}.org/`, title: `P${i}`, description: "" }));
  const paper = [work("10.1/sleep", "Sleep of high school students in the United States", "high school students sleep fewer than 8 hours on school nights", { type: "article" })];
  fakeWeb({ brave: pages, openalex: paper });
  let r = await brave.find(searchQueryFor(CLAIM), CLAIM);
  assert.deepEqual(r.results.map((x) => x.origin), ["brave", "brave", "brave", "brave", "brave", "brave", "brave", "openalex"]);
  assert.deepEqual([r.results[7].doi, r.results[7].venueType], ["10.1/sleep", "journal"], "a paper keeps its DOI and kind, so it counts as peer-reviewed");
  assert.equal(r.microCents, 500_000);
  assert.equal(r.searches, 2);
  fakeWeb({ braveStatus: 500, openalex: paper });
  r = await brave.find(searchQueryFor(CLAIM), CLAIM);
  assert.deepEqual(r.results.map((x) => x.origin), ["openalex"]);
  assert.equal(r.microCents, 0, "Brave failed: nothing charged");
  assert.equal(r.searches, 1);
  fakeWeb({ brave: pages, openalexStatus: 429 });
  r = await brave.find(searchQueryFor(CLAIM), CLAIM);
  assert.equal(r.results.length, 7);
  assert.equal(r.microCents, 500_000);
  fakeWeb({ braveStatus: 500, openalexStatus: 429 });
  await assert.rejects(brave.find(searchQueryFor(CLAIM), CLAIM));
  // OpenAlex alone, out of its daily budget: it throws, and OpenAI's search will run.
  await assert.rejects(searchProvider({ TRACELY_SEARCH_PROVIDER: "openalex" }).find(searchQueryFor(CLAIM), CLAIM));
});

/* ── cheapFirst, with a provider, a judge and OpenAI's search that are fakes ── */
const read = (url, stance, extra = {}) => ({ title: url, url, publisher: "x", snippet: "", stance, verified: true, ...(stance === "context" ? {} : { quote: "It says so." }), ...extra });
const provider = (results, price = 50_000) => ({ name: "fake", microCentsPerQuery: price, calls: 0,
  async find(q, claim) { this.calls++; this.q = q; this.claim = claim; if (results instanceof Error) throw results; return { results, microCents: price, searches: 1 }; } });
function harness({ results, verdicts, openai }) {
  const p = provider(results);
  const calls = { judge: 0, full: 0 };
  const run = cheapFirst({
    claim: CLAIM, model: "gpt-5.6-luna", provider: p,
    judge: async (merged) => { calls.judge++; return { sources: merged.map((s) => read(s.url, verdicts[s.url] ?? "context")), usage: { input: 5000, output: 400 }, enriched: 0, dropped: 0, retracted: 0, verified: {}, stages: { complete: 1, read: 2, judge: 3, trim: 0 }, reads: {}, pages: {} }; },
    full: async () => { calls.full++; if (openai instanceof Error) throw openai; return { sources: openai, model: "gpt-5.6-luna", usage: { input: 20_000, output: 2000 }, webSearchCalls: 1, webSearchActions: { search: 1 }, stages: { search: 9 } }; },
  });
  return { run, calls, p };
}

test("the cheaper search backs it: that is the answer, and OpenAI's search never runs", async () => {
  const { run, calls, p } = harness({ results: [{ url: "https://cdc.gov/a", title: "CDC" }, { url: "https://b.org/b", title: "B" }], verdicts: { "https://cdc.gov/a": "supports" }, openai: [] });
  const r = await run;
  assert.equal(calls.full, 0);
  assert.equal(r.via, "cheap");
  assert.equal(r.webSearchCalls, 0, "no web_search fee");
  assert.equal(r.providerSearches, 1);
  assert.equal(r.providerMicroCents, 50_000);
  assert.equal(r.model, "gpt-5.6-luna");
  assert.ok(r.sources.some((s) => s.stance === "supports" && s.verified === true));
  assert.equal(p.q, searchQueryFor(CLAIM), "the sentence without its citation");
  assert.equal(p.claim, CLAIM, "the sentence as written, for OpenAlex's relevance score");
  assert.ok(Number.isInteger(r.stages.cheap));
});

test("a cheap answer says which service found its backing source, for the log line", async () => {
  const p = provider([{ url: "https://p.org/a", title: "Page", origin: "brave" }, { url: "https://doi.org/10.1/sleep", title: "Paper", origin: "openalex" }]);
  const r = await cheapFirst({ claim: CLAIM, model: "gpt-5.6-luna", provider: p,
    judge: async (merged) => ({ sources: merged.map((s) => read(s.url, s.url.includes("doi.org") ? "supports" : "context")), usage: null, stages: {} }),
    full: async () => { throw new Error("not reached"); } });
  assert.equal(r.via, "cheap");
  assert.equal(r.cheapOrigin, "openalex");
});

test("strong sources first: with three or more, the unvetted are left unjudged; with fewer, they fill the pass", () => {
  const blog = (i) => ({ url: `https://blog${i}.example/post`, title: `Blog ${i}`, origin: "brave" });
  const cdc = { url: "https://www.cdc.gov/sleep", title: "CDC", origin: "brave" };
  const wapo = { url: "https://www.washingtonpost.com/x", title: "WaPo", origin: "brave" };
  const wiki = { url: "https://en.wikipedia.org/wiki/Sleep", title: "Wikipedia", origin: "brave" };
  const paper = { url: "https://doi.org/10.1/a", title: "Paper", origin: "openalex", doi: "10.1/a", venueType: "journal" };
  const book = { url: "https://doi.org/10.1/b", title: "Book", origin: "openalex", doi: "10.1/b", venueType: "book" };
  // Brave's order puts two blogs first; three strong ones are further down.
  let r = strongFirst([blog(1), blog(2), cdc, wiki, wapo, paper, book]);
  assert.deepEqual(r.picked.map((x) => x.title), ["CDC", "WaPo", "Paper"], "only the strong, in the services' order");
  assert.deepEqual([r.strong, r.weak], [3, 4]);
  // Only two strong: the rest fill the pass, the strong still first.
  r = strongFirst([blog(1), cdc, wiki, paper, blog(2)]);
  assert.deepEqual(r.picked.map((x) => x.title), ["CDC", "Paper", "Blog 1", "Wikipedia", "Blog 2"]);
  // None strong: the pass is the unvetted, up to the cap.
  r = strongFirst(Array.from({ length: 12 }, (_, i) => blog(i)));
  assert.equal(r.picked.length, 8);
  assert.equal(strongFirst([]).picked.length, 0);
});

test("in the pass: three strong candidates mean the blogs are never judged", async () => {
  const list = [
    { url: "https://blog1.example/a", title: "Blog", origin: "brave" },
    { url: "https://www.nih.gov/a", title: "NIH", origin: "brave" },
    { url: "https://www.reuters.com/b", title: "Reuters", origin: "brave" },
    { url: "https://blog2.example/c", title: "Blog 2", origin: "brave" },
    { url: "https://doi.org/10.1/d", title: "Paper", origin: "openalex", doi: "10.1/d", venueType: "journal" },
  ];
  let judged = null;
  const r = await cheapFirst({ claim: CLAIM, model: "gpt-5.6-luna", provider: provider(list),
    judge: async (merged) => { judged = merged.map((s) => s.url); return { sources: merged.map((s) => read(s.url, s.url.includes("nih") ? "supports" : "context")), usage: null, stages: {} }; },
    full: async () => { throw new Error("not reached"); } });
  assert.deepEqual(judged, ["https://www.nih.gov/a", "https://www.reuters.com/b", "https://doi.org/10.1/d"]);
  assert.deepEqual(r.cheapPicked, { strong: 3, weak: 2, judged: 3 });
});

test("up to eight are judged in the one pass", async () => {
  const many = Array.from({ length: 10 }, (_, i) => ({ url: `https://s${i}.org/`, title: `S${i}` }));
  let judged = 0;
  await cheapFirst({ claim: CLAIM, model: "gpt-5.6-luna", provider: provider(many),
    judge: async (merged) => { judged = merged.length; return { sources: merged.map((s) => read(s.url, "supports")), usage: null, stages: {} }; },
    full: async () => { throw new Error("not reached"); } });
  assert.equal(judged, 8);
});

test("none of the provider's snippets is kept: the judge sees the links alone, and a source's words are the page's own", async () => {
  const p = provider([{ url: "https://cdc.gov/a", title: "CDC", snippet: "Brave's own words about the page." }]);
  let given = null;
  await cheapFirst({ claim: CLAIM, model: "gpt-5.6-luna", provider: p,
    judge: async (merged) => { given = merged; return { sources: merged.map((s) => read(s.url, "supports")), usage: null, stages: {} }; },
    full: async () => { throw new Error("not reached"); } });
  assert.equal(given[0].snippet, "");
  assert.equal(given[0].stance, "context", "nothing backs it until the receipts say so");
});

test("nothing it found backs it: OpenAI's search runs as before, and a page that says otherwise is kept beside it", async () => {
  const { run, calls } = harness({
    results: [{ url: "https://a.org/1", title: "A" }, { url: "https://no.org/2", title: "No" }],
    verdicts: { "https://no.org/2": "refutes" },
    openai: [read("https://openai-found.org/x", "supports")],
  });
  const r = await run;
  assert.equal(calls.full, 1);
  assert.equal(r.via, "fallback");
  assert.equal(r.webSearchCalls, 1, "OpenAI's search, charged as before");
  assert.deepEqual(r.sources.map((s) => s.url), ["https://openai-found.org/x", "https://no.org/2"], "its backing source first, the refutation kept; the page on the topic dropped");
  assert.deepEqual(r.usage, { input: 25_000, output: 2400, cached: 0, cacheWrite: 0 }, "both passes' tokens");
  assert.equal(r.providerMicroCents, 50_000, "the cheaper search was still paid for");
});

test("the provider failed: OpenAI's search, and no provider fee", async () => {
  const { run, calls } = harness({ results: new Error("brave answered 503"), verdicts: {}, openai: [read("https://o.org/x", "context")] });
  const r = await run;
  assert.equal(calls.judge, 0);
  assert.equal(calls.full, 1);
  assert.equal(r.via, "fallback");
  assert.equal(r.providerSearches, 0);
  assert.equal(r.providerMicroCents, 0);
});

test("it found nothing worth reading: OpenAI's search, and the search it made is paid for", async () => {
  const { run, calls } = harness({ results: [{ url: "https://www.youtube.com/watch?v=1" }], verdicts: {}, openai: [read("https://o.org/x", "supports")] });
  const r = await run;
  assert.equal(calls.judge, 0, "nothing to read");
  assert.equal(r.via, "fallback");
  assert.equal(r.providerSearches, 1);
  assert.equal(r.providerMicroCents, 50_000);
});

test("OpenAI's search fails after the cheaper one: the error carries the cheaper pass's tokens and fee, so it is still charged", async () => {
  const boom = new Error("vendor down");
  Object.defineProperty(boom, "llm", { value: { model: "gpt-5.6-luna", usage: { input: 100, output: 10 }, webSearchCalls: 1 }, enumerable: false, configurable: true });
  const { run } = harness({ results: [{ url: "https://a.org/1", title: "A" }], verdicts: {}, openai: boom });
  await assert.rejects(run, (err) => {
    assert.equal(err, boom);
    assert.deepEqual(err.llm.usage, { input: 5100, output: 410, cached: 0, cacheWrite: 0 });
    assert.equal(err.llm.extraMicroCents, 50_000);
    assert.equal(err.llm.webSearchCalls, 1);
    return true;
  });
});

test("findSources: a correction search, or a server with no provider, never takes the cheaper path", async () => {
  // A provider that would fail the test if asked.
  const never = { name: "never", microCentsPerQuery: 1, search: async () => { throw new Error("must not be asked"); } };
  process.env.OPENAI_API_KEY = "sk-test";
  const bodies = [];
  globalThis.fetch = async (url, init) => {
    bodies.push(String(url));
    return new Response(JSON.stringify({ status: "completed", model: "gpt-5.6-luna", usage: { input_tokens: 10, output_tokens: 10 }, output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify({ sources: [] }) }] }] }), { status: 200 });
  };
  // A correction: OpenAI's search alone (it answers no sources: the usual 502).
  await assert.rejects(findSources({ claim: CLAIM, correction: "Most sleep less than 8 hours.", model: "gpt-5.6-luna", provider: never, enrich: false }), /No usable sources/);
  // No provider set (provider: null): the same.
  await assert.rejects(findSources({ claim: CLAIM, model: "gpt-5.6-luna", provider: null, enrich: false }), /No usable sources/);
  assert.ok(bodies.every((u) => /openai/.test(u)));
  // The mock never searches anything.
  const mock = await findSources({ claim: CLAIM, model: "gpt-5.6-luna", mock: true, provider: never });
  assert.ok(Array.isArray(mock.sources));
});

test("wiring: the route charges the provider's fee and no web_search fee for a cheap answer, logs which search answered, and keeps it out of the response", () => {
  const src = readFileSync(path.join(HERE, "..", "server.js"), "utf8");
  assert.match(src, /via, cheapOrigin, cheapPicked, provider: searchApi, providerSearches, providerMicroCents, \.\.\.result \} = answer;/, "out of the frozen response");
  assert.match(src, /webSearchCalls: via === "cheap" \? 0 : searchFee\(webSearchCalls\), extraMicroCents: providerMicroCents \?\? 0/);
  assert.match(src, /gate\.costVia = via \?\? "openai";/);
  assert.match(src, / via=\$\{via \?\? "openai"\}/);
  assert.match(src, /extraMicroCents: err\.llm\.extraMicroCents \?\? 0/, "a failed fallback still charges the cheaper pass");
  assert.match(src, /if \(\(route !== "\/api\/sources" && route !== "\/api\/sources\/stream"\) \|\| !searchProvider\(\)\) return base;/, "the reservation grows only with a provider set");
  const spend = readFileSync(path.join(HERE, "..", "lib", "spend.js"), "utf8");
  assert.match(spend, /costMicroCents\(model, usage, \{ webSearchCalls \}\) \+ Math\.max\(0, Math\.round\(Number\(extraMicroCents\) \|\| 0\)\)/);
});

/* ── the report the sentence cites (owner, 2026-10-30) ──
 * A lookup judged Grand View Research's Matcha Tea Market report for a
 * sentence citing its Matcha Market report. The cited organisation's own
 * pages are judged first, and its name stays in the query. */
const MATCHA = "The global matcha market will grow from $5.5 billion in 2026 to $8.9 billion in 2033 (Grand View Research, 2026).";
test("citedNames: organisations a sentence cites, never a surname, a pair of authors or an acronym", () => {
  assert.deepEqual(citedNames(MATCHA), ["Grand View Research"]);
  assert.deepEqual(citedNames("Teens sleep less than adults (Pew Research Center; Smith, 2020)."), ["Pew Research Center"]);
  assert.deepEqual(citedNames("According to the World Bank, 700 million people live in extreme poverty."), ["World Bank"]);
  assert.deepEqual(citedNames("Unemployment fell to 3.5% (Bureau of Labor Statistics, 2023)."), ["Bureau of Labor Statistics"]);
  assert.deepEqual(citedNames("The report said half of teens were tired (Smith and Lee, 2019; WHO, n.d.; Jones et al., 2021; Fitzgerald 45)."), []);
});

test("searchQueryFor keeps the cited organisation's name when it drops the citation", () => {
  assert.equal(searchQueryFor(MATCHA), "The global matcha market will grow from $5.5 billion in 2026 to $8.9 billion in 2033 Grand View Research .");
  assert.equal(searchQueryFor("Teens are tired (Smith and Lee, 2019)."), "Teens are tired .", "a surname still goes");
});

test("strongFirst: the cited organisation's pages go first and are never left unjudged, within the same eight", () => {
  const tea = { url: "https://www.grandviewresearch.com/industry-analysis/matcha-tea-market", title: "Matcha Tea Market Size Report, 2033", origin: "brave" };
  const all = { url: "https://www.grandviewresearch.com/industry-analysis/matcha-market", title: "Matcha Market Size Report, 2033", origin: "brave" };
  const strong = [
    { url: "https://www.cdc.gov/a", title: "CDC", origin: "brave" },
    { url: "https://www.nih.gov/b", title: "NIH", origin: "brave" },
    { url: "https://www.reuters.com/c", title: "Reuters", origin: "brave" },
  ];
  const blog = { url: "https://matchablog.example/post", title: "Matcha market news", origin: "brave" };
  // Three strong ones would leave every unvetted page unjudged; the cited publisher's are judged first anyway.
  let r = strongFirst([tea, ...strong, blog, all], 8, citedNames(MATCHA));
  assert.deepEqual(r.picked.map((x) => x.title), ["Matcha Tea Market Size Report, 2033", "Matcha Market Size Report, 2033", "CDC", "NIH", "Reuters"]);
  assert.deepEqual([r.strong, r.weak], [3, 3], "the log line's counts are as before");
  // No organisation cited: exactly as before.
  r = strongFirst([tea, ...strong, blog, all], 8, citedNames("The global matcha market will reach $8.9 billion in 2033."));
  assert.deepEqual(r.picked.map((x) => x.title), ["CDC", "NIH", "Reuters"]);
  assert.equal(strongFirst(Array.from({ length: 12 }, (_, i) => ({ url: `https://grandviewresearch.com/${i}`, title: `${i}` })), 8, ["Grand View Research"]).picked.length, 8, "never more than eight");
  // Matched by address, never by a title that only mentions the name.
  r = strongFirst([...strong, { url: "https://news.example/gvr", title: "Grand View Research says matcha is booming" }], 8, ["Grand View Research"]);
  assert.deepEqual(r.picked.map((x) => x.title), ["CDC", "NIH", "Reuters"]);
});

test("in the pass: a sentence citing Grand View Research has its pages judged first", async () => {
  const list = [
    { url: "https://www.cdc.gov/a", title: "CDC", origin: "brave" },
    { url: "https://www.nih.gov/b", title: "NIH", origin: "brave" },
    { url: "https://www.reuters.com/c", title: "Reuters", origin: "brave" },
    { url: "https://www.grandviewresearch.com/industry-analysis/matcha-market", title: "Matcha Market", origin: "brave" },
  ];
  let judged = null;
  const r = await cheapFirst({ claim: MATCHA, model: "gpt-5.6-luna", provider: provider(list),
    judge: async (merged) => { judged = merged.map((s) => s.url); return { sources: merged.map((s) => read(s.url, s.url.includes("grandviewresearch") ? "supports" : "context")), usage: null, stages: {} }; },
    full: async () => { throw new Error("not reached"); } });
  assert.equal(judged[0], "https://www.grandviewresearch.com/industry-analysis/matcha-market");
  assert.equal(r.via, "cheap");
});

/* ── a standard a sentence cites (owner, 2026-10-30) ──
 * A real ISO technical report Tracely could not find. Its number was dropped
 * with the citation, for holding a year, and what was left never said matcha.
 * And iso.org refuses the reader, so finding it would have proved nothing. */
const ISO_CLAIM = "Furthermore, the International Organization for Standardization (ISO) published an internationally agreed-upon definition based on plant source, cultivation, and processing methods (\u201cISO/TR 21380:2022\u201d).";
const ISO_PAGE = { title: "ISO/TR 21380:2022 - Matcha tea \u2014 Definition and characteristics", url: "https://www.iso.org/standard/80777.html", stance: "context", verified: false };

test("standardIds: the numbers of published standards, never a citation's author, year or page", () => {
  assert.deepEqual(standardIds(ISO_CLAIM), ["ISO/TR 21380:2022"]);
  assert.deepEqual(standardIds("It follows NIST SP 800-53 and RFC 9110 under ISO/IEC 27001:2022."), ["NIST SP 800-53", "RFC 9110", "ISO/IEC 27001:2022"]);
  assert.deepEqual(standardIds("Bags meet ASTM D6400 and toys EN 71-1 (IEEE Std 802.11)."), ["ASTM D6400", "EN 71-1", "IEEE Std 802.11"]);
  for (const s of ["Tea is popular (Smith, 2020).", "The WHO said so (WHO, 2023, p. 12).", "Half the class (ISO, 2022) agreed.", "It rose 12 percent in 2025."]) {
    assert.deepEqual(standardIds(s), [], s);
  }
});

test("searchQueryFor keeps a standard's number, first, where a long sentence's cut can't reach it", () => {
  assert.equal(searchQueryFor(ISO_CLAIM), "ISO/TR 21380:2022 Furthermore, the International Organization for Standardization (ISO) published an internationally agreed-upon definition based on plant source, cultivation, and processing methods .");
  const long = searchQueryFor(`${"word ".repeat(100)}(ISO 9001:2015).`);
  assert.ok(long.startsWith("ISO 9001:2015 word"), long.slice(0, 40));
  assert.equal(long.length, 350);
  assert.equal(searchQueryFor("It meets ASTM D6400, a real standard."), "It meets ASTM D6400, a real standard.", "already in the sentence: not repeated");
  assert.equal(searchQueryFor("Teens are tired (Smith and Lee, 2019)."), "Teens are tired .", "an ordinary citation still goes");
});

test("namesStandard: the title or the address carries the number, whatever its edition year", () => {
  const ids = standardIds(ISO_CLAIM);
  assert.equal(namesStandard(ISO_PAGE, ids), true);
  assert.equal(namesStandard({ title: "A summary", url: "https://genorma.com/en/standards/iso-tr-21380-2022" }, ids), true);
  assert.equal(namesStandard({ title: "ISO/TR 21380:2018" }, ids), true, "another edition of the same report");
  assert.equal(namesStandard({ title: "ISO/TR 21381:2022", url: "https://www.iso.org/standard/1.html" }, ids), false);
  assert.equal(namesStandard({ title: "Matcha tea" }, ids), false);
  assert.equal(namesStandard(ISO_PAGE, []), false);
});

test("strongFirst: the cited standard is judged first, and never left unjudged", () => {
  const strong = ["cdc.gov/a", "nih.gov/b", "reuters.com/c"].map((u) => ({ url: `https://www.${u}`, title: u }));
  const mirror = { url: "https://genorma.com/en/standards/iso-tr-21380-2022", title: "A summary" };
  const r = strongFirst([...strong, mirror], 8, [], standardIds(ISO_CLAIM));
  assert.equal(r.picked[0], mirror);
  assert.equal(r.picked.length, 4);
  assert.equal(strongFirst([...strong, mirror], 8).picked.length, 3, "no standard cited: exactly as before");
});

test("a lookup that found the cited standard but could not open it says nothing, instead of Unverified", () => {
  const topic = { title: "Tea", url: "https://x.example/tea", stance: "context", verified: true };
  const answer = { sources: [topic, ISO_PAGE], usage: { input: 5 } };
  const out = lookupAnswer(answer, { claim: ISO_CLAIM, lookup: true });
  assert.deepEqual(out.sources, [ISO_PAGE], "nothing read is left, which every client reads as unread: no flag");
  assert.deepEqual(out.usage, { input: 5 });
  // A source that decides it stands.
  for (const stance of ["supports", "refutes"]) {
    const decided = { sources: [{ ...topic, stance }, ISO_PAGE] };
    assert.equal(lookupAnswer(decided, { claim: ISO_CLAIM, lookup: true }), decided, stance);
  }
  // Only a lookup, and only that standard.
  assert.equal(lookupAnswer(answer, { claim: ISO_CLAIM, lookup: false }), answer, "the writer's own search keeps its list");
  assert.equal(lookupAnswer(answer, { claim: "Tea is popular (Smith, 2020).", lookup: true }), answer);
  const other = { sources: [topic, { ...ISO_PAGE, title: "Paywalled", url: "https://y.example/a" }] };
  assert.equal(lookupAnswer(other, { claim: ISO_CLAIM, lookup: true }), other, "an unread page that isn't the cited standard proves nothing");
});

test("cheapFirst: the cited standard found unread survives OpenAI's fallback; another unread page doesn't", async () => {
  const p = provider([{ url: ISO_PAGE.url, title: ISO_PAGE.title }, { url: "https://y.example/a", title: "Walled" }]);
  const r = await cheapFirst({ claim: ISO_CLAIM, model: "gpt-5.6-luna", provider: p,
    judge: async (merged) => ({ sources: merged.map((s) => ({ ...s, stance: "context", verified: false })), usage: null, stages: {} }),
    full: async () => ({ sources: [{ title: "Tea", url: "https://x.example/tea", stance: "context", verified: true }], model: "gpt-5.6-luna", usage: { input: 1, output: 1 }, webSearchCalls: 1, webSearchActions: {}, stages: {} }) });
  assert.equal(r.via, "fallback");
  assert.deepEqual(r.sources.map((s) => s.url), ["https://x.example/tea", ISO_PAGE.url]);
  assert.equal(p.q.startsWith("ISO/TR 21380:2022 "), true);
});

test("the route says when a search is a lookup", () => {
  assert.match(readFileSync(path.join(HERE, "..", "server.js"), "utf8"), /findSources\(\{ claim, correction, context, model: modelUsed, effort: level, mock: MOCK, onProgress, lookup: verify \}\)/);
});
