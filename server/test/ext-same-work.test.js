/* One work in two entries, and the list's own style (2.21.94). A practice
 * run, 2026-12-16: the writer's list had Carskadon twice and mixed APA with
 * MLA. refdup caught only entries equal word for word or sharing a DOI or a
 * link, and Cite in doc (citePlan) thought a work listed only when an entry
 * carried its DOI or link, which a student's entry seldom has. And the style
 * Tracely writes its own entry in came from the in-text citations and the
 * heading only, so three APA citations under "Works Cited" tied with the
 * heading, read as no style, and Tracely added an MLA entry to an APA list.
 * `sameWork`, `refTitle` and `refEntryStyle` sit beside the reference list's
 * helpers. The entries are real works; the essays are invented. */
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
  ${sliceBetween(SRC, "  // Bibliography block", "  function wireChrome(")}
  ({ sameWork, refTitle, refEntryStyle, referenceListIssues, docCitationStyle })`, vm.createContext({ URL }));

const APA = "Carskadon, M. A. (2011). Sleep in adolescents: The perfect storm. Pediatric Clinics of North America, 58(3), 637–647. https://doi.org/10.1016/j.pcl.2011.03.003";
const MLA = "Carskadon, Mary A. “Sleep in Adolescents: The Perfect Storm.” Pediatric Clinics of North America, vol. 58, no. 3, 2011, pp. 637-47.";
const CHICAGO = 'Carskadon, Mary A. "Sleep in Adolescents: The Perfect Storm." Pediatric Clinics of North America 58, no. 3 (2011): 637–47.';
const BOOK_MLA = "Carskadon, Mary A. Adolescent Sleep Patterns. Cambridge UP, 2002.";
const BOOK_APA = "Carskadon, M. A. (2002). Adolescent sleep patterns: Biological, social, and psychological influences. Cambridge University Press.";
const WS_APA = "Woods, H. C., & Scott, H. (2016). #Sleepyteens: Social media use in adolescence is associated with poor sleep quality, anxiety, depression and low self-esteem. Journal of Adolescence, 51, 41–49.";
const WS_MLA = "Woods, Heather Cleland, and Holly Scott. “#Sleepyteens: Social Media Use in Adolescence Is Associated with Poor Sleep Quality, Anxiety, Depression and Low Self-Esteem.” Journal of Adolescence, vol. 51, 2016, pp. 41-49.";
const KING = "Woods, Barbara. “King, Coretta Scott.” 2013.";
const WHO = (title, slug) => `World Health Organization. (2020). ${title}. https://www.who.int/news-room/fact-sheets/detail/${slug}`;

test("one work written in two styles is the same work; another work by the same author or body is not", () => {
  const same = [[APA, MLA], [APA, CHICAGO], [MLA, CHICAGO], [WS_APA, WS_MLA], [BOOK_MLA, BOOK_APA]];
  for (const [a, b] of same) {
    assert.equal(X.sameWork(a, b), true, `${a.slice(0, 40)} ~ ${b.slice(0, 40)}`);
    assert.equal(X.sameWork(b, a), true, "either way round");
  }
  const other = [
    [APA, BOOK_APA], // her 2002 book is not her 2011 article
    [WS_APA, KING], [WS_MLA, KING], // the practice run's wrong entry: a Woods, and "Scott" in its title
    [WHO("Mental health of adolescents", "adolescent-mental-health"), WHO("Mental health of older adults", "mental-health-of-older-adults")],
    [WHO("Mental health of adolescents", "adolescent-mental-health"), WHO("Mental health", "mental-health")],
    [APA, APA.replace("Carskadon, M. A.", "Wolfson, A. R.")],
  ];
  for (const [a, b] of other) assert.equal(X.sameWork(a, b), false, `${a.slice(0, 40)} ≁ ${b.slice(0, 40)}`);
  assert.equal(X.sameWork("Lee, Ann. Notes. 2001.", "Lee, Ann. Notes. 2001."), false, "no title of two words: never decided by the name alone");
});

test("the title is read from each style: quoted, after APA's (Year)., or after MLA's Author.", () => {
  assert.equal(X.refTitle(APA), "Sleep in adolescents: The perfect storm");
  assert.equal(X.refTitle(MLA), "Sleep in Adolescents: The Perfect Storm.");
  assert.equal(X.refTitle(BOOK_MLA), "Adolescent Sleep Patterns", "a middle initial's full stop ends the name");
  assert.equal(X.refTitle("Tolkien, J. R. R. The Hobbit. Allen and Unwin, 1937."), "The Hobbit");
  assert.equal(X.refTitle("Smith, John, et al. The Team Book. Zed, 2010."), "The Team Book");
  assert.equal(X.refTitle("Lee, Ann. 2019. Sleep and School. Press."), "Sleep and School", "Chicago author-date");
});

test("each entry's style: APA, Chicago, MLA, and IEEE as none of them", () => {
  assert.equal(X.refEntryStyle(APA), "apa");
  assert.equal(X.refEntryStyle("National Sleep Foundation. (2020, March 5). Teens and sleep. https://www.thensf.org/"), "apa");
  assert.equal(X.refEntryStyle(MLA), "mla");
  assert.equal(X.refEntryStyle(CHICAGO), "chicago");
  assert.equal(X.refEntryStyle("Lee, Ann. 2019. Sleep and School. Chicago: Press."), "chicago");
  assert.equal(X.refEntryStyle('[1] H. Lindqvist and M. Osei, "Fine particulate matter," Environmental Health Review, vol. 27, no. 3, pp. 201–215, 2019.'), null);
  assert.equal(X.refEntryStyle('H. Lindqvist and M. Osei, "Fine particulate matter," Env. Health Rev., vol. 27, pp. 201–215, 2019.'), null);
  assert.equal(X.refEntryStyle(BOOK_MLA), null, "an MLA book says nothing a style alone says");
});

const ESSAY = `Teenagers are sleeping less than they did a generation ago, and the consequences reach into the classroom. Biological changes in adolescence push the body clock later, while school still starts early (Carskadon, 2011). Heavy social media use at night is tied to poorer sleep quality (Woods & Scott, 2016). Short sleep is linked to lower grades and worse mood (Wolfson & Carskadon, 2003).`;
const APA_LIST = [APA, WS_APA, "Wolfson, A. R., & Carskadon, M. A. (2003). Understanding adolescents' sleep patterns and school performance: A critical appraisal. Sleep Medicine Reviews, 7(6), 491–506."];

test("Carskadon listed twice, once in APA and once in MLA: the later copy is the one to delete", () => {
  const text = `${ESSAY}\n\nWorks Cited\n${[...APA_LIST, MLA].join("\n")}`;
  const issues = Array.from(X.referenceListIssues(text), (i) => `${i.kind}: ${i.quote.slice(0, 30)}`);
  assert.deepEqual(issues, [`refdup: ${MLA.slice(0, 30)}`]);
  // The same list once over: nothing to say.
  assert.deepEqual(Array.from(X.referenceListIssues(`${ESSAY}\n\nWorks Cited\n${APA_LIST.join("\n")}`)), []);
});

test("APA citations under a Works Cited heading: the list's APA entries decide, so Tracely's entry is APA", () => {
  assert.equal(X.docCitationStyle(`${ESSAY}\n\nWorks Cited\n${APA_LIST.join("\n")}`), "apa");
  // Before 2.21.94: three APA citations against the heading's three for MLA, no style, and so MLA.
  assert.equal(X.docCitationStyle(`${ESSAY}\n\nWorks Cited\nCarskadon 2011.\nWoods and Scott 2016.\nWolfson 2003.`), null);
  // An MLA list under the same heading stays MLA, and an IEEE list counts for nothing.
  const mlaEssay = ESSAY.replace("(Carskadon, 2011)", "(Carskadon 640)").replace("(Woods & Scott, 2016)", "(Woods and Scott 45)").replace("(Wolfson & Carskadon, 2003)", "(Wolfson and Carskadon 495)");
  assert.equal(X.docCitationStyle(`${mlaEssay}\n\nWorks Cited\n${[MLA, WS_MLA].join("\n")}`), "mla");
  const ieee = `${ESSAY.replace(/ \([^)]*\)/g, " [1]")}\n\nREFERENCES\n[1] M. A. Carskadon, "Sleep in adolescents," Pediatr. Clin. North Am., vol. 58, no. 3, pp. 637–647, 2011.\n[2] H. C. Woods and H. Scott, "#Sleepyteens," J. Adolesc., vol. 51, pp. 41–49, 2016.`;
  assert.equal(X.docCitationStyle(ieee), "apa", "the heading's points only, as before");
});

test("wired: Cite in doc adds no entry for a work the list already has in another form, unless it rewrites the writer's own", () => {
  const plan = sliceBetween(SRC, "    async function citePlan(", "      const pasteEntry = entryLine && !over && !way ? handOver : null;");
  assert.match(plan, /const listed = Boolean\(list\?\.entries\.some\(\(l\) => \(urlKey && l\.includes\(urlKey\)\) \|\| \(doi && l\.includes\(doi\)\) \|\| \(!oldEntry && sameWork\(l, line \?\? styled\.ref\)\)\)\);/);
  assert.match(SRC, /seenEntries\.some\(\(e\) => sameWork\(e, entry\)\)\) out\.push\(\{ quote: entry, kind: "refdup" \}\);/);
});
