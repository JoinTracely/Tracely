/* A medical paper whose own page will not open for a server.
 *
 * PubMed, PubMed Central and many journals answer a server with a bot check,
 * and OpenAlex often has no abstract to fall back on: 11 of the 129 judged
 * sources nobody could read were PubMed's own pages (eval/goldset). NCBI, who
 * run both, hand the same text out through an API made for programs, free and
 * with no key: a PubMed Central article in full, a PubMed record's abstract.
 *
 * Asked only after the source could not be read the usual way, and only by
 * what names it for certain: its PMC id, PubMed id or DOI. NCBI already gets
 * those for a PubMed source (sourceEnrich.js; PRIVACY.md names it). Never the
 * title, and never a word of the writer's. Three requests a second are
 * allowed, so one that is refused is asked once more. */
import { doiOf } from "./sourceEnrich.js";

const EUTILS = "https://eutils.ncbi.nlm.nih.gov/entrez/eutils/";
export const EFETCH_PMC = `${EUTILS}efetch.fcgi?db=pmc&id=`;
export const EFETCH_PUBMED = `${EUTILS}efetch.fcgi?db=pubmed&retmode=xml&id=`;
export const ESEARCH_PUBMED = `${EUTILS}esearch.fcgi?db=pubmed&retmode=json&retmax=2&term=`;
const MAX_XML_CHARS = 3_000_000;
const ASK_AGAIN_MS = 450;

export const pmcidOf = (url) => /^https?:\/\/(?:www\.|pmc\.)?ncbi\.nlm\.nih\.gov\/(?:pmc\/)?articles\/(?:PMC)?(\d{3,9})(?:[/?#]|$)/i.exec(String(url ?? ""))?.[1] ?? "";
export const pmidOf = (url) => /^https?:\/\/(?:www\.)?(?:pubmed\.ncbi\.nlm\.nih\.gov|ncbi\.nlm\.nih\.gov\/pubmed)\/(\d{1,9})(?:[/?#]|$)/i.exec(String(url ?? ""))?.[1] ?? "";

/** A PubMed Central article's own words, without its reference list: { abstract, body }, still tagged. */
export function articleXml(xml) {
  const s = String(xml ?? "").slice(0, MAX_XML_CHARS);
  const between = (tag) => {
    const a = s.search(new RegExp(`<${tag}[\\s>]`));
    const b = a < 0 ? -1 : s.indexOf(`</${tag}>`, a);
    return a < 0 ? "" : s.slice(a, b < 0 ? s.length : b);
  };
  // A heading ends a sentence, as a paragraph does; a figure's id is not text.
  const plain = (x) => x.replace(/<object-id\b[^>]*>[^<]{0,200}<\/object-id>/g, "").replace(/<title>/g, "<p>").replace(/<\/title>/g, "</p>");
  return { abstract: plain(between("abstract")), body: plain(between("body")) };
}
/** One PubMed record: { abstract, doi, pmc, retracted }, the abstract still tagged. */
export function pubmedXml(xml) {
  const s = String(xml ?? "").slice(0, MAX_XML_CHARS);
  const own = s.split("<ReferenceList>")[0]; // the works it cites have ids too
  const id = (type) => new RegExp(`<ArticleId IdType="${type}">([^<]+)</ArticleId>`).exec(own)?.[1].trim() ?? "";
  return {
    abstract: [...own.matchAll(/<AbstractText\b[^>]*>([\s\S]*?)<\/AbstractText>/g)].map((m) => `<p>${m[1]}</p>`).join(" "),
    doi: id("doi").toLowerCase(),
    pmc: /^PMC(\d+)$/i.exec(id("pmc"))?.[1] ?? "",
    retracted: /<PublicationType\b[^>]*>Retracted Publication<\/PublicationType>/i.test(own),
  };
}

/** { abstract, body, retracted } for a source, whichever could be had, still
 *  tagged. `full(abstract)`: is the whole article wanted as well? Never throws. */
export async function openArticle(source, { fetchImpl = globalThis.fetch, signal = null, headers = {}, full = () => true } = {}) {
  const out = { abstract: "", body: "", retracted: false };
  const ask = async (url) => {
    for (let again = true; ; again = false) {
      const res = await fetchImpl(url, { signal, headers });
      if (res.ok) return res;
      if (!again || res.status !== 429) throw new Error(`HTTP ${res.status}`);
      await new Promise((r) => setTimeout(r, ASK_AGAIN_MS));
      signal?.throwIfAborted?.();
    }
  };
  try {
    let pmc = pmcidOf(source?.url);
    if (!pmc) {
      const doi = doiOf(source).toLowerCase();
      const pmid = pmidOf(source?.url) || (doi ? (await (await ask(ESEARCH_PUBMED + encodeURIComponent(`${doi}[doi]`))).json())?.esearchresult?.idlist?.[0] : "");
      if (!/^\d{1,9}$/.test(String(pmid ?? ""))) return out;
      const record = pubmedXml(await (await ask(EFETCH_PUBMED + pmid)).text());
      if (doi && record.doi && record.doi !== doi) return out; // another paper's record
      out.abstract = record.abstract;
      out.retracted = record.retracted;
      if (out.retracted || !record.pmc || !full(out.abstract)) return out;
      pmc = record.pmc;
    }
    const article = articleXml(await (await ask(EFETCH_PMC + pmc)).text());
    out.abstract ||= article.abstract;
    out.body = article.body;
  } catch { /* what there is */ }
  return out;
}
