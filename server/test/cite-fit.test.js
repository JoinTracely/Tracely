/* The wrong-source check (lib/citeFit.js, lib/prompts/citeFit.js), run by
 * POST /api/check when the extension asks with `citeFit: true` (2.21.60).
 * Owner, 2026-10-15, from an answer key marking four sentences "Correct
 * fact, wrong citation" (Venus cited to the OECD and the CDC, PISA and
 * neuroplasticity to NASA): the fact check called all four accurate. */
import test from "node:test";
import assert from "node:assert/strict";
import net from "node:net";
import { spawn } from "node:child_process";
import { readFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { citedName, entryOf, citationOnlyFixes, citeFitCandidates, validateCiteFit, applyCiteFit, runCiteFit, CITE_FIT_MAX } from "../lib/citeFit.js";
import { CITE_FIT_SYSTEM, CITE_FIT_SCHEMA } from "../lib/prompts/citeFit.js";
import { assertStrictSchema } from "../lib/llm.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SERVER = readFileSync(path.join(HERE, "..", "server.js"), "utf8");

test("the name a citation gives: author and year, MLA's author and page — never a number, a document or a title", () => {
  const cases = [
    ["Venus takes 243 Earth days to rotate once (OECD, 2023).", "OECD"],
    ["UNESCO set out safeguards for generative AI (Miao & Holmes, 2023).", "Miao & Holmes"],
    ["Sleep loss slows reaction time (Smith et al., 2019, p. 4).", "Smith et al."],
    ["The guidance was updated (CDC, n.d.).", "CDC"],
    ["Gatsby never escapes his past (Klein 45).", "Klein"],
    ["Teens need 8 to 10 hours (American Academy of Sleep Medicine, 2016).", "American Academy of Sleep Medicine"],
    ["The treaty ended the war [1].", ""],
    ["The march began in Selma (Doc 3).", ""],
    ["Funding rose (\"Youth Matters\", 2025).", ""],
    ["The vote was close (see above).", ""],
    ["It was signed in (1919).", ""],
  ];
  for (const [s, want] of cases) assert.equal(citedName(s), want, s);
});

/* Owner, 2026-12-23, a Doc on Apollo 11: "An estimated 600 million people …
 * (Wolfe)." over "Work Cited", "Wolfe, Tom. The Right Stuff. …": "Isnt this
 * supposed to have yellow?" */
const APOLLO = [
  "Apollo 11 was a NASA mission that carried three astronauts to the Moon.",
  "An estimated 600 million people around the world watched the landing on television (Wolfe). The crew came home (Optional).",
  "Work Cited",
  "Wolfe, Tom. The Right Stuff. Farrar, Straus and Giroux, 1979.",
  "National Aeronautics and Space Administration. Apollo 11 Mission Overview. 2019.",
  "Centers for Disease Control and Prevention. (2024). Sleep in teens. cdc.gov.",
].join("\n");
const WOLFE = "An estimated 600 million people around the world watched the landing on television (Wolfe).";

test("MLA's name alone is a citation when the paper's own list has its entry, and only then", () => {
  assert.equal(citedName(WOLFE, APOLLO), "Wolfe");
  assert.equal(citedName(WOLFE), "", "no list: nothing says it is a citation");
  assert.equal(citedName("The crew came home (Optional).", APOLLO), "");
  assert.equal(citedName("The mission cost billions (NASA).", APOLLO), "NASA");
  assert.equal(citedName("Teens need sleep (Centers for Disease Control and Prevention).", APOLLO), "Centers for Disease Control and Prevention");
  assert.equal(citedName("He flew twice (Wolfe 45).", APOLLO), "Wolfe", "author and page as before");
});

test("the entry a name belongs to: under any heading students write, by the full name or its initials", () => {
  assert.match(entryOf("Wolfe", APOLLO), /^Wolfe, Tom\. The Right Stuff/);
  assert.match(entryOf("NASA", APOLLO), /^National Aeronautics/);
  assert.match(entryOf("CDC", APOLLO), /^Centers for Disease Control/);
  assert.equal(entryOf("Wolf", APOLLO), "", "a different surname");
  assert.equal(entryOf("WHO", APOLLO), "");
  assert.equal(entryOf("Wolfe", "Wolfe, in 1979, wrote a book about astronauts."), "", "prose is not a list");
  for (const head of ["Works Cited", "Work Cited:", "WORKS CITED", "References", "Bibliography", "Sources", "List of References"]) assert.match(entryOf("Wolfe", `Text.\n${head}\n1. Wolfe, Tom. The Right Stuff. 1979.`), /^Wolfe/, head);
  assert.ok(entryOf("Wolfe", `Works Cited\nWolfe, Tom. ${"x".repeat(900)}`).length <= 300);
});

test("the measuring script sends every blind work's sentence with its entry, and each is a citation here", async () => {
  const { CITE_FIT_WORKS } = await import("./fixtures/cite-fit-works.js");
  assert.equal(CITE_FIT_WORKS.length, 36);
  for (const e of ["wrong", "fits", "either"]) assert.equal(CITE_FIT_WORKS.filter((x) => x.expect === e).length, 12, e);
  const text = `${CITE_FIT_WORKS.map((x) => x.text).join("\n")}\n\nWorks Cited\n${CITE_FIT_WORKS.map((x) => x.entry).join("\n")}`;
  for (const x of CITE_FIT_WORKS) assert.equal(entryOf(citedName(x.text, text), text), x.entry.slice(0, 300), x.text);
  assert.doesNotMatch(CITE_FIT_SYSTEM, /Carson|McCullough|Skloot|Tuchman|Krakauer/, "none of them is an example in the prompt");
});

test("the model reads the entry with the citation, and the server passes the paper's text for it", async () => {
  const got = citeFitCandidates([{ id: "w", text: WOLFE }, { id: "o", text: "Venus turns slowly (OECD, 2023)." }], [{ id: "w", verdict: "accurate" }, { id: "o", verdict: "accurate" }], APOLLO);
  assert.deepEqual(got, [
    { id: "w", text: WOLFE, cited: "Wolfe", entry: "Wolfe, Tom. The Right Stuff. Farrar, Straus and Giroux, 1979." },
    { id: "o", text: "Venus turns slowly (OECD, 2023).", cited: "OECD" },
  ]);
  assert.match(SERVER, /citeFitCandidates\(sentences, findings, text\)/);
  const r = await runCiteFit({ items: got, model: "gpt-5.6-luna", mock: true });
  assert.equal(r.verdicts[0].fit, "wrong");
  assert.match(r.verdicts[0].explanation, /The Right Stuff/);
});

test("only the cited sentences the check called accurate are asked about, at most CITE_FIT_MAX", () => {
  const sentences = [
    { id: "a", text: "Venus takes 243 Earth days to rotate (OECD, 2023)." },
    { id: "b", text: "The brain stops growing at 18 (NASA, 2023)." },
    { id: "c", text: "Venus is hotter than Mercury." },
    { id: "d", text: "PISA tests 15-year-olds (NASA, 2023)." },
  ];
  const findings = [{ id: "a", verdict: "accurate" }, { id: "b", verdict: "false" }, { id: "c", verdict: "accurate" }, { id: "d", verdict: "accurate" }];
  assert.deepEqual(citeFitCandidates(sentences, findings).map((x) => [x.id, x.cited]), [["a", "OECD"], ["d", "NASA"]]);
  const many = Array.from({ length: 30 }, (_, i) => ({ id: `s${i}`, text: `Fact number ${i} (OECD, 2023).` }));
  assert.equal(citeFitCandidates(many, many.map((s) => ({ id: s.id, verdict: "accurate" }))).length, CITE_FIT_MAX);
});

test("an answer is kept only for an item asked about, and a 'wrong' without a reason is 'unsure'", () => {
  const items = [{ id: "a" }, { id: "b" }, { id: "c" }];
  const got = validateCiteFit({ items: [
    { id: "a", fit: "wrong", source: "NASA", explanation: "The OECD does not publish planetary science; NASA does." },
    { id: "b", fit: "wrong", source: "NASA", explanation: "" },
    { id: "a", fit: "fits", source: "", explanation: "" },
    { id: "z", fit: "wrong", source: "x", explanation: "Not asked about at all, so it is dropped." },
    { id: "c", fit: "maybe", source: "", explanation: "" },
  ] }, items);
  assert.deepEqual(got.map((v) => [v.id, v.fit]), [["a", "wrong"], ["b", "unsure"], ["c", "unsure"]]);
  assert.deepEqual(validateCiteFit(null, items), []);
});

/* Live, 2026-12-23: the owner's "(Wolfe)" came back "wrong" one time in three
 * when the model was asked for the verdict outright. */
test("with an entry, what the work covers decides, not how sure the model feels", () => {
  const why = "The Right Stuff is about the Mercury astronauts, not who watched Apollo 11.";
  const at = (known, inside, fit, entry = "Wolfe, Tom. The Right Stuff. 1979.", explanation = why) =>
    validateCiteFit({ items: [{ id: "w", covers: "x", known, inside, fit, source: "NASA", explanation }] }, [{ id: "w", ...(entry ? { entry } : {}) }])[0].fit;
  assert.equal(at(true, "no", "unsure"), "wrong", "it knows the work and the claim is outside it");
  assert.equal(at(true, "no", "fits"), "wrong");
  assert.equal(at(true, "yes", "wrong"), "fits", "inside what it covers is never a wrong source");
  assert.equal(at(true, "unclear", "wrong"), "unsure", "a textbook, an encyclopedia");
  assert.equal(at(false, "no", "wrong"), "unsure", "a work it doesn't know is never judged");
  assert.equal(at(true, "no", "wrong", undefined, ""), "unsure", "no reason to show the student");
  assert.equal(at(false, "no", "wrong", ""), "wrong", "no entry: who is cited, as before (PISA to NASA)");
  assert.equal(at(false, "no", "unsure", ""), "unsure");
});

test("only 'wrong' changes a finding, and only an accurate one, to wrong_source with its reason and no rewrite", () => {
  const findings = [
    { id: "a", verdict: "accurate", explanation: "", revision: "", confidence: "medium" },
    { id: "b", verdict: "false", explanation: "x", revision: "y", confidence: "high" },
    { id: "c", verdict: "accurate", explanation: "", revision: "", confidence: "medium" },
  ];
  const out = applyCiteFit(findings, [
    { id: "a", fit: "wrong", source: "NASA", explanation: "The OECD does not publish planetary science; NASA does." },
    { id: "b", fit: "wrong", source: "NASA", explanation: "Ignored: the check already flagged this sentence." },
    { id: "c", fit: "unsure", source: "", explanation: "" },
  ]);
  assert.deepEqual(out[0], { id: "a", verdict: "wrong_source", explanation: "The OECD does not publish planetary science; NASA does.", revision: "", confidence: "medium", source: "NASA" });
  assert.deepEqual(out[1], findings[1]);
  assert.deepEqual(out[2], findings[2]);
});

/* Live, 2026-12-23: these came back "false", each with a citation the model
 * wrote itself as its fix, and Fix it would have typed it. */
test("a 'false' that is only about who is cited is a wrong source, with no made-up citation to paste", () => {
  const one = (was, fix, over = {}, text = "") => citationOnlyFixes([{ id: "s", text: was }], [{ id: "s", verdict: "false", explanation: "The statistic is accurate, but the cited authority is misattributed.", revision: fix, confidence: "high", basis: "WHO publishes it.", ...over }], text)[0];
  assert.deepEqual(one("In 2022, about one in eight people worldwide were living with obesity (UNESCO, 2024).", "In 2022, about one in eight people worldwide were living with obesity (WHO, 2024)."),
    { id: "s", verdict: "wrong_source", explanation: "The fact is right, but the source looks wrong: likely WHO, not UNESCO.", revision: "", confidence: "medium", source: "WHO" });
  const year = one("About 87 percent of the world's adults can read and write (IMF, 2022).", "About 87 percent of the world's adults can read and write (UNESCO Institute for Statistics, 2024).");
  assert.equal(year.verdict, "wrong_source", "its year was changed too");
  assert.equal(year.revision, "");
  const list = "Text.\n\nWork Cited\nWolfe, Tom. The Right Stuff. Farrar, Straus and Giroux, 1979.";
  assert.equal(one("An estimated 600 million people watched (Wolfe).", "An estimated 600 million people watched (NASA).", {}, list).verdict, "wrong_source", "a name alone, when the list has it");
  // Live, 2026-12-23, on the every-feature essay: what the fix put there did not read as a citation.
  const orwell = "\n\nWorks Cited\nOrwell, George. Nineteen Eighty-Four. Secker and Warburg, 1949.", slept = "About 72.7 percent of high school students slept too little on school nights in 2015";
  assert.deepEqual(one(`${slept} (Orwell 12).`, `${slept} (2015 student-health survey).`, {}, orwell),
    { id: "s", verdict: "wrong_source", explanation: "The fact is right, but the source looks wrong: not Orwell.", revision: "", confidence: "medium", source: "" });
  assert.equal(one(`${slept} (Orwell 12).`, `${slept} (it was 60 percent).`, {}, orwell).verdict, "false", "a figure in the bracket may be the correction");
  const left = (was, fix, over, text) => assert.equal(one(was, fix, over, text).verdict, over?.verdict ?? "false", fix);
  left("Students averaged 476 points in reading (OECD, 2023).", "Students averaged 472 points in reading (OECD, 2023).");
  left("Students averaged 476 points in reading (NASA, 2023).", "Students averaged 472 points in reading (OECD, 2023).");
  left("Edison invented the telephone (NASA, 2020).", "Alexander Graham Bell invented the telephone (NASA, 2020).");
  left("PISA tests 15-year-olds (OECD, 2022).", "PISA tests 15-year-olds (OECD, 2023)."); // only its year
  left("PISA tests 15-year-olds (NASA, 2022).", "PISA tests 15-year-olds."); // no source named
  left("PISA tests 15-year-olds (NASA, 2022).", "");
  left("PISA tests 15-year-olds (Optional).", "PISA tests 15-year-olds (OECD)."); // no citation to begin with
  left("PISA tests 15-year-olds (NASA, 2022).", "PISA tests 15-year-olds (OECD, 2022).", { verdict: "questionable" });
});

test("the prompt: judge who is cited, never the claim; 'unsure' when it can't know; a strict schema", () => {
  assert.match(CITE_FIT_SYSTEM, /Never judge whether the claim is true/);
  assert.match(CITE_FIT_SYSTEM, /When in doubt, "unsure"/);
  assert.match(CITE_FIT_SYSTEM, /a person you do not know/);
  assert.match(CITE_FIT_SYSTEM, /a title can be a metaphor/, "a work it doesn't know is never judged by a title that hides its subject");
  assert.doesNotMatch(CITE_FIT_SYSTEM, /Wolfe|Right Stuff|Apollo/, "the owner's case is not in the prompt: it has to be judged");
  const item = CITE_FIT_SCHEMA.schema.properties.items.items;
  assert.deepEqual(item.properties.fit.enum, ["wrong", "fits", "unsure"]);
  assert.deepEqual(Object.keys(item.properties), ["id", "covers", "known", "inside", "fit", "source", "explanation"], "what the work covers is written before it is judged");
  assert.doesNotThrow(() => assertStrictSchema(CITE_FIT_SCHEMA.schema, "citeFit"));
});

test("the mock answers by keyword, so a test page shows the card", async () => {
  const r = await runCiteFit({ items: [{ id: "a", text: "PISA tests 15-year-olds (NASA, 2023).", cited: "NASA" }, { id: "b", text: "Venus rotates slowly (NASA, 2023).", cited: "NASA" }], model: "gpt-5.6-luna", mock: true });
  assert.deepEqual(r.verdicts.map((v) => [v.id, v.fit]), [["a", "wrong"], ["b", "fits"]]);
  assert.deepEqual(await runCiteFit({ items: [], model: "gpt-5.6-luna" }), { verdicts: [], model: "gpt-5.6-luna", usage: null });
});

test("the route asks only when the request does, never for Explain in depth or the try-out, and admits the call like a shard", () => {
  const route = SERVER.slice(SERVER.indexOf('if (req.method === "POST" && (api === "/api/check" || api === "/api/check/stream"))'), SERVER.indexOf('if (req.method === "POST" && (url.pathname === "/api/sources"'));
  assert.match(route, /const fitWanted = citeFit === true && !deep && !gate\.demo;/, "an older build keeps the answer it knows");
  assert.match(route, /if \(fitWanted\) \{\s*findings = citationOnlyFixes\(sentences, findings, text\);/);
  assert.match(route, /admitExtraCalls\(gate, worstRoute, modelUsed, 1\)/);
  assert.match(route, /const body = \{ \.\.\.result, findings,/);
  assert.match(route, /if \(!live\) \{ json\(res, 200, body, cors\); return; \}/);
});

// The real server, in mock mode, the way kind.test.js drives it.
const freePort = () => new Promise((resolve, reject) => {
  const probe = net.createServer();
  probe.unref();
  probe.on("error", reject);
  probe.listen(0, "127.0.0.1", () => { const { port } = probe.address(); probe.close(() => resolve(port)); });
});
test("over HTTP: a cited sentence outside its source's remit comes back wrong_source — only when asked", async (t) => {
  const port = await freePort();
  const BASE = `http://127.0.0.1:${port}`;
  const child = spawn(process.execPath, [path.join(HERE, "..", "server.js")], {
    env: { ...process.env, TRACELY_MOCK: "1", PORT: String(port), TRACELY_DATA_DIR: mkdtempSync(path.join(tmpdir(), "tracely-citefit-")), SUPABASE_URL: "https://citefit-test.invalid", SUPABASE_ANON_KEY: "anon", TRACELY_LLM_PROVIDER: "" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  t.after(() => child.kill());
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch(`${BASE}/api/status`)).ok) break; } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 50));
  }
  // The mock check answers accurate, questionable, no_claim in turn: these sit where it says accurate.
  const sentences = [
    { id: "s0", text: "The 2022 PISA assessment measured the reading literacy of 15-year-olds (NASA, 2023)." },
    { id: "s1", text: "Filler one." },
    { id: "s2", text: "Filler two." },
    { id: "s3", text: "Venus rotates in the opposite direction from Earth (NASA, 2023)." },
  ];
  const post = (body) => fetch(`${BASE}/api/check`, { method: "POST", headers: { "Content-Type": "application/json", "X-Tracely-Install": "citefit-test-install" }, body: JSON.stringify(body) })
    .then(async (r) => ({ status: r.status, body: await r.json().catch(() => ({})) }));
  const asked = await post({ text: sentences.map((s) => s.text).join(" "), sentences, citeFit: true });
  assert.equal(asked.status, 200, JSON.stringify(asked.body));
  const v = Object.fromEntries(asked.body.findings.map((f) => [f.id, f]));
  assert.equal(v.s0.verdict, "wrong_source", "NASA is not who publishes PISA");
  assert.match(v.s0.explanation, /NASA/);
  assert.equal(v.s3.verdict, "accurate", "NASA does publish this");
  const old = await post({ text: sentences.map((s) => s.text).join(" "), sentences });
  assert.equal(old.status, 200);
  assert.ok(old.body.findings.every((f) => f.verdict !== "wrong_source"), "a build that doesn't ask never receives the new verdict");
});
