/* Every way a writer heads a reference list (2.21.90). Owner, 2026-12-15:
 * an essay ended "Work Cited:", which was not one of the three headings
 * Tracely read (Works Cited, References, Bibliography). It saw no list, so Cite
 * in doc would have started a second "Works Cited" under the writer's own.
 * "theres definitely a lot of ways to write works cited, add all of them".
 * `REF_HEAD_LINE` is the one list of headings; the reference list's reader
 * (`worksCitedBlock`), the style a heading names (`refHeadStyle`), the
 * list's name in a note (`refListTitle`) and the kinds of writing
 * (`REF_LIST_HEAD`) all read it. The essays here are invented. */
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
  ({ worksCitedBlock, entryAfterPlan, refInsertBefore, refListTitle, citationTips, detectGenre, docCitationStyle, REF_LIST_HEAD })`, vm.createContext({ URL }));

const ESSAY = "Public libraries do more than lend books. Many now offer free internet access, job workshops and tutoring for students. Cutting their budgets would hurt the people who rely on them most.";
const ENTRY = "Okafor, Grace. The Open Shelf. Riverbend Press, 2022.";
const withHeading = (h) => `${ESSAY}\n${h}\n${ENTRY}`;

const READ = [
  // MLA's
  "Works Cited", "Works Cited:", "WORKS CITED", "works cited", "Work Cited", "Work Cited:", "Work's Cited", "Works' Cited",
  "WorksCited", "Works-Cited", "Works Cite", "Work Cites", "Works Sited", "Works Citied", "Works Cited Page",
  "Works Cited List", "Works Cited Section", "Works Cited and Consulted", "Cited Works", "Works Consulted",
  "Work Consulted", "Works Referenced", "Works Cited.", "Works Cited -", "Works Cited —",
  // with the style beside it
  "Works Cited (MLA)", "MLA Works Cited", "Works Cited - MLA", "References (APA)", "APA References", "Bibliography (Chicago)",
  // APA's
  "References", "References:", "Reference", "Reference List", "References List", "References Cited",
  "Reference Page", "References Used", "List of References", "Literature Cited",
  // Chicago's
  "Bibliography", "Bibliography:", "Bibliographies", "Selected Bibliography", "Annotated Bibliography",
  // any style's
  "Sources", "Sources:", "Source", "Sources Cited", "Sources Used", "Sources Consulted", "Source List",
  "Sources Page", "List of Sources", "Citations", "Citation", "Citations Used", "Citation List",
  "Citation Page", "Sources and Citations", "Citations and Sources", "Resources",
  // spaces Docs can carry beside a heading
  "  Works Cited  ", "Work Cited ",
];

test("every way a writer heads the list is read as the list, with the entry under it", () => {
  for (const h of READ) {
    const list = X.worksCitedBlock(withHeading(h));
    assert.ok(list, `not read: ${JSON.stringify(h)}`);
    assert.deepEqual([...list.entries], [ENTRY], h);
    assert.equal(list.headStart, ESSAY.length + 1, h);
  }
});

test("lines that are not a list's heading are never read as one", () => {
  for (const h of ["Notes", "Endnotes", "Footnotes", "Further Reading", "Works", "Cited", "Sourced", "Citation needed",
    "The works cited here are all recent.", "Sources say the budget will shrink.", "References to the library appear often.",
    "Resources for students", "Works Cited by the author", "My sources"]) {
    assert.equal(X.worksCitedBlock(withHeading(h)), null, h);
  }
});

test("a paragraph that opens with a heading's word is not a heading; a long line is never read as one", () => {
  const para = `Sources ${"of funding for public libraries vary by county and state ".repeat(3)}`;
  assert.equal(X.worksCitedBlock(`${ESSAY}\n${para}\n${ENTRY}`), null);
});

test("the last heading is the list, so a section named Resources earlier is not", () => {
  const t = `Resources\nThe library lends laptops.\n${ESSAY}\nWork Cited:\n${ENTRY}`;
  const list = X.worksCitedBlock(t);
  assert.equal(list.heading, "Work Cited");
  assert.deepEqual([...list.entries], [ENTRY]);
});

test("the heading's own words are kept, never the colon or the style beside them", () => {
  assert.equal(X.worksCitedBlock(withHeading("Work Cited:")).heading, "Work Cited");
  assert.equal(X.worksCitedBlock(withHeading("Works Cited (MLA)")).heading, "Works Cited");
  assert.equal(X.worksCitedBlock(withHeading("APA References")).heading, "References");
  assert.equal(X.worksCitedBlock(withHeading("  list of sources  ")).heading, "list of sources");
});

test("which style a heading names: MLA's, APA's or Chicago's words, the style beside them, or none", () => {
  const style = (h) => X.worksCitedBlock(withHeading(h)).style;
  for (const h of ["Work Cited:", "Works Sited", "Works Consulted", "Cited Works", "Works Cited Page"]) assert.equal(style(h), "mla", h);
  for (const h of ["Reference", "Reference List", "List of References", "References Cited"]) assert.equal(style(h), "apa", h);
  for (const h of ["Bibliography", "Selected Bibliography"]) assert.equal(style(h), "chicago", h);
  // An annotated bibliography and Literature Cited (CSE) are written in any style.
  for (const h of ["Annotated Bibliography", "Literature Cited", "Sources", "Citations", "Resources"]) assert.equal(style(h), null, h);
  assert.equal(style("Sources (APA)"), "apa");
  assert.equal(style("MLA Citations"), "mla");
});

test("a 'Work Cited' list counts toward MLA as 'Works Cited' always did", () => {
  const body = "Libraries offer job workshops (Okafor 12). They also lend laptops (Reyes 4).";
  assert.equal(X.docCitationStyle(`${body}\nWork Cited\n${ENTRY}`), X.docCitationStyle(`${body}\nWorks Cited\n${ENTRY}`));
  assert.equal(X.docCitationStyle(`${body}\nWork Cited\n${ENTRY}`), "mla");
});

test("Cite in doc puts the entry under the writer's own 'Work Cited:', with no second heading", () => {
  const t = withHeading("Work Cited:");
  const list = X.worksCitedBlock(t), entry = "Adeyemi, Tunde. Reading Rooms. Harbor Books, 2021.";
  const plan = X.entryAfterPlan(t, list, entry, "Works Cited", X.refInsertBefore(list.entries, entry));
  assert.ok(plan);
  assert.ok(!/Works Cited/.test(plan.text), `a second heading: ${JSON.stringify(plan.text)}`);
  assert.equal(plan.text, "\nAdeyemi, Tunde. Reading Rooms. Harbor Books, 2021.");
  // Adeyemi sorts before Okafor, so it goes right under the heading.
  assert.equal(plan.find, "Work Cited:");
});

test("main's miss, kept as a reminder: without the list, a second heading went in", () => {
  // With no list, the plan starts one, as it should for an essay that has none.
  const plan = X.entryAfterPlan(ESSAY, null, ENTRY, "Works Cited");
  assert.match(plan.text, /^\nWorks Cited\n/);
});

test("a note names the list as the writer wrote it", () => {
  assert.equal(X.refListTitle("Work Cited"), "Work Cited");
  assert.equal(X.refListTitle("work's cited"), "Work's Cited");
  assert.equal(X.refListTitle("list of sources"), "List of Sources");
  assert.equal(X.refListTitle("sources and citations"), "Sources and Citations");
  assert.equal(X.refListTitle("WORKS CITED"), "WORKS CITED");
  const t = `Libraries offer job workshops (CDC). They lend laptops (Okafor).\nWork Cited:\n${ENTRY}`;
  const note = [...X.citationTips(t, "mla", new Set(), X.detectGenre(t))].find((n) => n.kind === "unlisted");
  assert.ok(note, "no 'Not in your Work Cited' note");
  assert.equal(note.label, "Not in your Work Cited");
  assert.equal(note.label, "Not in your Work Cited");
  assert.equal(note.message, "(CDC) has no entry there.");
});

test("the kinds of writing read the same headings", () => {
  for (const h of ["Work Cited:", "Works Sited", "Sources Used", "Reference List"]) assert.ok(X.REF_LIST_HEAD.test(h), h);
  assert.ok(!X.REF_LIST_HEAD.test("Notes"));
});
