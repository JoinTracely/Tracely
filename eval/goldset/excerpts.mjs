// Which passages the source judge is shown (server/lib/sourceVerify.js
// selectExcerpts), measured on the 310 judged extension sources. Free: no
// model is called. It reads each source as a search does, from one saved copy
// of every page, so two versions of the code are compared on the same text.
//
//   node eval/goldset/excerpts.mjs                        # this checkout
//   node eval/goldset/excerpts.mjs --base <other server/>  # and what it changes
//   ... --detail                                          # list every source gained or lost
//
// The question: is the text that decides the source in what the judge is
// shown? Two lists of deciding text:
//   quotes  the words a recorded judge run (runs/*-verify-*-on-*.json) quoted
//           for a "backs" or "contradicts" that the three judges agree with.
//           They were quoted FROM excerpts, so they start near 100%: this is
//           the list that says what a change LOSES.
//   missed  the sentence on the page that decides a good source luna turned
//           down on 2026-10-30 and never saw (read by hand, 2026-12-23). This
//           is the list a change GAINS on, and the one the fixes were made from.
//
// Pages are kept in out/goldset/pages/ (gitignored: they are other people's
// text). The first run fetches them, about a minute; a page is never asked for twice.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, "..", "..");
const PAGES = join(REPO, "out", "goldset", "pages");
const arg = (name) => { const i = process.argv.indexOf(name); return i < 0 ? null : process.argv[i + 1]; };
const detail = process.argv.includes("--detail");
const SETS = ["1007", "1009"];
const load = (p) => JSON.parse(readFileSync(join(HERE, p), "utf8"));
const judged = Object.fromEntries(SETS.map((s) => [s, load(`judged/2026-10-${s.slice(2)}-extension-prod.json`).items]));

const MISSED = {
  "1007|ex-03-c3-3": /flood of popular prints and pamphlets/,
  "1009|ex-04-c4-1": /566 million to 565 million/,
  "1007|ex-05-c4-4": /greatest risk of poor mental health/,
  "1007|ex-06-c1-3": /anonymously in three volumes/,
  "1009|ex-02-c1-5": /17 percent from the work-at-home group/,
  "1009|ex-07-c1-2": /1[·.]27 million (?:deaths|\()/,
};

// The writer's text around each claim, as /api/sources cuts it (claimWindow).
const essays = readdirSync(join(REPO, "eval", "essays")).filter((f) => f.endsWith(".txt")).map((f) => readFileSync(join(REPO, "eval", "essays", f), "utf8"));
const flat = (t) => t.replace(/\s+/g, " ");
const essayOf = (claim) => essays.find((t) => flat(t).includes(flat(claim))) ?? "";

/* Every answer, saved the first time. A failure is saved too, so a page that
 * was down for one version is down for both. */
mkdirSync(PAGES, { recursive: true });
const asking = new Map();
async function savedFetch(url) {
  const href = String(url);
  const file = join(PAGES, `${createHash("sha256").update(href).digest("hex").slice(0, 32)}.json`);
  const old = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : null;
  if (!old || (old.body === "" && /pdf/i.test(old.headers?.["content-type"] ?? ""))) { // a PDF saved before its text was read has no body
    if (!asking.has(file)) asking.set(file, ask(href, file));
    await asking.get(file);
  }
  const r = JSON.parse(readFileSync(file, "utf8"));
  if (r.error) throw new Error(r.error);
  return new Response([204, 205, 304].includes(r.status) ? null : Buffer.from(r.body, "base64"), { status: r.status, headers: r.headers });
}
async function ask(href, file) {
  let r;
  try {
    const res = await fetch(href, { redirect: "manual", signal: AbortSignal.timeout(20_000), headers: { "User-Agent": "Mozilla/5.0 (compatible; source-check/1.0)", Accept: "text/html,application/json;q=0.9,*/*;q=0.5" } });
    const type = res.headers.get("content-type") ?? "";
    const headers = Object.fromEntries(["content-type", "location"].map((h) => [h, res.headers.get(h)]).filter(([, v]) => v));
    const body = !type || /html|xml|text|json/i.test(type) ? Buffer.from(await res.arrayBuffer()).subarray(0, 2_000_000)
      : /pdf|octet-stream/i.test(type) ? Buffer.from(await res.arrayBuffer()).subarray(0, 12_000_000) : Buffer.alloc(0);
    r = { url: href, status: res.status, headers, body: body.toString("base64") };
  } catch (err) { r = { url: href, error: String(err?.cause?.code ?? err?.name ?? err) }; }
  writeFileSync(file, JSON.stringify(r));
}

async function excerptsWith(serverDir) {
  const lib = (f) => import(pathToFileURL(join(resolve(serverDir), "lib", f)).href);
  const { gatherEvidence, foldForMatch } = await lib("sourceVerify.js");
  const { setHostResolver } = await lib("citeMeta.js");
  const { claimWindow } = await lib("factcheck.js");
  setHostResolver(async () => [{ address: "93.184.216.34" }]); // the saved copy needs no DNS
  const jobs = SETS.flatMap((set) => judged[set].map((it) => ({ key: `${set}|${it.id}`, it })));
  const out = new Map();
  let next = 0;
  await Promise.all(Array.from({ length: 12 }, async () => {
    while (next < jobs.length) {
      const { key, it } = jobs[next++];
      const text = essayOf(it.sentence);
      const { evidence } = await gatherEvidence([{ title: it.title ?? "", url: it.url ?? "", doi: it.doi ?? "" }], it.sentence,
        { fetchImpl: savedFetch, deadlineMs: 60_000, context: text ? claimWindow(text, it.sentence) : "" });
      out.set(key, evidence[0]?.passages ?? []);
    }
  }));
  setHostResolver(null);
  const fold = (t) => foldForMatch(t).text.replace(/^\.\.\.|\.\.\.$/g, "").trim(); // a long receipt is cut with "…"
  return { shown: out, fold };
}

// The deciding quotes on record, one list per source.
const quotes = new Map();
const verdictOk = { backs: "backs", contradicts: "contradicts" };
for (const f of readdirSync(join(HERE, "runs"))) {
  const m = /-verify-.*-on-(1007|1009)\.json$/.exec(f);
  if (!m) continue;
  const { results } = load(`runs/${f}`);
  for (const it of judged[m[1]]) {
    const r = results[it.id];
    if (!r?.quote || verdictOk[r.verdict] !== it.majority) continue;
    const key = `${m[1]}|${it.id}`;
    if (!quotes.has(key)) quotes.set(key, new Set());
    quotes.get(key).add(r.quote);
  }
}

function score({ shown, fold }) {
  const has = new Map();
  for (const [key, list] of quotes) {
    const passages = (shown.get(key) ?? []).map((p) => fold(p.text));
    if (!passages.length) continue; // the page can't be read today: says nothing about picking
    has.set(key, [...list].some((q) => passages.some((p) => p.includes(fold(q)))));
  }
  const found = new Map(Object.entries(MISSED).map(([key, re]) => [key, (shown.get(key) ?? []).some((p) => re.test(p.text))]));
  return { has, found, readable: [...shown.values()].filter((p) => p.length).length };
}
const line = (name, s) => console.log(`${name.padEnd(6)} ${s.readable} of 310 readable | quotes shown ${[...s.has.values()].filter(Boolean).length} of ${s.has.size} | missed now shown ${[...s.found.values()].filter(Boolean).length} of ${s.found.size}`);

const baseDir = arg("--base");
const now = await excerptsWith(join(REPO, "server"));
const nowScore = score(now);
if (baseDir) {
  const base = await excerptsWith(baseDir);
  const baseScore = score(base);
  line("before", baseScore);
  line("after", nowScore);
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  console.log(`passages changed on ${[...now.shown].filter(([k, p]) => !same(p, base.shown.get(k))).length} sources`);
  for (const [what, a, b] of [["quote", baseScore.has, nowScore.has], ["missed", baseScore.found, nowScore.found]]) {
    const moved = [...b].filter(([k, v]) => a.get(k) !== v);
    console.log(`${what}: gained ${moved.filter(([, v]) => v).length}, lost ${moved.filter(([, v]) => !v).length}`);
    if (detail) for (const [k, v] of moved) console.log(`   ${v ? "+" : "-"} ${k}`);
  }
} else line("now", nowScore);
if (detail) for (const [k, v] of nowScore.found) console.log(`   ${v ? "shown " : "absent"} ${k}`);
process.exit(0);
