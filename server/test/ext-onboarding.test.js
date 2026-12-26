/* The extension's first page (extension/onboarding.html, onboarding.js), which
 * background.js opens on a first install (ext-welcome-tab.test.js). Owner,
 * 2026-12-25: "Follows the Figma screens on first install, with Google sign-in
 * only". Held here: what it may ask for, change and send, and that what it
 * shows of the extension is still what the extension says. */
import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const EXT = path.join(HERE, "..", "..", "extension");
const read = (f) => readFileSync(path.join(EXT, f), "utf8").replace(/\r\n/g, "\n");
const HTML = read("onboarding.html"), JS = read("onboarding.js"), CONTENT = read("content.js"), WORKER = read("background.js");
const CODE = JS.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

/** One screen's own code, out of DRAW. */
const screen = (name) => {
  const at = JS.indexOf(`\n    ${name}() {`);
  assert.ok(at > 0, `no screen called ${name}`);
  return JS.slice(at, JS.indexOf("\n    },\n", at));
};

/** The page's own words and citations, run as they are (everything above "the paper is drawn"). */
function words(me = {}, now = "2026-12-24T12:00:00") {
  const from = JS.indexOf("  const tidy = "), to = JS.indexOf("  const you = () =>");
  assert.ok(from > 0 && to > from);
  const plain = (kids) => (Array.isArray(kids) ? kids : [kids]).join("");
  const ctx = vm.createContext({
    me: { first: "", last: "", role: "", style: "", ...me },
    h: (tag, attrs, ...kids) => plain(kids.flat()),
    Date: class extends Date { constructor() { super(now); } },
  });
  const out = vm.runInContext(`(() => {${JS.slice(from, to)}; return { ROLES, STYLES, HEADINGS, FOUND, style, styleName, ownWork, wikiEntry, wikiMarker, foundEntry }; })()`, ctx);
  return { ...out, own: (s) => plain(out.ownWork(s).entry()), wiki: (s) => plain(out.wikiEntry(s)), found: (s, id) => plain(out.foundEntry(s, out.FOUND.find((f) => f[0] === id))) };
}

test("sign-in is Google and nothing else", () => {
  const signin = screen("signin");
  assert.match(signin, /Continue with Google/);
  assert.doesNotMatch(signin, /SSO|email|password|Apple/i);
  assert.doesNotMatch(signin, /h\("input"/);
  assert.match(signin, /Under 18\? You need a parent or guardian's permission\./);
});

test("a refused or closed Google window never ends the first run", () => {
  const signIn = JS.slice(JS.indexOf("  async function signIn()"), JS.indexOf("  /** One press on one answer"));
  assert.match(signIn, /Continue without an account", \(\) => go\("name"\)/);
});

test("Docs is turned on only by its own button, on the screen that says what is sent", () => {
  const sends = /const SENDS = "([^"]+)"/.exec(JS)[1];
  assert.ok(CONTENT.includes(sends), "the words must be the ones on the card in the Doc (DOCS_CONSENT_TEXT)");
  assert.match(screen("docs"), /p\("", SENDS\)/);
  assert.match(JS.slice(JS.indexOf("  function askCard()"), JS.indexOf("  const pill =")), /SENDS/);
  assert.equal(CODE.match(/docsEnabled: true/g).length, 1);
  assert.match(JS.slice(JS.indexOf("  async function turnOn()"), JS.indexOf("  async function notNow()")), /docsEnabled: true/);
  assert.doesNotMatch(screen("ready"), /turnOn/, "the pill on the last screen asks again first");
});

test("it writes the style and Docs, and keeps the name in the tab", () => {
  const written = [...CODE.matchAll(/storage\.local\.set\(\{ (\w+)/g)].map((m) => m[1]);
  assert.deepEqual([...new Set(written)].sort(), ["docsEnabled", "prefs"]);
  assert.doesNotMatch(CODE, /localStorage|storage\.sync/);
  const sent = [...CODE.matchAll(/ask\(\{ type: "([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual([...new Set(sent)].sort(), ["tracely-api", "tracely-shortcut", "tracely-signIn", "tracely-welcome-here"]);
  for (const type of sent) assert.ok(WORKER.includes(`"${type}"`), `background.js does not answer ${type}`);
  assert.equal(CODE.match(/"tracely-api"/g).length, 1);
  assert.match(CODE, /path: "\/api\/onboard\/event", body: \{ step: found\[0\], src: "extension" \}/, "one fixed word, and nothing they typed");
  assert.doesNotMatch(CODE, /\bfetch\(|XMLHttpRequest|sendBeacon/);
});

/* Owner, 2026-12-25: "it glitches for a bit for some reason and then loads".
 * The page stood half empty until the server answered, then the paper slid. */
test("it opens whole, and waits for nothing but this computer", () => {
  const opening = CODE.slice(CODE.indexOf("async function signedInHere()"));
  assert.match(opening, /chrome\.storage\.local\.get\(\{ authToken: "" \}\)/);
  assert.doesNotMatch(opening, /\bask\(/, "the worker's answer waits for the server");
  assert.match(HTML, /<body class="opening">/);
  assert.match(HTML, /\.opening \.logo, \.opening \.panel canvas, \.opening \.hold \{ opacity: 0; \}/);
  assert.match(HTML, /\.opening \.sheets, \.opening \.gbar \{ transition: none; \}/, "the paper is placed, not slid");
  const drawn = opening.indexOf("go(me.step, true);"), placed = opening.indexOf("sheets.offsetWidth"), shown = opening.indexOf('classList.remove("opening")');
  assert.ok(drawn > 0 && placed > drawn && shown > placed, "drawn, laid out, then shown");
});

test("the styles are the extension's, under its own headings", () => {
  const { STYLES, HEADINGS } = words();
  const theirs = [.../const CITE_STYLES = (\[.*\]);/.exec(CONTENT)[1].matchAll(/\["(\w+)"/g)].map((m) => m[1]);
  assert.deepEqual([...STYLES.map((s) => s[0])].sort(), theirs.sort());
  const heads = vm.runInNewContext(`(${/const REF_HEADINGS = (\{.*?\});/.exec(CONTENT)[1]})`);
  assert.deepEqual({ ...HEADINGS }, { ...heads });
  assert.match(CODE, /saveCiteStyle\(choice === "match" \? "match" : style\(\)\)/);
});

test("how they found it is counted in words the server knows", async () => {
  const src = readFileSync(path.join(HERE, "..", "lib", "onboard.js"), "utf8");
  const steps = /export const STEPS = new Set\(\[([\s\S]*?)\]\);/.exec(src)[1];
  const { FOUND } = words();
  assert.equal(FOUND.length, 8);
  for (const [step] of FOUND) assert.ok(steps.includes(`"${step}"`), `lib/onboard.js STEPS has no ${step}: the answer would be dropped`);
  assert.match(WORKER, /API_PATHS = new Set\(\[[^\]]*"\/api\/onboard\/event"/);
});

test("their own paper is cited the way they write", () => {
  const dana = { first: "Dana", last: "Rivera", role: "student" };
  assert.equal(words(dana).own("mla"), "Rivera, Dana. “Who Is the Real Monster?” 2026. Student essay.");
  assert.equal(words(dana).own("apa"), "Rivera, D. (2026). Who is the real monster? [Unpublished student essay].");
  assert.equal(words(dana).own("chicago"), "Rivera, Dana. 2026. “Who Is the Real Monster?” Student essay.");
  assert.equal(words({ ...dana, first: "Dana Mae", role: "researcher" }).own("apa"), "Rivera, D. M. (2026). Who is the real monster? [Unpublished manuscript].");
  assert.equal(words({ ...dana, first: "" }).own("mla"), "Rivera. “Who Is the Real Monster?” 2026. Student essay.");
  assert.equal(words({ first: "Dana" }).own("mla"), "Shelley, Mary. Frankenstein; or, The Modern Prometheus. Lackington, 1818.", "no last name to file it under");
});

test("each kind of writer starts on a style, and another answer starts over", () => {
  const starts = Object.fromEntries(words().ROLES.map(([id]) => [id, words({ role: id }).style()]));
  assert.deepEqual(starts, { student: "mla", teacher: "mla", researcher: "apa", journalist: "chicago", professional: "apa", other: "mla" });
  for (const r of words().ROLES) if (r[0] !== "other") assert.ok(r[3].includes({ mla: "MLA", apa: "APA", chicago: "Chicago" }[r[4]]), r[3]);
  assert.equal(words({ role: "student", style: "apa" }).style(), "apa", "what they pick wins");
});

test("the source line they add is right in every style, with and without a name", () => {
  const dana = { first: "Dana", last: "Rivera" };
  assert.equal(words(dana).found("mla", "heard_instagram"), "Rivera, Dana. “How I Found Tracely.” Instagram, 24 Dec. 2026.");
  assert.equal(words(dana).found("apa", "heard_google"), "Rivera, D. (2026, December 24). How I found Tracely. Google.");
  assert.equal(words(dana).found("chicago", "heard_ai"), "Rivera, Dana. 2026. “How I Found Tracely.” An AI chatbot, December 24, 2026.");
  assert.equal(words().found("mla", "heard_friend"), "“How I Found Tracely.” A friend, 24 Dec. 2026.");
  assert.equal(words().found("apa", "heard_teacher"), "How I found Tracely. (2026, December 24). A teacher.");
  assert.equal(words().found("chicago", "heard_other"), "“How I Found Tracely.” Somewhere else, December 24, 2026.");
});

test("everything it uses is in the package, and Chrome's rules for such a page are kept", () => {
  assert.doesNotMatch(HTML, /<script(?![^>]*\bsrc="onboarding\.js")/, "an inline script never runs on an extension page");
  assert.doesNotMatch(HTML, /\son\w+="/);
  for (const [, url] of HTML.matchAll(/(?:src|href)="([^"#]+)"|url\("([^"]+)"\)/g)) if (url) assert.ok(existsSync(path.join(EXT, url)), url);
  for (const [, url] of HTML.matchAll(/url\("([^"]+)"\)/g)) assert.ok(existsSync(path.join(EXT, url)), url);
  assert.doesNotMatch(HTML, /https?:\/\//);
  const links = new Set([...CODE.matchAll(/https:\/\/[\w.]+/g)].map((m) => m[0]));
  assert.deepEqual([...links].sort(), ["https://docs.google.com", "https://www.jointracely.com"]);
  const licence = read("fonts/OFL.txt");
  for (const f of readdirSync(path.join(EXT, "fonts"))) if (f !== "OFL.txt") assert.ok(licence.includes(f), `fonts/OFL.txt does not name ${f}`);
  assert.match(licence, /SIL OPEN FONT LICENSE Version 1\.1/);
});

test("every icon and place the page asks for is there", () => {
  const ids = new Set([...HTML.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]));
  for (const [, id] of CODE.matchAll(/\bicon\("(\w+)"/g)) assert.ok(ids.has(id), `no #${id} in onboarding.html`);
  for (const [, id] of HTML.matchAll(/<use href="#(\w+)"/g)) assert.ok(ids.has(id), `no #${id}`);
  for (const [, id] of CODE.matchAll(/\$\("(\w+)"\)/g)) if (id !== "useStyle") assert.ok(ids.has(id), `no #${id}`);
});

test("the orange's characters rest as the design has them, wave, and gather under the mouse", () => {
  const at = CODE.indexOf("const GRID = ["), field = CODE.slice(at, CODE.indexOf("function wakeField()"));
  const draws = (clock, heat) => {
    const seen = [], pen = { clearRect() {}, fillText() {}, drawImage: (_, sx, __, w, ___, x, y) => seen.push([sx / w, Math.round(x / 10), Math.round(y / 10)]) };
    const pad = { getContext: () => pen };
    const run = new Function("$", "h", "devicePixelRatio", `${field}; cutField(711, 500); return (c, m) => { clock = c; Object.assign(mouse, m); drawField(); };`)(() => pad, () => pad, 1);
    seen.length = 0;
    run(clock, { x: 35, y: 30, heat });
    return seen;
  };
  const near = (seen) => seen.filter(([, x, y]) => Math.hypot(x - 35, y - 30) < 6).length;
  const rest = draws(0, 0);
  assert.ok(rest.length > 300, "the top of the orange is covered");
  assert.ok(rest.every(([mark]) => mark >= 0 && mark < 9 && Number.isInteger(mark)));
  assert.notDeepEqual(draws(3, 0), rest, "they move with time");
  assert.equal(near(rest), 0, "the paper's part is empty");
  assert.ok(near(draws(0, 1)) > 60, "and fills under the mouse");
});

test("a typed name is only ever text", () => {
  assert.equal((CODE.match(/innerHTML/g) ?? []).length, 1, "only the ruler, which holds nothing typed");
  assert.match(CODE, /\$\("rule"\)\.innerHTML/);
  assert.doesNotMatch(CODE, /insertAdjacentHTML|outerHTML|document\.write/);
});
