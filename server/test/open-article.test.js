// A medical paper whose page answers a server with a bot check, read from NCBI's API (lib/openArticle.js),
// and a report that is only a PDF, both through the one reading step (sourceVerify.js gatherEvidence).
import { test } from "node:test";
import assert from "node:assert/strict";
import { articleXml, EFETCH_PMC, EFETCH_PUBMED, ESEARCH_PUBMED, openArticle, pmcidOf, pmidOf, pubmedXml } from "../lib/openArticle.js";
import { gatherEvidence, openAccessPdf } from "../lib/sourceVerify.js";
import { setHostResolver } from "../lib/citeMeta.js";

const CLAIM = "Fully remote workers are less likely to be promoted than colleagues who come in.";
const SAYS = "Managers were less likely to promote people who worked fully from home than colleagues who came in.";
const PMC_XML = `<pmc-articleset><article><front><abstract><p>We ran an experiment with 937 managers in the United Kingdom. ${SAYS}</p></abstract></front><body><sec><title>Results</title><p>${SAYS} The gap was widest for men and for women without children, and it shrank in teams where working from home was already common.</p></sec></body><back><ref-list><ref>A cited work that says something else.</ref></ref-list></back></article></pmc-articleset>`;
const record = ({ doi = "10.1000/abc", pmc = "", type = "Journal Article" } = {}) => `<PubmedArticle><AbstractText Label="RESULTS">${SAYS}</AbstractText><PublicationType UI="D1">${type}</PublicationType><ArticleIdList><ArticleId IdType="doi">${doi}</ArticleId>${pmc ? `<ArticleId IdType="pmc">${pmc}</ArticleId>` : ""}</ArticleIdList><ReferenceList><ArticleId IdType="pmc">PMC999</ArticleId></ReferenceList></PubmedArticle>`;
const web = (routes) => {
  const asked = [];
  const f = async (url) => {
    const u = String(url);
    asked.push(u);
    const hit = Object.entries(routes).find(([k]) => u.startsWith(k));
    const v = typeof hit?.[1] === "function" ? hit[1]() : hit?.[1];
    return v instanceof Response ? v : new Response(typeof v === "string" ? v : v ? JSON.stringify(v) : "", { status: v === undefined ? 404 : 200, headers: { "content-type": "text/html" } });
  };
  f.asked = asked;
  return f;
};

test("ids come from the library's own addresses only", () => {
  for (const u of ["https://pmc.ncbi.nlm.nih.gov/articles/PMC11095720/", "https://www.ncbi.nlm.nih.gov/pmc/articles/PMC11095720"]) assert.equal(pmcidOf(u), "11095720");
  assert.equal(pmidOf("https://pubmed.ncbi.nlm.nih.gov/21881561/"), "21881561");
  for (const u of ["https://example.org/articles/PMC11095720", "https://pubmed.ncbi.nlm.nih.gov.example.org/21881561/", "", null]) assert.equal(pmcidOf(u) + pmidOf(u), "");
});

test("an article's words are its abstract and body, never the works it cites", () => {
  const { abstract, body } = articleXml(PMC_XML);
  assert.ok(abstract.includes("937 managers") && body.includes("widest for men"));
  assert.ok(!/something else/.test(abstract + body));
  assert.deepEqual(pubmedXml(record({ pmc: "" })).pmc, "", "a cited work's id is not this one's");
});

test("a PubMed Central page that will not open is read from NCBI: the abstract and the article", async () => {
  const prev = setHostResolver(async () => [{ address: "93.184.216.34" }]);
  try {
    const f = web({ "https://pmc.ncbi": "<p>Checking your browser</p>", [EFETCH_PMC]: PMC_XML });
    const { evidence, reads } = await gatherEvidence([{ title: "WFH and careers", url: "https://pmc.ncbi.nlm.nih.gov/articles/PMC11095720/" }], CLAIM, { fetchImpl: f });
    assert.deepEqual(reads, { "abstract+page": 1 });
    assert.ok(evidence[0].passages.some((p) => p.text.includes(SAYS)));
    assert.ok(!f.asked.some((u) => /remote|promoted/i.test(decodeURIComponent(u))), "the writer's sentence goes nowhere");
  } finally { setHostResolver(prev); }
});

test("by DOI: the record has to be that DOI's, a retracted one is dropped, one refusal is asked again", async () => {
  const search = { esearchresult: { idlist: ["123"] } }, source = { title: "T", url: "https://doi.org/10.1000/ABC" };
  const ok = web({ [ESEARCH_PUBMED]: search, [EFETCH_PUBMED]: record({ pmc: "PMC77" }), [EFETCH_PMC]: PMC_XML });
  assert.ok((await openArticle(source, { fetchImpl: ok })).body.includes("widest for men"));
  assert.equal((await openArticle(source, { fetchImpl: ok, full: () => false })).body, "", "an abstract that settles it: no second read");
  assert.deepEqual(await openArticle(source, { fetchImpl: web({ [ESEARCH_PUBMED]: search, [EFETCH_PUBMED]: record({ doi: "10.1000/other" }) }) }), { abstract: "", body: "", retracted: false });
  assert.equal((await openArticle(source, { fetchImpl: web({ [ESEARCH_PUBMED]: search, [EFETCH_PUBMED]: record({ type: "Retracted Publication" }) }) })).retracted, true);
  let n = 0;
  const busy = web({ [ESEARCH_PUBMED]: () => (n++ ? search : new Response("", { status: 429 })), [EFETCH_PUBMED]: record() });
  assert.ok((await openArticle(source, { fetchImpl: busy })).abstract.includes(SAYS));
  const none = web({});
  assert.deepEqual(await openArticle({ title: "A page with no id", url: "https://example.org/x" }, { fetchImpl: none }), { abstract: "", body: "", retracted: false });
  assert.equal(none.asked.length, 0, "nothing certain to ask by: nothing is asked");
});

test("an article whose only free copy is a PDF names that copy", () => {
  assert.equal(openAccessPdf({ best_oa_location: { is_oa: true, landing_page_url: "https://r.example/1", pdf_url: "https://r.example/1.pdf" } }), "https://r.example/1.pdf");
  assert.equal(openAccessPdf({ open_access: { oa_url: "http://www.thelancet.com/article/S0140673620311806/pdf" } }), "http://www.thelancet.com/article/S0140673620311806/pdf");
  assert.equal(openAccessPdf({ best_oa_location: { is_oa: false, pdf_url: "https://r.example/1.pdf" }, open_access: { oa_url: "https://r.example/page" } }), "");
});
