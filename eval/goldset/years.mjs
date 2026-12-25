// The year rule (server/lib/claimFigures.js yearsShown), measured on what
// luna said and on pairs people graded. Free: no model, no network.
//
//   node eval/goldset/years.mjs [--detail]
//
// years.json holds the sentences, the years each source shows (never its
// text) and luna's verdicts: `sent` is what she was sent in the paid run,
// `shown` what the server's three passages show today. Two rules are compared:
//   A  the source nowhere shows a year the sentence states: its text, title or
//      own date. The rule the server applies.
//   B  A, and the quote itself shows another year. Narrower.
import { readFileSync } from "node:fs";
import { yearsOf, yearsShown } from "../../server/lib/claimFigures.js";

const { meta, wice, gold } = JSON.parse(readFileSync(new URL("years.json", import.meta.url), "utf8"));
const detail = process.argv.includes("--detail");
const A = (r, shown = r.shown) => !yearsShown(r.claim, `${shown}\n${r.own ?? ""}`).ok;
const B = (r, shown = r.shown) => A(r, shown) && (r.quoteYears ?? "").split(/\s+/).filter(Boolean).some((y) => !yearsOf(r.claim).some((c) => c.year === Number(y.slice(0, 4))));
const of = (list, f) => `${String(list.filter(f).length).padStart(3)} of ${list.length}`;

const asked = wice.filter((r) => r.luna);
const slips = asked.filter((r) => r.wrong && r.luna === "backs");
const good = asked.filter((r) => !r.wrong && r.luna === "backs");
console.log(`luna, ${meta.luna.startedAt.slice(0, 10)}, ${meta.luna.calls} calls, ${meta.luna.cents} cents`);
console.log(`  wrong years she backs    before ${of(asked.filter((r) => r.wrong), (r) => r.luna === "backs")}   after A ${slips.filter((r) => !A(r, r.sent)).length}   after B ${slips.filter((r) => !B(r, r.sent)).length}`);
console.log(`  good sources she backs   before ${of(asked.filter((r) => !r.wrong), (r) => r.luna === "backs")}    after A ${good.filter((r) => !A(r, r.sent)).length}   after B ${good.filter((r) => !B(r, r.sent)).length}`);
console.log(`her recorded backs on the gold claims with a year: A drops ${of(gold, (r) => A(r))}, B drops ${of(gold, (r) => B(r))} (${gold.filter((r) => r.extra).length} given with a passage since dropped in view)`);
console.log("every graded pair with a year, whatever a judge says of it");
console.log(`  wrong years              A drops ${of(wice.filter((r) => r.wrong), (r) => A(r))}`);
console.log(`  good sources             A drops ${of(wice.filter((r) => !r.wrong), (r) => A(r))}`);
if (detail) {
  for (const [name, list] of [["slip", slips], ["good source A drops", [...wice.filter((r) => !r.wrong && A(r)), ...gold.filter((r) => A(r))]], ["wrong year A misses", wice.filter((r) => r.wrong && !A(r))]]) {
    console.log(`\n${name}: ${list.length}`);
    for (const r of list) console.log(`  ${r.id ?? r.key}${r.was ? ` ${r.was}>${r.now}` : ""} [A ${A(r) ? "drops" : "keeps"}${r.quoteYears !== undefined ? `, B ${B(r) ? "drops" : "keeps"}` : ""}] shows ${r.shown || "no year"}${r.own ? `, dated ${r.own}` : ""}\n     ${r.claim.slice(0, 200)}`);
  }
}
