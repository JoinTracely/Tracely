/* The Works Cited entry goes in (2.21.88). Owner, 2026-12-14:
 *   "when I click add its entry, it doesnt work. Also, when tracely adds
 *   citation, the citation should automatically go to entry if thats what
 *   tracely thinks should happen. It shouldnt be like the first underline is
 *   add citation, second is add entry."
 *   "after citing a sentence, it only gives me the works cited section and
 *   just tells me to copy paste it in, i want it to put it IN my works cited"
 * entryAfterPlan picks the line a new entry goes after, when Docs won't
 * append it or put it above its neighbour. The hook and the wiring are
 * tested in ext-docs-edit.test.js. */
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
  ({ entryAfterPlan, worksCitedBlock, refInsertBefore })`, vm.createContext({ URL }));
const plain = (v) => JSON.parse(JSON.stringify(v));

const ESSAY = "Teens sleep less than they should (CDC). Schools should start later.";
const ADAMS = "Adams, John. Peace. Penguin, 2020.";
const ZHOU = "Zhou, Li. Zones. Norton, 2021.";

test("after the entry it sorts after, so the list stays in order", () => {
  const text = `${ESSAY}\nWorks Cited\n${ADAMS}\n${ZHOU}`;
  const list = X.worksCitedBlock(text);
  const entry = 'Lee, Ann. "Sleep." 2019.';
  const before = X.refInsertBefore(list.entries, entry);
  assert.equal(before, ZHOU);
  assert.deepEqual(plain(X.entryAfterPlan(text, list, entry, "Works Cited", before)), { find: ADAMS, text: `\n${entry}`, lines: [entry], hint: {} });
});

test("first in order: after the heading; last, or none to go above: after the list's last line", () => {
  const text = `${ESSAY}\nWorks Cited\n${ADAMS}\n${ZHOU}`;
  const list = X.worksCitedBlock(text);
  assert.equal(X.entryAfterPlan(text, list, "Aaron, B. A. 2001.", "Works Cited", ADAMS).find, "Works Cited");
  assert.equal(X.entryAfterPlan(text, list, "Zz, Q. Last. 2024.", "Works Cited", null).find, ZHOU);
});

test("an empty list: after its heading, as it is written", () => {
  const text = `${ESSAY}\nWorks Cited \n`;
  const list = X.worksCitedBlock(text);
  assert.deepEqual(plain(list.entries), []);
  assert.equal(X.entryAfterPlan(text, list, "CDC. Sleep. 2020.", "Works Cited").find, "Works Cited");
});

test("no list: the heading and the entry after the text's last sentence", () => {
  const p = plain(X.entryAfterPlan(ESSAY, null, "CDC. Sleep. 2020.", "Works Cited"));
  assert.deepEqual(p, { find: "Schools should start later.", text: "\nWorks Cited\nCDC. Sleep. 2020.", lines: ["Works Cited", "CDC. Sleep. 2020."], hint: {} });
  assert.equal(X.entryAfterPlan('It ended. He said, "Start later."', null, "E.", "Works Cited").find, 'He said, "Start later."', "a closing quote stays with its sentence");
});

test("a line the text has twice: the last copy is the one meant, since a list is the text's last part", () => {
  const text = `${ADAMS} is quoted here.\nWorks Cited\n${ADAMS}`;
  const list = X.worksCitedBlock(text);
  assert.deepEqual(plain(X.entryAfterPlan(text, list, "Zz. Z. 2024.", "Works Cited").hint), { occurrences: 2, occurrence: 1 });
});

test("nothing to go after, or nothing to add: no plan", () => {
  assert.equal(X.entryAfterPlan("", null, "E.", "Works Cited"), null);
  assert.equal(X.entryAfterPlan(ESSAY, null, "", "Works Cited"), null);
  assert.equal(X.entryAfterPlan(ESSAY, null, "E.", ""), null, "no list and no heading to start one with");
});

test("wired: the no-API way waits for its line to be found, and a soft step's failure keeps what landed", () => {
  assert.match(SRC, /try \{ fresh = \(await freshHint\?\.\(\)\) \?\? null; \} catch \{ fresh = null; \}/);
  assert.match(SRC, /if \(!r\.ok && soft && \(tokens\.length \|\| untracked\)\) \{ softFail = \{ \.\.\.r, action: payload\.action \}; break; \}/);
  assert.match(SRC, /else if \(way === "mouse"\) steps\.push\(\{ \.\.\.afterStep, soft: true, freshHint: \(\) => revealLine\(after\) \}\);/);
  const reveal = sliceBetween(SRC, "    async function revealLine(after) {", "    /* \"Replace citation\"");
  assert.doesNotMatch(reveal, /docsEdit\(|runDocEdit|setSelection|postMessage/, "it only moves the view and measures");
  // Every consumer hands a soft failure over (2.21.118: a fix written against the text too, docApplyFit).
  assert.equal((SRC.match(/j\?\.softFailed \? handOver : null/g) || []).length, 3);
  assert.match(SRC, /if \(j\?\.softFailed && plan\.handOver\) plan\.pasteEntry = plan\.handOver;/);
});

test("a list headed the writer's way: the entry goes into it, never a second list under it", () => {
  // Owner, 2026-12-17: "how come tracely still doesnt add to work cited when there is clearly a word cited section".
  // Only Works Cited, References and Bibliography were read, so "Work Cited:" was no list and a second "Works Cited" was started after it.
  // A page break either side of the heading never mattered.
  const entry = 'Lee, Ann. "Sleep." 2019.';
  for (const head of ["Work Cited:", "Work Cited", "\fWork Cited:", "Work Cited:\f", "Sources:", "Citations", "Works Cited Page"]) {
    const text = `${ESSAY}\n${head}\n${ADAMS}\n${ZHOU}`;
    const list = X.worksCitedBlock(text);
    assert.ok(list, `${JSON.stringify(head)} is a list`);
    const p = plain(X.entryAfterPlan(text, list, entry, "Works Cited", X.refInsertBefore(list.entries, entry)));
    assert.deepEqual(p.lines, [entry], `${JSON.stringify(head)}: only the entry goes in`);
    assert.equal(p.find, ADAMS, `${JSON.stringify(head)}: in order, inside the list`);
  }
});
