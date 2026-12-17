/* A citation by name alone, a citation missing from the Works Cited, and two
 * citation styles in one document (2.21.87). Owner, 2026-12-14, from a tester:
 *   "he added a work cited at the bottom, and yes, the yellow citations did
 *   pop up. But when he ended up adding a citation, nothing appeared on the
 *   work cited part."
 *   "the yellow underline still appeared even after they cited with MLA …
 *   The citation, if you're wondering, was (CDC)."
 *   "If there are two different types of citations in one, that's not
 *   allowed. It'll know and then say, 'You're using two types,' and then
 *   it'll recommend one type based on the type of writing it detected."
 * The essay below is written for this test, in the shape of the tester's. */
import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { sliceBetween } from "./helpers/anchors.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SRC = readFileSync(path.join(HERE, "..", "..", "extension", "content.js"), "utf8");
const X = vm.runInContext(`const CHECK_INTERVAL_MS = 10000; const FEATURES = { citeHintsToggle: false, refList: true }; function hashText(s) { return s; }
  ${sliceBetween(SRC, "  const ISSUE_VERDICTS =", "  /* Card titles")}
  ${sliceBetween(SRC, "  // Bibliography block", "  function wireChrome(")}
  ({ hasCitationMark, namedCitations, inTextCitations, citationTips, citationMarks, unlistedCitationTips, mixedStyleTips, citationStylesUsed,
     referenceListIssues, tipCitedTarget, segmentText, detectGenre, TIP_LABEL, CITE_TIP_KINDS, tipCat, styleForKind })`, vm.createContext({ URL }));

const BODY = [
  "Every school morning, tired teenagers sit in first period before they are ready to learn. High schools should start later because early bells work against student health and learning.",
  "Most teenagers do not get the sleep they need. Teens are told to sleep eight to ten hours a night, yet most high school students fall short on school nights (CDC). During puberty the body's clock shifts later, which makes an early bedtime hard.",
  "In 2014, the American Academy of Pediatrics recommended that high schools start no earlier than 8:30 a.m. When one district moved its start time back, students gained about half an hour of sleep a night.",
  "Schools ask students to give their best every day. They should set a schedule that makes that possible.",
].join("\n");
const CDC_ENTRY = 'Centers for Disease Control and Prevention. "Sleep in High School Students." CDC, 2020, www.cdc.gov/healthyschools/features/students-sleep.htm.';
const AAP_ENTRY = 'American Academy of Pediatrics. "School Start Times for Adolescents." Pediatrics, vol. 134, no. 3, 2014, pp. 642-49.';
const CDC_SENTENCE = "Teens are told to sleep eight to ten hours a night, yet most high school students fall short on school nights (CDC).";
const tips = (text, opts = {}) => Array.from(X.citationTips(text, "mla", new Set(), X.detectGenre(text), opts));
const ofKind = (text, kind, opts) => tips(text, opts).filter((t) => t.kind === kind);

test("a citation by name alone counts: (CDC), a body's full name, a surname, two names, et al.", () => {
  for (const s of [
    "Students fall short on sleep (CDC).",
    "Students fall short on sleep (Centers for Disease Control and Prevention).",
    "Sleep helps memory (Walker).",
    "Sleep helps memory (Lee and Park).",
    "Sleep helps memory (Smith et al.).",
    "Sleep helps memory (NIH), and teens need more of it.",
  ]) assert.equal(X.hasCitationMark(s), true, s);
});

test("…but an acronym defined, a label, an aside or a language is not one", () => {
  for (const s of [
    "The World Health Organization (WHO) tracks sleep.",
    "Guidance came from the American Academy of Pediatrics (AAP).",
    "Many students take the SAT (Scholastic Aptitude Test).",
    "Cities trap heat, measured as land surface temperature (LST).",
    "Schools have adopted mindfulness-based interventions (MBIs).",
    "Attendance held steady on the last day (Wed).",
    "The test (SAT) is hard.",
    "Answer the last prompt (Optional).",
    "She said hola (Spanish).",
    "The study (which was small) found an effect.",
    "Sleep helps 40% of students (see below).",
    "It rose sharply (by 40%) last year.",
    "According to experts, sleep helps memory.",
    "Most students sleep about 7 hours a night.",
  ]) assert.equal(X.hasCitationMark(s), false, s);
});

test("the tester's case: (CDC) with its entry listed is cited, and nothing is amber", () => {
  const text = `${BODY}\n\nWorks Cited\n${AAP_ENTRY}\n${CDC_ENTRY}`;
  assert.deepEqual(ofKind(text, "unlisted"), []);
  assert.ok(!tips(text).some((t) => t.quote === CDC_SENTENCE), "no note on the cited sentence");
  // The list's other side: the CDC entry is cited, as (CDC).
  assert.ok(!X.referenceListIssues(text).some((r) => r.kind === "refuncited" && r.quote === CDC_ENTRY), "the CDC entry is cited");
});

test("a citation the Works Cited doesn't list says so, on its sentence, amber", () => {
  for (const list of ["Works Cited", `Works Cited\n${AAP_ENTRY}`]) {
    const text = `${BODY}\n\n${list}`;
    const got = ofKind(text, "unlisted");
    assert.equal(got.length, 1, list);
    assert.equal(got[0].quote, CDC_SENTENCE);
    assert.equal(got[0].cite, "(CDC)");
    assert.equal(got[0].label, "Not in your Works Cited");
    assert.equal(got[0].message, "(CDC) isn't in your Works Cited, so a reader can't find the work it cites. Add its entry to the list.");
    assert.equal(X.tipCat(got[0]), "cite");
    const mark = Array.from(X.citationMarks(text, "mla", new Set(), "prose")).find((m) => m.kind === "unlisted");
    assert.ok(mark && text.slice(mark.start, mark.end) === CDC_SENTENCE, "underlined on its sentence");
  }
  assert.equal(X.TIP_LABEL.unlisted, "Not in your Works Cited");
  assert.ok(X.CITE_TIP_KINDS.includes("unlisted") && X.CITE_TIP_KINDS.includes("mixedstyle"));
});

test("…matched by author, year, initials or title; never without a list, by number, or on a table", () => {
  const list = (entries) => `\n\nReferences\n${entries.join("\n")}`;
  const para = "Sleep helps memory (Walker, 2017). Teens need more of it (NIH, 2021). Late starts help (\"Waking Up Late\").";
  const listed = list([
    "National Institutes of Health. (2021). Teen sleep. https://www.nih.gov/teen-sleep",
    "Walker, M. (2017). Why we sleep. Scribner.",
    "\"Waking Up Late.\" School Board Weekly, 2019.",
  ]);
  assert.deepEqual(Array.from(X.unlistedCitationTips(para + listed)), [], "every work is in the list");
  const wrongYear = list(["Walker, M. (2009). Sleep. Scribner.", "National Institutes of Health. (2021). Teen sleep.", "\"Waking Up Late.\" 2019."]);
  assert.deepEqual(Array.from(X.unlistedCitationTips(para + wrongYear)).map((t) => t.cite), ["(Walker, 2017)"], "a year must agree");
  assert.deepEqual(Array.from(X.unlistedCitationTips(para)), [], "no list, no note (the No Works Cited note asks)");
  assert.deepEqual(Array.from(X.unlistedCitationTips("Sleep helps memory [1]. Teens need more [2].\n\nReferences\n[1] Walker, M. (2017).")), [], "cited by number");
  assert.deepEqual(Array.from(X.unlistedCitationTips("Scores rose in every grade that started late (Table 2).\n\nWorks Cited\nWalker, Matthew. Why We Sleep. 2017.")), [], "a table is no author");
  // Corpus cases (2026-12-14): a strain's catalogue number, a possessive author, a hyphenated one.
  assert.deepEqual(Array.from(X.unlistedCitationTips("S. epidermidis (ATCC 35984) was grown overnight in each well.\n\nReferences\nOtto, M. (2009). Staphylococcus epidermidis.")), [], "a catalogue number");
  assert.deepEqual(Array.from(X.unlistedCitationTips("Late shifts fit Carskadon's (2011) circadian argument. Plastics are everywhere (Eerkes-Medrano et al., 2015).\n\nReferences\nCarskadon, M. A. (2011). Sleep in adolescents.\nEerkes-Medrano, D., et al. (2015). Microplastics in freshwater systems.")), [], "Carskadon's, Eerkes-Medrano");
  assert.equal(X.unlistedCitationTips(Array.from({ length: 12 }, (_, i) => `Sleep matters for reason number ${i} (Author${i}, 2020).`).join(" ") + "\n\nWorks Cited\nNobody. 2020.").length, 8, "eight at most");
});

test("a note already about the sentence keeps it alone; a DBQ has no such notes", () => {
  const nameOnly = "Researchers found that teens who start later sleep more (Shiraishi).\n\nWorks Cited\nWalker, Matthew. Why We Sleep. Scribner, 2017.";
  const got = tips(nameOnly);
  assert.ok(!got.some((t) => t.kind === "unlisted" && got.some((o) => o !== t && o.quote === t.quote)), "one note a sentence");
  const dbq = Array.from(X.citationTips(`${BODY}\n\nWorks Cited`, "mla", new Set(), "dbq"));
  assert.ok(!dbq.some((t) => t.kind === "unlisted" || t.kind === "mixedstyle"));
});

test("Find the cited work looks up a missing citation, never one in a shared parenthesis", () => {
  const text = `${BODY}\n\nWorks Cited`;
  const tip = ofKind(text, "unlisted")[0];
  const segs = Array.from(X.segmentText(text));
  const t = X.tipCitedTarget(tip, segs);
  assert.equal(t.kind, "sentence");
  assert.equal(t.raw, "(CDC)");
  assert.equal(t.inner, "CDC");
  assert.equal(t.sentence, CDC_SENTENCE);
  assert.equal(X.tipCitedTarget({ ...tip, cite: "(Lee, 2021; CDC)" }, segs), null);
});

/* ── two citation styles ─────────────────────────────────────────────── */

const MIXED = BODY.replace("students gained about half an hour of sleep a night.", "students gained about half an hour of sleep a night (Dunster et al., 2018).");
const MIXED_LIST = `\n\nWorks Cited\n${CDC_ENTRY}\nDunster, Gideon P., et al. "Sleepmore in Seattle." Science Advances, vol. 4, no. 12, 2018.`;

test("each citation is read as its style", () => {
  const used = (t) => JSON.parse(JSON.stringify(Object.fromEntries([...X.citationStylesUsed(t)].map(([k, v]) => [k, v.map((r) => r.raw)]))));
  assert.deepEqual(used("A (Lee, 2021). B (Lee 45). C (Lee 2021, 4). D (CDC). E (Lee, n.d.)."), {
    apa: ["(Lee, 2021)", "(Lee, n.d.)"], mla: ["(Lee 45)", "(CDC)"], chicago: ["(Lee 2021, 4)"],
  });
  assert.deepEqual(used("Not citations: (see below), (by 40%), (Table 2), (which was small)."), {});
  // Found on the repo's essays (2026-12-14): a date, a count, a label, a publisher, an acronym defined, a quoted title (every style has one).
  assert.deepEqual(used("It ended (May 2020). The sample was small (N = 120). See the outline (DRAFT 2). Cited in full (Austin: University of Texas Press, 1971). The study measured land surface temperature (LST). Late starts help (\"Waking Up Late\")."), {});
  assert.deepEqual(used(`${BODY}${MIXED_LIST}`), { mla: ["(CDC)"] }, "the Works Cited itself is not read");
});

test("two styles: one note, its recommendation from the kind of writing", () => {
  const text = `${MIXED}${MIXED_LIST}`;
  const essay = ofKind(text, "mixedstyle", { kind: "argumentative" });
  assert.equal(essay.length, 1);
  assert.equal(essay[0].label, "Two citation styles");
  assert.equal(essay[0].style, "mla");
  assert.equal(essay[0].message, "You're using two citation styles: MLA, as in (CDC), and APA, as in (Dunster et al., 2018). Use one style throughout. An argumentative essay is usually cited in MLA.");
  assert.match(essay[0].quote, /\(Dunster et al\., 2018\)\.$/, "on the citation in the other style");
  assert.match(essay[0].suggestion, /a night \(Dunster et al\.\)\.$/, "rewritten in MLA");

  const lab = ofKind(text, "mixedstyle", { kind: "lab" })[0];
  assert.equal(lab.style, "apa");
  assert.match(lab.message, /APA, as in \(Dunster et al\., 2018\), and MLA, as in \(CDC\)\. Use one style throughout\. A lab report is usually cited in APA\.$/);
  assert.equal(lab.quote, CDC_SENTENCE);
  assert.match(lab.suggestion, /school nights \(CDC, 2020\)\.$/, "the year from its entry, never guessed");

  const chosen = ofKind(text, "mixedstyle", { kind: "argumentative", chosen: "apa" })[0];
  assert.match(chosen.message, /Your Settings say APA\.$/);
  assert.equal(X.styleForKind("litreview"), "apa");
  assert.equal(X.styleForKind("research"), "mla", "MLA unless the kind is the sciences'");
});

test("…no year to be had: the note, without a rewrite; one style: no note", () => {
  const noYear = `${MIXED}\n\nWorks Cited\nDunster, Gideon P., et al. "Sleepmore in Seattle." Science Advances, 2018.`;
  const t = ofKind(noYear, "mixedstyle", { kind: "lab" })[0];
  assert.equal(t.quote, CDC_SENTENCE);
  assert.equal(t.suggestion, "", "CDC's year is nowhere in the document");
  assert.deepEqual(ofKind(`${BODY}${MIXED_LIST}`, "mixedstyle", { kind: "argumentative" }), []);
  assert.deepEqual(Array.from(X.mixedStyleTips("One (Lee, 2021). Two (Park, 2019).")), []);
});

/* ── wiring ──────────────────────────────────────────────────────────── */

test("wired: Docs offers Add its entry for a citation Tracely put in, in the panel and the hover card", () => {
  const docs = SRC.slice(SRC.indexOf("  function docsMode()"), SRC.indexOf("  function fieldMode()"));
  assert.match(docs, /function unlistedCite\(tip\) \{/);
  assert.match(docs, /const addEntry = canEditDoc\(\) \? unlistedCite\(tip\) : null;\n\s+const target = addEntry \? null : citedTargetFor\(key\);/);
  assert.match(docs, /data-tip-addentry/);
  assert.match(docs, /for \(const btn of shadow\.querySelectorAll\("\[data-tip-addentry\]"\)\) btn\.addEventListener\("click", \(\) => \{ const a = unlistedCite\(anyTipById\(btn\.dataset\.tipAddentry\)\); if \(a\) docCite\(a\.hash, a\.i\); else \{ statusKind = "idle"; statusMsg = "Couldn't add its entry \(that sentence changed since it was checked, so nothing was changed\)"; render\(\); \} \}\);/, "and says why when its citation is gone (2.21.93)");
  assert.match(docs, /const addEntry = canEditDoc\(\) \? unlistedCite\(tip\) : null;\n\s+const target = addEntry \? null : tipCitedTarget\(tip, segments\);/);
  assert.match(docs, /fix = dmBtn\(busy \? POP_COPY\.applying : "Add its entry", true/);
});

test("wired: why an entry was handed over to paste goes into Copy diagnostics, never the entry", () => {
  const plan = sliceBetween(SRC, "    async function citePlan(", "      const pasteEntry = entryLine && !over && !way ? handOver : null;");
  assert.match(plan, /noteDiag\(\{ edit: "cite-entry", ok: false, reason, \.\.\.\(r\.check \? \{ check: r\.check \} : \{\}\), \.\.\.\(r\.endShape \? \{ endShape: r\.endShape \} : \{\}\), \.\.\.\(list \? \{ list: true \} : \{ list: false \}\), \.\.\.\(r\.way \? \{ way: r\.way \} : \{\}\) \}\)/);
  // 2.21.88: each way's refusal, and "no-api" only when no way is left.
  assert.match(plan, /noteEntryRefused\(plan\.reason \?\? "\?", plan\);/);
  assert.match(plan, /noteEntryRefused\(r\.reason \?\? "\?", \{ \.\.\.r, way: "after" \}\);/);
  assert.match(plan, /svgLineNodes\(\)\.length\) way = "mouse";\n\s+else noteEntryRefused\("no-api"\);/);
  assert.doesNotMatch(plan, /noteEntryRefused\([^)]*entryLine/, "the entry's words never");
});

test("wired: both modes pass the kind and a chosen style; two styles cite in the recommended one", () => {
  assert.equal((SRC.match(/const styleOpts = \(\) => \(\{ kind: docKind, chosen: chosenCiteStyle\((?:docPref\(DOC_ID\)\.style|"")\) \}\);/g) || []).length, 2);
  assert.match(SRC, /if \(typeof citationStylesUsed === "function" && citationStylesUsed\(text\)\.size > 1\) return typeof styleForKind === "function" \? styleForKind\(kind\) : "mla";/);
});

test("the citations eval's essays: only the draft labelled mixed gets the two-styles note", async () => {
  const { readdirSync } = await import("node:fs");
  const dir = path.join(HERE, "..", "..", "eval", "citations", "essays");
  const fired = readdirSync(dir).filter((f) => f.endsWith(".txt"))
    .filter((f) => X.mixedStyleTips(readFileSync(path.join(dir, f), "utf8").replace(/\r\n/g, "\n")).length > 0);
  assert.deepEqual(fired, ["06-mixed-student-draft.txt"]);
  const label = JSON.parse(readFileSync(path.join(HERE, "..", "..", "eval", "citations", "labels", "06-mixed-student-draft.json"), "utf8"));
  assert.match(label.style, /^Mixed/);
});
