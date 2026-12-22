/* A Doc with more than 40 findings underlines all of them (2.21.114).
 * Owner, 2026-12-21: a Doc of seventy-odd bulleted wrong facts, every one
 * saved as "false", high confidence, and only the first 40 underlined; a
 * tester: "i put a bullet point of 50 fake facts and it highlighted like 45
 * and left 5 out … they were all the bottom ones". requestDocsMarks sent at
 * most 40 sentences to be placed, because the page hook took at most 40
 * wants. The two caps are one number now, and it is no longer 40.
 * Reproduced on the Docs stand-in (50 facts, all false): on main the last ten
 * had no underline; on this branch every line on screen had one. */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const EXT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "extension");
const CONTENT = readFileSync(path.join(EXT, "content.js"), "utf8");
const HOOK = readFileSync(path.join(EXT, "docs-hook.js"), "utf8");

function body(src, head) {
  const at = src.indexOf(head);
  assert.ok(at >= 0, `${head} not found`);
  let depth = 0;
  for (let i = src.indexOf("{", at); i < src.length; i++) {
    if (src[i] === "{") depth++;
    else if (src[i] === "}" && --depth === 0) return src.slice(at, i + 1);
  }
  throw new Error(`${head} never closes`);
}

const marks = body(CONTENT, "function requestDocsMarks()");
const cap = Number(marks.match(/const DOC_MARKS_MAX = (\d+);/)?.[1]);

test("a pass places far more than 40 marks", () => {
  assert.ok(cap >= 200, `DOC_MARKS_MAX is ${cap}`);
  assert.match(marks, /currentIssues\(\)[^;]*\.slice\(0, DOC_MARKS_MAX\)/);
  assert.doesNotMatch(marks, /\.slice\(0, 40\)/);
  // The citation notes share what the findings leave, never a fixed 40.
  assert.match(marks, /DOC_MARKS_MAX - issues\.length/);
  assert.doesNotMatch(marks, /\b40 - issues\.length/);
});

test("the page hook takes as many wants as content.js sends", () => {
  const listener = HOOK.slice(HOOK.indexOf('ev.data?.type !== "tracely-docs-locate"'));
  const hookCap = Number(listener.match(/ev\.data\.wants : \[\]\)\s*\.slice\(0, (\d+)\)/)?.[1]);
  assert.equal(hookCap, cap, "the hook's cap and DOC_MARKS_MAX drifted apart");
});
