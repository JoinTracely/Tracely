// The recency rule (server/lib/claimRecency.js staleFor), measured free: no
// model, no network.
//
//   node eval/goldset/recency.mjs
//
// 1. Every recorded lookup in eval/: each backing source on a sentence the
//    rule reads as about the latest of something, counted from the run's own
//    date. What it prints under "dropped" would have lost its backing.
// 2. The repo's invented writing (server/test/fixtures, eval/models
//    checksets): how many sentences carry each word the rule reads.
// 2026-12-21, before it shipped: 78 recorded claims, none it reads; one
// sentence of 22,014 ("newest intake first", a list heading).
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { timeBound, staleFor } from "../../server/lib/claimRecency.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const dirs = ["eval/goldset/runs", "eval/fabrication/runs", "eval/models/results", "eval/lookup/runs", "eval/citefit/runs", "eval/citedwork/runs"];
const files = [];
const walk = (d) => { let e; try { e = readdirSync(d, { withFileTypes: true }); } catch { return; } for (const x of e) { const p = join(d, x.name); if (x.isDirectory()) walk(p); else if (x.name.endsWith(".json")) files.push(p); } };
for (const d of dirs) walk(join(ROOT, d));
let claims = 0, timed = 0, backs = 0, timedBacks = 0; const dropped = [];
const seen = new Set();
for (const f of files) {
  let j; try { j = JSON.parse(readFileSync(f, "utf8")); } catch { continue; }
  const date = (f.match(/(\d{4}-\d{2}-\d{2})/) || [])[1];
  if (!date) continue;
  const now = new Date(date + "T12:00:00Z");
  const visit = (o, claim) => {
    if (!o || typeof o !== "object") return;
    if (Array.isArray(o)) { for (const x of o) visit(x, claim); return; }
    const c = typeof o.claim === "string" ? o.claim : typeof o.sentence === "string" ? o.sentence : claim;
    if (Array.isArray(o.sources) && c) {
      const key = f + "|" + c;
      if (!seen.has(key)) { seen.add(key); claims++; if (timeBound(c)) timed++; }
      for (const s of o.sources) {
        if (s?.stance !== "supports" || s.verified === false) continue;
        backs++;
        if (timeBound(c)) { timedBacks++; const st = staleFor(c, s, now); if (st) dropped.push({ f: f.slice(ROOT.length + 1), c, src: s.publisher || s.title, date: s.date || s.year, ...st }); }
      }
    }
    for (const v of Object.values(o)) if (v && typeof v === "object") visit(v, c);
  };
  visit(j, null);
}
console.log({ files: files.length, claims, timedClaims: timed, backingSources: backs, backingOnTimedClaims: timedBacks, dropped: dropped.length });
for (const d of dropped.slice(0, 30)) console.log(`- [${d.word}, ${d.days}d] ${d.c.slice(0, 120)} | ${String(d.src).slice(0, 40)} ${d.date} | ${d.f}`);

// ── 2. the repo's writing
const texts = [];
const fx = join(ROOT, "server/test/fixtures");
for (const f of readdirSync(fx).filter((x) => x.endsWith(".js"))) {
  try { const m = await import("file:///" + join(fx, f).replace(/\\/g, "/")); const grab = (v) => { if (typeof v === "string" && v.length > 200) texts.push(v); else if (v && typeof v === "object") for (const x of Object.values(v)) grab(x); }; grab(m); } catch {}
}
for (const f of readdirSync(join(ROOT, "eval/models")).filter((x) => /^checkset.*\.json$/.test(x))) {
  const j = JSON.parse(readFileSync(join(ROOT, "eval/models", f), "utf8"));
  for (const e of j.essays ?? []) texts.push((e.sentences ?? []).map((s) => s.text).join(" "));
}
const sents = new Set();
for (const t of texts) for (const s of t.split(/(?<=[.!?])\s+|\n+/)) { const x = s.trim(); if (x.split(/\s+/).length >= 5) sents.add(x); }
const by = {}; const ex = {};
for (const s of sents) { const w = timeBound(s); if (!w) continue; by[w] = (by[w] || 0) + 1; (ex[w] ||= []).push(s); }
console.log({ documents: texts.length, sentences: sents.size, withTimeWord: Object.values(by).reduce((a, b) => a + b, 0) }, by);
for (const [w, list] of Object.entries(ex)) { console.log(`\n${w}:`); for (const s of list.filter((_, i) => i % Math.max(1, Math.floor(list.length / 8)) === 0).slice(0, 8)) console.log("  -", s.slice(0, 140)); }
