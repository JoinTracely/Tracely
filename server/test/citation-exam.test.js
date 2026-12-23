/**
 * The citation exam: every saved citation, scored on every test run. Owner,
 * 2026-12-23: "how come more and more problems keep coming up?" Because each
 * fix was tried on the one example that prompted it. These run the real code
 * over all the measured data, offline and free, so a rule that helps one
 * citation and hides another fails here.
 *
 *   - "Find the cited work" on eval/citedwork/runs/2026-12-23-read.json: real
 *     and invented citations with the records the indexes returned, and what
 *     the live model said of each.
 *   - A doubt about the source and not the fact, on every line the live check
 *     would not call accurate (eval/citefit/runs/2026-12-23.json).
 *
 * The third part needs the network, so it is a script: whether a famous work
 * is found by a name and a year (eval/citedwork/names.mjs, free, a minute).
 * Raise a number here when a change improves it; lower one only with the
 * owner's yes.
 */
import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { doubtsOnlySource, applyCiteFit, citeFitCandidates } from "../lib/citeFit.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, "..", "..");
const EXT = [path.join(HERE, "..", "extension"), path.join(ROOT, "extension")].find((dir) => existsSync(path.join(dir, "background.js")));
const SRC = readFileSync(path.join(EXT, "content.js"), "utf8");
const read = (f) => JSON.parse(readFileSync(path.join(ROOT, "eval", ...f.split("/")), "utf8"));
const plain = (v) => JSON.parse(JSON.stringify(v));
function slice(from, to) {
  const a = SRC.indexOf(from);
  const b = SRC.indexOf(to, a);
  assert.ok(a > 0 && b > a, `content.js: could not find ${from} .. ${to}`);
  return SRC.slice(a, b);
}
const ctx = vm.createContext({ FEATURES: { citedCheck: true }, citedFailureNote: () => "failed", offlineError: () => false, setTimeout: (fn) => { fn(); } });
vm.runInContext([
  slice("  const LOOKS_AHEAD = ", "  // Said plainly when the record"),
  slice("  const shortTitle = ", "  // TEST ANCHOR (server/test/ext-*) — do not rename or re-indent the next line.\n  function esc("),
  slice("  function citedWorkSource(", "  // The marker and the reference entry for a record."),
  slice("  async function lookupCitedWork(", "  /* ── widget chrome (shared shadow-DOM shell)"),
  ";globalThis.X = { lookupCitedWork, citedAuthorCount };",
].join("\n"), ctx);

async function offered(item) {
  const t = (s) => s.replace(/\s+/g, " ").trim(); // a catalogue title can carry a line break; the card's never does
  ctx.api = async (route, body) => (route === "/api/compare-source"
    ? { resolved: true, matches: item.works }
    : { works: body.works.map((w) => { const r = item.works.find((x) => t(x.title) === w.title && x.year === w.year); return { id: w.id, fit: r.fit, reason: "", read: r.read, ...(r.read === "backs" || r.read === "contradicts" ? { quote: "Its own words.", readFrom: "abstract" } : {}) }; }) });
  const r = await ctx.X.lookupCitedWork({ citedRef: item.citation, thin: false, display: item.citation.slice(1, -1), sentence: item.sentence, raw: item.citation, citedYear: (item.citation.match(/\d{4}/) ?? [null])[0] });
  return plain(r.matches).map((m) => item.works.find((w) => t(w.title) === m.title && w.year === m.year));
}

test("exam: the cited work stays offered, and other works by the same people don't", async () => {
  const { items } = read("citedwork/runs/2026-12-23-read.json");
  const real = items.filter((r) => r.label === "real" && r.works.some((w) => w.own));
  assert.equal(real.length, 29);
  const lost = [];
  const others = [];
  for (const r of items) {
    const got = await offered(r);
    if (r.label === "fabricated") { assert.deepEqual(got, [], `${r.citation} is invented: nothing to offer`); continue; }
    if (r.works.some((w) => w.own) && !got.some((w) => w.own)) lost.push(r.citation);
    others.push(...got.filter((w) => !w.own).map((w) => `${r.citation}: ${w.title}`));
  }
  assert.ok(real.length - lost.length >= 26, `the cited work is offered for ${real.length - lost.length} of 29; lost: ${lost.join("; ")}`);
  assert.ok(others.length <= 9, `${others.length} other works offered:\n${others.join("\n")}`);
});

test("exam: a doubt about who is cited is told from a doubt about the fact, on every measured line", () => {
  const { results } = read("citefit/runs/2026-12-23.json");
  const doubted = Object.entries(results).filter(([, r]) => r.verdict === "false" || r.verdict === "questionable");
  assert.equal(doubted.length, 12);
  assert.deepEqual(doubted.filter(([, r]) => doubtsOnlySource(r.explanation)).map(([id]) => id).sort(), ["b24", "b25", "b26", "b28", "b29"], "the five wrong sources, none of the seven wrong or shaky claims");
});

test("a true fact with the wrong source is 'Wrong source cited', a wrong one stays wrong", () => {
  const wrong = [{ id: "s", fit: "wrong", source: "a physiology study", explanation: "Orwell wrote novels and essays, not physiology." }];
  const one = (verdict, explanation, fits = wrong) => applyCiteFit([{ id: "s", verdict, explanation, revision: "", confidence: "medium" }], fits)[0].verdict;
  // The owner's test essay, live, 2026-12-23, three wordings of the same doubt.
  for (const said of [
    "The energy claim is broadly correct; the attribution to Orwell (1949) is not a valid scientific source.",
    "The estimate is plausible, but the cited attribution does not establish its scientific basis.",
    "The figure is broadly accurate, but the specific Orwell attribution cannot be verified as support.",
  ]) {
    assert.equal(one("questionable", said), "wrong_source", said);
    assert.equal(citeFitCandidates([{ id: "s", text: "The brain uses about 20 percent of the body's energy (Orwell, 1949)." }], [{ id: "s", verdict: "questionable", explanation: said }]).length, 1, "a whole-essay check asks about it too");
    assert.equal(one("questionable", said, [{ id: "s", fit: "unsure", source: "", explanation: "" }]), "questionable", "only beside the source check's own \"wrong\"");
  }
  for (const [verdict, said] of [
    ["false", "People use virtually all of their brain; the 10 percent claim is a myth."],
    ["false", "The figure is not accurate; the cited source gives 12 percent."],
    ["false", "This is inaccurate: the cited agency reports 20 percent."],
    ["questionable", "The cited study and its precise twofold finding cannot be verified from established research records."],
  ]) {
    assert.equal(one(verdict, said), verdict, said);
    assert.deepEqual(citeFitCandidates([{ id: "s", text: "People use 10 percent of their brains (Orwell, 1949)." }], [{ id: "s", verdict, explanation: said }]), [], "and is not asked about");
  }
});

test("how many authors a citation names, and 0 when its words can't say", () => {
  const n = ctx.X.citedAuthorCount;
  for (const [cite, want] of [
    ["(Kruger & Dunning, 1999)", 2], ["(Watson and Crick, 1953)", 2], ["Kahneman and Tversky", 2], ["(de la Cruz and O’Neil 14)", 2],
    ["(Milgram, 1963)", 1], ["(Milgram, 1963, p. 372)", 1], ["(Twenge, 2017a)", 1], ["(van der Berg, 2001)", 1],
    ["(Roediger et al., 2006)", 3], ["(Smith, Jones, & Lee, 2014)", 3],
    ["(Dickson, Henry Newton, 24)", 0], ["(Centers for Disease Control and Prevention, 2020)", 0], ["(“Silent Spring”)", 0], ["(Kruger, 1999; Lee, 2020)", 0], ["(1979)", 0], ["", 0],
  ]) assert.equal(n(cite), want, cite);
});

test("beside the work itself, the same people's others go; one with a quote, or with nothing better beside it, stays", async () => {
  const w = (title, authors, year, venueType, read, over = {}) => ({ title, authors, year, venue: "", venueType, fit: "is", read, own: false, ...over });
  const two = ["Henry L. Roediger", "Jeffrey D. Karpicke"];
  const titles = async (citation, works) => (await offered({ citation, sentence: `Being tested helps students remember ${citation}.`, works })).map((x) => x.title);
  // The owner's test essay, live: one paper and two catalogue entries for talks.
  assert.deepEqual(await titles("(Roediger & Karpicke, 2006)", [
    w("Test-Enhanced Learning", two, 2006, "journal", "backs"),
    w("Repeated retrieval during learning", two, 2006, "web", "unread"),
    w("Testing enhances recollection", [...two, "Kathleen McDermott"], 2006, "web", "unread"),
  ]), ["Test-Enhanced Learning"]);
  assert.deepEqual(await titles("(Walker, 2017)", [
    w("Sleep and Human Aging", ["Bryce Mander", "Joseph Winer", "Matthew Walker"], 2017, "journal", "unread"),
    w("Why We Sleep", ["Matthew Walker"], 2017, "book", "unread"),
  ]), ["Why We Sleep"], "one name cited, so not a paper by three");
  assert.deepEqual(await titles("(Zinn, 1980)", [
    w("A People's History of the United States", ["Howard Zinn", "Mike Konopacki", "Paul Buhle"], 1980, "book", "unread"),
    w("Postwar America", ["Howard Zinn"], 1980, "book", "unread"),
  ]), ["A People's History of the United States", "Postwar America"], "a library lists a book's illustrators too");
  assert.deepEqual(await titles("(Hopcroft & Ullman, 1979)", [
    w("Introduction to Automata Theory", ["John Hopcroft", "Rajeev Motwani", "Jeffrey Ullman"], 2001, "book", "unread"),
  ]), ["Introduction to Automata Theory"], "the catalogue has three authors and nothing fits better: still offered");
  assert.deepEqual(await titles("(Thaler & Sunstein, 2008)", [
    w("Exploiting the Shame Meter", ["Richard Thaler", "Cass Sunstein"], 2008, "journal", "backs"),
    w("Nudge", ["Richard Thaler", "Cass Sunstein"], 2008, "book", "unread"),
  ]), ["Exploiting the Shame Meter", "Nudge"], "a book can't be read online: a quote from their article does not hide it");
});
