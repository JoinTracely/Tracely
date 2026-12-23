/* Only sources that BACK the sentence are offered (content.js
 * backingSources), and the source search is told what "supports" means
 * (factcheck.js SOURCES_SYSTEM). Owner, 2026-10-04: "Find sources" offered
 * Ord & Davies (2022) — a paper on youth work and austerity cuts — for a
 * sentence about youth leadership it never discusses. "From now on dont
 * recommend me sources that do not align."
 *
 * Receipts (extension 2.21.25, server of 2026-10-07): a source is backing
 * only when the server READ it — `verified` — and a backing source shows the
 * words from it that back the sentence (`quote`) and where it read them
 * (`readFrom`). A source the server could not read (`verified: false`) is
 * never backing: it sits under a collapsed "Couldn't read these — check them
 * yourself" with Open only, never Cite in doc or Copy cite. An older server
 * (no `verified` field) behaves exactly as before. */
import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { sliceBetween } from "./helpers/anchors.js";
import { findSources } from "../lib/factcheck.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SRC = readFileSync(path.join(HERE, "..", "..", "extension", "content.js"), "utf8");
const FACTCHECK = readFileSync(path.join(HERE, "..", "lib", "factcheck.js"), "utf8");

function load() {
  return vm.runInContext(`const CHECK_INTERVAL_MS = 10000; function hashText(s) { return s; }
    ${sliceBetween(SRC, "  // Bibliography block", "  function wireChrome(")}
    ({ backingSources, citedNoteFor, UNBACKED_NOTE, RECEIPT_COPY, sourceSaysHtml, unreadSourcesHtml, claimIsWrong, citableHere, DISAGREE_COPY })`, vm.createContext({ URL }));
}
const X = load();
const urls = (list) => Array.from(list, (s) => s.url);

const ORD = { title: "Young people, youth work & the 'levelling up' policy agenda", url: "https://doi.org/10.1177/02690942221098971", stance: "context" };
const BACKS = { title: "A survey of youth participation", url: "https://example.org/a", stance: "supports" };
const AGAINST = { title: "The Great Wall is not visible from orbit", url: "https://example.org/b", stance: "refutes" };
const PASTED = { title: "A page the writer pasted", url: "https://example.org/c" };
const READ = { title: "GOV.UK", url: "https://example.org/r", stance: "supports", verified: true, readFrom: "page", quote: "spending on youth facilities fell by 73%" };
const UNREAD = { title: "Walled journal", url: "https://example.org/w", publisher: "Walled Press", stance: "context", verified: false };

// ── an older server: no `verified` on any source — today's behaviour ──────

test("a source only on the topic is not offered; one that backs the sentence is", () => {
  const r = X.backingSources([ORD, BACKS], "needs_citation");
  assert.deepEqual(urls(r.list), [BACKS.url]);
  assert.equal(r.unbacked, 1);
  assert.deepEqual(Array.from(r.unread), []);
});

test("a refuting source is offered only for a sentence flagged wrong (it backs the correction)", () => {
  assert.equal(X.backingSources([AGAINST], "false").list.length, 1);
  assert.equal(X.backingSources([AGAINST], "incoherent").list.length, 1);
  assert.equal(X.backingSources([AGAINST], "needs_citation").list.length, 0, "never offered to cite for the sentence it contradicts");
  assert.equal(X.backingSources([AGAINST], "accurate").list.length, 0, "an evidence suggestion only ever offers support");
});

test("a source the writer pasted is theirs (no stance, or /api/cite-url's 'manual'), and junk input is safe", () => {
  assert.equal(X.backingSources([PASTED], "needs_citation").list.length, 1);
  assert.equal(X.backingSources([{ ...PASTED, stance: "manual" }], "needs_citation").list.length, 1, "a reload no longer drops a pasted source");
  assert.deepEqual(Array.from(X.backingSources(undefined, "false").list), []);
  assert.equal(X.backingSources([null, ORD], "false").unbacked, 2);
});

test("nothing backs it: 'No source online says this', never how the search went (2026-12-17)", () => {
  // Owner, 2026-12-17: "instead of saying nothing backs this as written, say not found on internet, fix claim or delete claim. Make it seem like tracely is right, not that tracely failed searching", and of "Couldn't read these": "people dont need to know that".
  assert.equal(X.UNBACKED_NOTE(1), "No source online says this.");
  assert.equal(X.UNBACKED_NOTE(3), X.UNBACKED_NOTE(1), "no count of pages");
  assert.doesNotMatch(X.UNBACKED_NOTE(2), /couldn't|found \d|search|fabricat|fake|invented/i);
});

// ── a server with receipts ────────────────────────────────────────────────

test("an unverified source is NEVER backing, whatever stance it carries — it goes to `unread`", () => {
  for (const verdict of ["needs_citation", "false", "questionable", "incoherent"]) {
    for (const stance of ["supports", "refutes", "context", undefined, "manual"]) {
      const s = { title: "t", url: `https://example.org/${stance}`, stance, verified: false };
      const r = X.backingSources([s], verdict);
      assert.equal(r.list.length, 0, `${verdict}/${stance}: offered to cite unread`);
      assert.deepEqual(urls(r.unread), [s.url]);
      assert.equal(r.unbacked, 0, "unread is not 'on the topic but says something else' — nothing read it");
    }
  }
});

test("read and backing is offered; read and only on the topic is counted; unread is set apart", () => {
  const r = X.backingSources([READ, { ...ORD, verified: true, readFrom: "abstract" }, UNREAD], "needs_citation");
  assert.deepEqual(urls(r.list), [READ.url]);
  assert.equal(r.unbacked, 1);
  assert.deepEqual(urls(r.unread), [UNREAD.url]);
});

test("the mock server's answer (two read and quoted, one unread) for a sentence flagged false", async () => {
  const { sources } = await findSources({ claim: "The Great Wall is visible from space.", model: "gpt-5.6-luna", mock: true });
  const r = X.backingSources(sources, "false");
  assert.equal(r.list.length, 2);
  assert.ok(Array.from(r.list).every((s) => s.verified === true && s.quote));
  assert.equal(r.unread.length, 1);
  assert.equal(X.backingSources(sources, "needs_citation").list.length, 0, "refuting sources are never offered for a sentence that is only uncited");
});

test("the receipt: 'The source says: “…”' and where it was read; an older server's snippet otherwise", () => {
  const h = X.sourceSaysHtml(READ);
  assert.match(h, /<div class="src-says">The source says: “spending on youth facilities fell by 73%”<\/div>/);
  assert.match(h, /<div class="src-from">from the page<\/div>/);
  assert.match(X.sourceSaysHtml({ ...READ, readFrom: "abstract" }), /from the abstract/);
  assert.equal(X.sourceSaysHtml({ snippet: "the search's paraphrase" }), `<div class="src-snip">the search's paraphrase</div>`);
  assert.equal(X.sourceSaysHtml({}), "");
  assert.doesNotMatch(X.sourceSaysHtml({ quote: "<img src=x onerror=alert(1)> rose", readFrom: "page" }), /<img/, "escaped");
});

test("the unread sources are not listed, and none is ever offered to cite (2026-12-17)", () => {
  // Until 2.21.97 they sat under "Couldn't read these — check them yourself", which read as an error.
  assert.equal(X.unreadSourcesHtml("h1", [UNREAD], false), "");
  assert.equal(X.unreadSourcesHtml("h1", [UNREAD], true), "");
  assert.equal(X.RECEIPT_COPY.unreadOnly(2), "No source online says this.", "only unread pages: not found online, like nothing at all");
  assert.equal(X.backingSources([UNREAD], "needs_citation").list.length, 0, "still never backing");
});

// ── wiring ────────────────────────────────────────────────────────────────

// Owner's essay, 2026-12-23: "(Kiger)" named no work, and the search for the
// sentence found Patrick J. Kiger's own article under "a reader can't tell which work you mean".
const KIGER = { title: "How the Horrific Tragedy Led to Workplace Safety Laws", url: "https://www.history.com/articles/a", authors: ["Patrick J. Kiger"], year: 2019, stance: "supports", verified: true, quote: "500 people were working in Triangle's factory" };
const GOV = { title: "The Triangle fire", url: "https://www.osha.gov/triangle", authors: [], groupAuthor: "OSHA", kind: "institutional", year: 2011, stance: "supports", verified: true, quote: "some 500 workers" };

test("a source by the person the sentence cites goes first, whatever its tier", () => {
  const said = "About 500 people were working there that afternoon (Kiger).";
  assert.deepEqual(urls(X.backingSources([KIGER, GOV], "needs_citation").list), [GOV.url, KIGER.url], "without a name, the more citable first");
  assert.deepEqual(urls(X.backingSources([GOV, KIGER], "needs_citation", said).list), [KIGER.url, GOV.url]);
  assert.deepEqual(urls(X.backingSources([{ ...KIGER, stance: "context" }, GOV], "needs_citation", said).list), [GOV.url], "it still has to back the sentence");
  assert.deepEqual(urls(X.backingSources([KIGER, GOV], "needs_citation", "About 500 people (the day shift) were there.").list), [GOV.url, KIGER.url], "a bracket that cites nobody changes nothing");
});

test("the card says when a source it found is by the person cited, and not when the year rules it out", () => {
  const c = (over = {}) => ({ resolved: false, matches: [], note: "only a name", plan: { author: "Kiger", ...over } });
  assert.match(X.citedNoteFor(c(), [GOV, KIGER]), /is by Patrick J\. Kiger, so it may be the work you cited\.$/);
  assert.equal(X.citedNoteFor(c(), [GOV]), "only a name");
  assert.equal(X.citedNoteFor(c(), undefined), "only a name", "still searching");
  assert.equal(X.citedNoteFor(c({ citedYear: "2004" }), [KIGER]), "only a name", "(Kiger, 2004) is not a 2019 article");
  assert.match(X.citedNoteFor(c({ citedYear: "2019" }), [KIGER]), /Kiger/);
  assert.equal(X.citedNoteFor({ ...c(), plan: {} }, [KIGER]), "only a name", "a citation with a title names its own work");
  assert.equal(X.citedNoteFor({ ...c(), resolved: true }, [KIGER]), "");
  assert.equal(X.citedNoteFor(undefined, [KIGER]), "");
});

test("wired: every search result and every saved list goes through it, in both modes", () => {
  // `verdict`: the sentence's, or what its lookup made it (lookedUp), so a refuted claim keeps its refuting sources.
  assert.equal((SRC.match(/const \{ list, unbacked, unread, partial \} = backingSources\(data\.sources, verdict, seg\.text\);\n\s+sourcesMap\.set\(hash, \{ loading: false, list, unbacked, unread, partial, copiedUrl: null \}\);/g) || []).length, 2);
  assert.equal((SRC.match(/let verdict = f\?\.verdict;\n\s+if \(lookup && cache\.has\(hash\)\) \{\n\s+const next = lookedUp\(cache\.get\(hash\), lookupOutcome\(data\.sources\), data\.sources\);/g) || []).length, 2, "both modes");
  assert.match(SRC, /list: backingSources\(st\.list, cache\.get\(h\)\?\.verdict\)\.list, unread: backingSources\(st\.unread, cache\.get\(h\)\?\.verdict\)\.unread/, "lists saved by an older build are filtered too");
  assert.match(SRC, /\.map\(\(\[h, st\]\) => \[h, \{ list: \(st\.list \?\? \[\]\)\.slice\(0, 5\), unread: \(st\.unread \?\? \[\]\)\.slice\(0, 5\), partial: st\.partial \?\? null, citedUrl/, "and the unread ones are saved beside them, and a partial source");
  assert.equal((SRC.match(/\} else if \(cache\.get\(seg\.hash\)\?\.verdict === "unverified" \|\| notFoundHere\(st\)\) \{/g) || []).length, 2, "both panels: not found online");
  assert.match(SRC, /if \(f\?\.verdict === "unverified" \|\| list\.length === 0\) \{\n\s+put\(dmHead\(MARK_COLORS\[f\?\.verdict\] \?\? MARK_COLORS\.questionable, notFoundHead\(f, seg\.text\), null, \{ look: "absent" \}\), noteEl\(\)\);/, "the Docs card");
});

test("wired: both panels show the receipt on every listed source and the unread ones apart; the cite buttons are only on the list", () => {
  assert.equal((SRC.match(/\$\{sourceSaysHtml\(src\)\}/g) || []).length, 2, "both panels' source rows");
  assert.equal((SRC.match(/\.join\(""\) \+ unreadSourcesHtml\(seg\.hash, st\.unread, st\.unreadOpen\) \+ `<\/div>`;/g) || []).length, 2);
  assert.equal((SRC.match(/for \(const btn of shadow\.querySelectorAll\("\[data-unread-toggle\]"\)\)/g) || []).length, 2, "the toggle works in both modes");
  // The cite and copy handlers index st.list only — never the unread list.
  assert.equal((SRC.match(/const src = st\?\.list\?\.\[Number\(btn\.dataset\.i\)\];/g) || []).length, 2);
  assert.doesNotMatch(SRC, /st\.unread\?*\.\[/, "nothing indexes into the unread list to cite it");
});

test("wired: the Docs hover card puts the receipt in each source row, and lists no unread ones (2026-12-17)", () => {
  const row = sliceBetween(SRC, "    function dmRow(src, selected, onSelect) {", "    function dmUnread(");
  assert.match(row, /if \(src\.quote\) \{/);
  assert.match(row, /`\$\{RECEIPT_COPY\.says\} “\$\{src\.quote\}”`/);
  assert.match(row, /RECEIPT_COPY\.from\[src\.readFrom\]/);
  const unread = sliceBetween(SRC, "    function dmUnread(", "    function dmStyles(");
  assert.doesNotMatch(unread, /docCite|copyCite|formatCitation|clipboard|dmBtn/, "nothing at all");
  assert.match(SRC, /const unreadBlock = unreadEl\(\);\n\s+if \(unreadBlock\) scroll\.appendChild\(unreadBlock\);/, "under the results");
  assert.equal((SRC.match(/const unreadBlock = unreadEl\(\);/g) || []).length, 1, "nothing found: not found online, with no unread list (2026-12-17)");
  assert.match(SRC, /function dmUnread\([^)]*\) \{\s*return null;/, "and the list itself is gone");
});

test("the search is told what 'supports' means", () => {
  assert.match(FACTCHECK, /"supports" only when the result itself states the claim's point — the same subject, direction and figures; a source on the same topic that makes a different point is "context", however relevant\. When unsure, "context"\./);
  assert.match(FACTCHECK, /"snippet": one sentence \(max 30 words\) saying what the source itself states — never the claim's words unless the source uses them\./);
});

// ── a wrong sentence's refuting sources are shown, never cited for it ─────
// Owner, 2026-10-18, on "…findings demonstrate that replacing all classroom
// teachers with AI systems would produce better academic outcomes for every
// student" (flagged "Doesn't make sense"): "the sources it found say that it
// refutes this, so why would we cite it in the doc?" Cite in doc cites the
// sentence as written, so a refuting source keeps its receipt and its Open
// link, and loses Cite in doc and Copy cite, in every surface.

test("a refuting source is never citable for the sentence it contradicts; the card says why and points to the fix", () => {
  assert.equal(X.claimIsWrong("false"), true);
  assert.equal(X.claimIsWrong("incoherent"), true);
  for (const v of ["questionable", "needs_citation", "wrong_source", "accurate", undefined]) assert.equal(X.claimIsWrong(v), false, String(v));
  assert.equal(X.citableHere(AGAINST), false);
  for (const s of [BACKS, PASTED, { ...PASTED, stance: "manual" }, READ]) assert.equal(X.citableHere(s), true, s.title);
  assert.equal(X.DISAGREE_COPY.find, "See what sources say", "a wrong sentence's button does not promise something to cite");
  assert.equal(X.DISAGREE_COPY.title, "Sources that disagree with your sentence", "its title says it: the line under it went (owner, 2026-12-21)");
  assert.equal(X.DISAGREE_COPY.fix, undefined);
});

test("every surface hides Cite in doc and Copy cite on a refuting source, and a wrong sentence has no search button", () => {
  const count = (needle) => SRC.split(needle).length - 1;
  // The Docs panel and the field panel draw a source's actions only when it is citable.
  assert.equal(count('${citableHere(src) ? `<div class="src-actions">'), 2, "both panels gate their source actions");
  // Owner, 2026-12-21: one button, "Fix it". The "See what sources say" beside it went.
  assert.equal(count('${claimIsWrong(f.verdict) ? "" : `<button class="act" data-sources="${seg.hash}">Find a source</button>`}'), 2, "both panels");
  // The Docs hover card: a refuting source's primary is the fix (or Open), never Cite in doc.
  assert.equal(count("primary = dmBtn(f?.revision ? POP_COPY.suggestFix : POP_COPY.openArticle, true);"), 1);
  assert.equal(count("if (src && !citable) {"), 1);
  assert.equal(count("const named = citable && !replace ? nameTheSource(seg.text, src, style) : null;"), 1, "nor is a refuting source named in the sentence");
  assert.equal(count("const row = !fitted && (!wrong || hasRevision) ? [action] : [];"), 1, "the hover card: Fix it, or paintBetter's one button");
});
