/* The extension's half of the security review (owner, 2026-12-20: "audit
   everything … Make sure everything is secure … Nothing can be hacked").
   A site can't reach the content script's own world, but it shares the DOM:
   it can name an element after a global (DOM clobbering), press buttons in
   the widget's open shadow root with .click(), and write its own
   localStorage. These pin what each of those can no longer do. The worker's
   half (localhost, sign-out, delete, the email) is in extension-beta.test.js. */
import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { sliceBetween } from "./helpers/anchors.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, "..", "..");
const SRC = readFileSync(path.join(ROOT, "extension", "content.js"), "utf8").replace(/\r\n/g, "\n");
const TRY_HTML = readFileSync(path.join(ROOT, "server", "public", "try.html"), "utf8");
const STORE_ID = "pkaihmliboboiafoodfaoflflcpipcnd";

function harnessIn({ chrome, harness }) {
  const ctx = vm.createContext({ window: { __tracelyHarness: harness } });
  if (chrome !== undefined) ctx.chrome = chrome;
  return vm.runInContext(`${sliceBetween(SRC, "  const REAL_EXTENSION =", "  const IS_DOCS =")}
    ({ REAL_EXTENSION, harness });`, ctx);
}

test("in the real extension a page can't switch Tracely into harness mode", () => {
  const clobbered = { tagName: "DIV", id: "__tracelyHarness" }; // what <div id="__tracelyHarness"> reads as
  const real = harnessIn({ chrome: { runtime: { id: STORE_ID } }, harness: clobbered });
  assert.equal(real.REAL_EXTENSION, true);
  assert.equal(real.harness, null, "an element on the page became the harness");
  const page = harnessIn({ harness: { getText: () => "" } });
  assert.equal(page.REAL_EXTENSION, false);
  assert.ok(page.harness, "a test page still gets its harness");
  const tryPage = harnessIn({ chrome: { runtime: { id: "tracely-demo" } } });
  assert.equal(tryPage.REAL_EXTENSION, false, "the try-out page's stand-in is not the extension");
});

function fakeTarget() {
  const on = {};
  return {
    on,
    addEventListener(type, fn) { (on[type] ??= []).push(fn); },
    fire(type, isTrusted) {
      const ev = { type, isTrusted, stopped: false, prevented: false, stopImmediatePropagation() { this.stopped = true; }, preventDefault() { this.prevented = true; } };
      for (const fn of on[type] ?? []) { fn(ev); if (ev.stopped) break; }
      return ev;
    },
  };
}

function trustedWorld(real) {
  return vm.runInContext(`const REAL_EXTENSION = ${real};
    ${sliceBetween(SRC, "  const TRUSTED_ONLY_EVENTS", "  /* A press is never lost to a redraw")}
    ({ trustedOnly, selfPress, TRUSTED_ONLY_EVENTS });`, vm.createContext({}));
}

test("only a person presses the widget's buttons; Tracely's own presses still go through", () => {
  const X = trustedWorld(true);
  for (const type of ["click", "pointerdown", "mousedown", "keydown", "submit", "input"]) assert.ok(X.TRUSTED_ONLY_EVENTS.includes(type), type);
  const t = fakeTarget();
  X.trustedOnly(t);
  const pressed = [];
  t.addEventListener("click", () => pressed.push("handler"));
  const synthetic = t.fire("click", false);
  assert.deepEqual(pressed, [], "a page's .click() reached the button's handler");
  assert.equal(synthetic.prevented, true);
  t.fire("click", true);
  assert.deepEqual(pressed, ["handler"], "a person's click is untouched");
  X.selfPress({ click: () => t.fire("click", false) });
  assert.deepEqual(pressed, ["handler", "handler"], "Tracely's own press (the sign-in replay, Enter on the launcher)");
  assert.throws(() => X.selfPress({ click: () => { throw new Error("gone"); } }));
  t.fire("click", false);
  assert.equal(pressed.length, 2, "selfPress leaves the guard on afterwards");

  const page = trustedWorld(false);
  const p = fakeTarget();
  page.trustedOnly(p);
  assert.deepEqual(Object.keys(p.on), [], "the try-out page and the tests press with .click(): no guard there");
});

test("the guard is on the widget and the Docs hover card, ahead of everything else", () => {
  const make = sliceBetween(SRC, "  function makeWidget() {", "  /* Only a person presses Tracely's buttons");
  assert.ok(make.indexOf("trustedOnly(shadow);") > 0 && make.indexOf("trustedOnly(shadow);") < make.indexOf("signInGate(e, shadow)"), "before Sign in first's own capture listener");
  assert.match(SRC, /trustedOnly\(popEl\);\n\s*popEl\.addEventListener\("click", popSignInGate, true\);/);
  // Every press Tracely makes itself goes through selfPress; a bare .click() in the code would be stopped in the extension.
  const code = SRC.split("\n").filter((l) => !/^\s*(\*|\/\/|\/\*)/.test(l));
  assert.deepEqual(code.filter((l) => /\.click\??\.?\(\)/.test(l) && !l.includes("el?.click?.()")), [], "a .click() outside selfPress");
  assert.match(TRY_HTML, /var runtime = \{ id: "tracely-demo"/, "the try-out page's stand-in id is not an extension id");
});

test("a site's own localStorage can't turn automatic checking on for itself", () => {
  const field = sliceBetween(SRC, "  function fieldMode() {", "    const siteEnabled = () => siteOn;");
  assert.match(field, /let siteOn = extStorage \? false : lsGet\(SITE_KEY\) === "1";/);
  assert.ok(!SRC.includes("migrate legacy opt-in"), "the legacy flag is migrated into enabledSites again");
  assert.ok(!/storageSet\(\{ enabledSites: \[\.\.\.list, location\.origin\] \}\)/.test(SRC));
});

test("a source's link opens only an http(s) address", () => {
  assert.ok(!SRC.includes('href="${esc(src.url)}"'), "a source link takes any scheme");
  assert.ok(!/window\.open\(src\.url/.test(SRC.replace(/if \(\/\^https\?:\\\/\\\/\/i\.test\(src\.url \?\? ""\)\) window\.open\(src\.url/g, "")), "window.open(src.url) without the check");
  const ok = (url) => /^https?:\/\//i.test(url ?? "");
  assert.equal(ok("javascript:alert(1)"), false);
  assert.equal(ok("data:text/html,x"), false);
  assert.equal(ok("HTTPS://example.org/a"), true);
});
