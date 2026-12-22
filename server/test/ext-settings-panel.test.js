/* Settings inside the panel (2.21.117). Owner, 2026-12-21: "when I click the
 * little settings icon, it opens a new little tab. I don't like that ... It
 * brings me to that on the widget". What must stay true:
 *   - it says and offers what the Settings page does (options.js);
 *   - every section is a page, and every control on it writes something;
 *   - a website the panel sits on cannot reach it: a closed root, no email,
 *     and no way to sign out, export or delete from there. */
import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { sliceBetween } from "./helpers/anchors.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const read = (f) => readFileSync(path.join(HERE, "..", "..", "extension", f), "utf8").replace(/\r\n/g, "\n");
const SRC = read("content.js"), OPTIONS = read("options.js"), WORKER = read("background.js");
const BLOCK = sliceBetween(SRC, "  /* ── Settings in the panel (2.21.117)", "  /* Only a person presses Tracely's buttons");
const plain = (v) => JSON.parse(JSON.stringify(v));

const kindsBlock = SRC.slice(SRC.indexOf("  const WRITING_KINDS = {"));
const titles = Object.fromEntries([...kindsBlock.slice(0, kindsBlock.indexOf("\n  };")).matchAll(/^\s{4}(\w+): WK\("([^"]+)"/gm)].map((m) => [m[1], m[2]]));

function load() {
  const ctx = vm.createContext({
    URL, JAKARTA: "sans-serif", CLOSE_SVG: "<svg></svg>", EXT_VERSION: "9.9.9", REF_HEADINGS: {}, STYLE_NAME: { mla: "MLA", apa: "APA", chicago: "Chicago" }, EVIDENCE_KIND: "",
    WRITING_KINDS: Object.fromEntries(Object.entries(titles).map(([k, title]) => [k, { title }])),
    esc: (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]),
    prefs: {}, PREF_DEFAULTS: {}, panelTogglers: new Set(), prefsListeners: new Set(), storageOnChanged() {}, storageGet() {}, extCall() {}, window: { addEventListener() {} }, document: { addEventListener() {} },
    chrome: { runtime: { getManifest: () => ({ version: "9.9.9" }) } }, MOTION_EASE: "ease", tier: {},
  });
  vm.runInContext(BLOCK, ctx);
  return (code) => vm.runInContext(code, ctx);
}

test("the panel's Settings says what the Settings page says", () => {
  const run = load();
  const page = vm.createContext({ URL });
  vm.runInContext(sliceBetween(OPTIONS, "const STRICT_LINE = {", "\n};") + "\n}; this.line = STRICT_LINE;", page);
  vm.runInContext(sliceBetween(OPTIONS, "const KIND_CHOICES = [", "\n];") + "\n]; this.kinds = KIND_CHOICES;", page);
  vm.runInContext(sliceBetween(OPTIONS, "function siteOf(input) {", "\n}\n") + "\n}; this.siteOf = siteOf;", page);
  assert.deepEqual(plain(run("SET_STRICT_LINE")), plain(page.line), "How strict");
  assert.deepEqual(plain(run("SET_KINDS.map((k) => [k, WRITING_KINDS[k].title])")), plain(page.kinds), "My writing is usually");
  for (const s of ["https://www.Wikipedia.org/x", "notion.so", "not a site", "", "a.b.c/d?e", "http://localhost", "ftp://x.org"]) {
    assert.equal(run(`siteOf(${JSON.stringify(s)})`), page.siteOf(s), s);
  }
});

test("every section is a page, in sentence case, with nothing left undrawn", () => {
  const run = load();
  const pages = plain(run("SETTINGS_PAGES.map((p) => p[0])"));
  assert.deepEqual(pages, ["general", "checking", "citations", "account", "privacy", "help"]);
  for (const p of ["list", ...pages]) {
    const html = run(`settingsPageHtml(${JSON.stringify(p)})`);
    assert.ok(html.length > 200, p);
    assert.doesNotMatch(html, /undefined|\[object|NaN/, p);
    assert.doesNotMatch(html.replace(/<svg[\s\S]*?<\/svg>/g, "").replace(/<[^>]+>/g, " "), /\b[A-Z]{4,}\b/, `${p}: no capitals (owner)`);
  }
  const list = run('settingsPageHtml("list")');
  for (const p of pages) assert.match(list, new RegExp(`data-page="${p}"`));
});

test("every button a page draws does something", () => {
  const run = load();
  const all = plain(run('["list", ...SETTINGS_PAGES.map((p) => p[0])].map((p) => settingsPageHtml(p)).join("")'))
    + ["", "free", "student", "pro"].map((plan) => run(`accountHtml({ ok: true, signedIn: ${plan !== ""}, plan: ${JSON.stringify(plan || "free")}, limits: null, usage: null })`)).join("");
  const acts = new Set([...all.matchAll(/data-act="(\w+)"/g)].map((m) => m[1]));
  assert.ok(acts.size > 6);
  for (const a of acts) assert.match(BLOCK, new RegExp(`\\b${a}: (?:async )?\\(`), `nothing handles "${a}"`);
});

test("a website the panel sits on cannot reach Settings", () => {
  assert.match(BLOCK, /attachShadow\(\{ mode: "closed" \}\)/);
  assert.doesNotMatch(BLOCK, /attachShadow\(\{ mode: "open" \}\)/);
  // No email, and nothing that signs out, exports or deletes: those are on Tracely's own page, one button away.
  for (const m of BLOCK.matchAll(/type: "(tracely-[\w-]+)"/g)) assert.doesNotMatch(m[1], /sign-?out|delete|export|logout/, m[1]);
  assert.doesNotMatch(BLOCK.replace("info@jointracely.com", ""), /\bemail\b[^"`']*\$\{|\.email\b/);
  const run = load();
  assert.doesNotMatch(run('accountHtml({ ok: true, signedIn: true, email: "sam@example.com", plan: "student", limits: null, usage: null })'), /example\.com/);
});

test("the gear opens it in the panel, never a tab", () => {
  assert.match(SRC, /getElementById\("panelSettings"\)[\s\S]{0,120}showSettings\(shadow\)/);
});

test("the worker reads the panel's shortcut, and opens Chrome's own page to change it", async () => {
  const code = sliceBetween(WORKER, '  if (msg?.type === "tracely-shortcut") {', "    return true; // async sendResponse\n  }") + "    return true;\n  }";
  const ask = (msg) => new Promise((resolve) => {
    const opened = [];
    const ctx = vm.createContext({ msg, sendResponse: (r) => resolve({ r: plain(r), opened }), chrome: { tabs: { create: async (o) => opened.push(o.url) }, commands: { getAll: async () => [{ name: "toggle-panel", shortcut: "Alt+Shift+K" }] } } });
    vm.runInContext(`(() => { ${code} })()`, ctx);
  });
  assert.deepEqual(await ask({ type: "tracely-shortcut" }), { r: { ok: true, key: "Alt+Shift+K" }, opened: [] });
  assert.deepEqual((await ask({ type: "tracely-shortcut", change: true, url: "https://evil.example" })).opened, ["chrome://extensions/shortcuts"], "the address is ours, never the message's");
});
