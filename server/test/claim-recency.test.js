/* A sentence about what is latest, backed only by a source old enough that
 * something newer may have come since (server/lib/claimRecency.js). Owner,
 * 2026-12-20: "The pirate token was added in Fortnite's latest update." was
 * backed by an article of 2026-11-08 calling the token's mini-season
 * "current"; Fortnite Infinite had come out since. The excerpts here are the
 * live lookup's own receipt of 2026-12-21, or written for the test. */
import test from "node:test";
import assert from "node:assert/strict";
import { timeBound, sourceTime, staleFor, RECENT_DAYS } from "../lib/claimRecency.js";
import { applyVerdicts } from "../lib/sourceVerify.js";

const NOW = new Date("2026-12-21T06:00:00Z");
const PIRATE = "The pirate token was added in Fortnite’s latest update.";

test("the words that name the newest of something, and the ones that only look like it", () => {
  assert.equal(timeBound(PIRATE), "latest");
  assert.equal(timeBound("The newest iPhone has a titanium frame."), "newest");
  assert.equal(timeBound("This season, Fortnite added cars."), "this season");
  assert.equal(timeBound("Hand it in by Friday at the latest."), null, "a deadline");
  // Measured in the repo's writing: these mostly name what a year-old source still backs.
  for (const s of [
    "Most teenagers now fall asleep with a phone within arm's reach.",
    "Microplastics in drinking water do not seem to be a health risk at current levels.",
    "The most recent increase came from the Fair Minimum Wage Act, which Congress passed in 2009.",
    "The current president of France is Emmanuel Macron.",
    "Apple currently sells three iPhone models.",
    "The current through the resistor is 2 A.",
  ]) assert.equal(timeBound(s), null, s);
});

test("a source's date, else its month's last day, else its year's", () => {
  assert.equal(sourceTime({ date: "2026-11-08" }), Date.UTC(2026, 10, 8));
  assert.equal(sourceTime({ date: "2026-11-08T14:00:00Z" }), Date.UTC(2026, 10, 8));
  assert.equal(sourceTime({ date: "2026-02" }), Date.UTC(2026, 1, 28));
  assert.equal(sourceTime({ year: 2025 }), Date.UTC(2025, 11, 31));
  assert.equal(sourceTime({ date: "2024" }), Date.UTC(2024, 11, 31));
  assert.equal(sourceTime({}), null);
  assert.equal(sourceTime({ date: "last week" }), null);
});

test(`older than ${RECENT_DAYS} days is stale for a latest; newer, undated or this year's is not`, () => {
  assert.deepEqual(staleFor(PIRATE, { date: "2026-11-08" }, NOW), { word: "latest", days: 43 });
  assert.equal(staleFor(PIRATE, { date: "2026-12-12" }, NOW), null, "nine days old");
  assert.equal(staleFor(PIRATE, { date: "2026-11-21" }, NOW), null, "thirty days is still fresh");
  assert.equal(staleFor(PIRATE, { year: 2026 }, NOW), null, "this year, day unknown: it may be recent");
  assert.deepEqual(staleFor(PIRATE, { year: 2025 }, NOW), { word: "latest", days: 355 });
  assert.equal(staleFor(PIRATE, {}, NOW), null, "no date: the judge's word stands");
  assert.equal(staleFor("Fortnite added the pirate token in November 2026.", { date: "2026-11-08" }, NOW), null, "a dated claim is not about now");
});

test("the pirate token: an article of six weeks ago no longer backs the latest update; a fresh one still does", () => {
  const quote = "Pirate Shop Tokens were added to Fortnite as part of its current mini-season, Fortnite Treasure Hunters, which started on November 1";
  const sources = [{ stance: "context", date: "2026-11-08" }, { stance: "context", date: "2026-12-14" }];
  const evidence = [
    { i: 0, passages: [{ from: "page", text: `${quote}, and they can be earned from Sprites.` }] },
    { i: 1, passages: [{ from: "page", text: "The latest update added the Pirate Token back to the Item Shop." }] },
  ];
  const t = applyVerdicts(sources, evidence, [
    { id: 0, verdict: "backs", quote },
    { id: 1, verdict: "backs", quote: "The latest update added the Pirate Token back to the Item Shop." },
  ], PIRATE, NOW);
  assert.equal(t.stale, 1);
  assert.deepEqual(sources[0], { stance: "context", date: "2026-11-08", verified: true, readFrom: "page" }, "read, on the topic, no receipt");
  assert.equal(sources[1].stance, "supports", "nine days old: it can say what is latest");
});

test("a contradiction, a sentence not about the latest, and an older caller are untouched", () => {
  const evidence = [{ i: 0, passages: [{ from: "page", text: "Epic has not brought the Pirate Token back in the latest update." }] }];
  const refuting = [{ stance: "context", date: "2026-10-01" }];
  applyVerdicts(refuting, evidence, [{ id: 0, verdict: "contradicts", scope: "same", quote: "Epic has not brought the Pirate Token back in the latest update." }], PIRATE, NOW);
  assert.equal(refuting[0].stance, "refutes", "only a backs is held to its date");
  const plain = [{ stance: "context", date: "2026-10-01" }];
  applyVerdicts(plain, [{ i: 0, passages: [{ from: "page", text: "The pirate token was added to Fortnite in November 2026." }] }],
    [{ id: 0, verdict: "backs", quote: "The pirate token was added to Fortnite in November 2026." }], "The pirate token was added to Fortnite in November 2026.", NOW);
  assert.equal(plain[0].stance, "supports");
  const noClaim = [{ stance: "context", date: "2026-10-01" }];
  applyVerdicts(noClaim, evidence, [{ id: 0, verdict: "backs", quote: "Epic has not brought the Pirate Token back in the latest update." }]);
  assert.equal(noClaim[0].stance, "supports", "no claim given: the rule does not run");
});
