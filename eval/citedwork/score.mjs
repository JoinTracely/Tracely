// Scores a run of eval/citedwork/run.mjs. Free: it reads the file.
//
// The number that decides is LOST: a real citation whose own work (the one
// eval/citedwork/works.json names) was offered and the model called "not".
// Each one hides a student's real source. The bar to switch
// FEATURES.citedCheck on is none lost, and the invented citations caught.
//
// The first run (2026-12-20) scored "lost" as any record by the cited
// authors called "not". All 24 it listed were the same authors' other works,
// which is what the check is for, so a record is now the cited work only when
// its title matches works.json.
//
//   node eval/citedwork/score.mjs eval/citedwork/runs/<date>.json [--verbose]
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const file = process.argv[2]
if (!file) { console.error('usage: node eval/citedwork/score.mjs <run.json> [--verbose]'); process.exit(2) }
const verbose = process.argv.includes('--verbose')
const { meta, results } = JSON.parse(readFileSync(file, 'utf8'))
const WORKS = JSON.parse(readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), 'works.json'), 'utf8')).works

const t = {
  real: { n: 0, found: 0, offered: 0, kept: 0, lost: [], others: 0, othersNot: 0, othersIs: [] },
  fabricated: { n: 0, found: 0, caught: 0, missed: [] },
  calls: 0, cached: 0, failed: [],
}
for (const r of Object.values(results)) {
  const side = t[r.label]
  if (!side) continue
  side.n++
  if (!r.works?.length) continue
  side.found++
  if (!r.ok || !Array.isArray(r.fits)) { t.failed.push(r.id); continue }
  t.calls++
  if (r.cached) t.cached++
  const fit = (w) => r.fits.find((f) => f.id === w.id) ?? { fit: 'unsure', reason: '' }
  if (r.label === 'real') {
    const own = WORKS[r.id] ? new RegExp(WORKS[r.id], 'i') : null
    const mine = r.works.filter((w) => own?.test(w.title))
    if (mine.length) {
      t.real.offered++
      // Kept when any record of the cited work is still offered.
      if (mine.some((w) => fit(w).fit !== 'not')) t.real.kept++
      else t.real.lost.push(`${r.id} ${r.citation}: ${mine.map((w) => `"${w.title}" (${w.year}) — ${fit(w).reason}`).join('; ')}`)
    }
    for (const w of r.works.filter((x) => !mine.includes(x))) {
      t.real.others++
      if (fit(w).fit === 'not') t.real.othersNot++
      else if (fit(w).fit === 'is') t.real.othersIs.push(`${r.id} ${r.citation}: "${w.title}" (${w.year})`)
    }
  } else if (r.works.every((w) => fit(w).fit === 'not')) t.fabricated.caught++
  else t.fabricated.missed.push(`${r.id} ${r.citation}: ${r.works.map((w) => `"${w.title}" (${w.year}) ${fit(w).fit}`).join('; ')}`)
  if (verbose) console.log(`${r.id} ${r.citation}\n${r.works.map((w) => `   ${fit(w).fit.padEnd(6)} ${w.title} (${w.year})${fit(w).reason ? ` — ${fit(w).reason}` : ''}`).join('\n')}`)
}

console.log(`${meta?.what ?? ''} · ${meta?.base ?? ''} · harness ${meta?.harnessCommit ?? '?'}`)
console.log(`
real citations (${t.real.n}), ${t.real.found} found something
  the cited work among the records       ${t.real.offered}
    kept (is or unsure)                   ${t.real.kept}
    LOST (every copy called "not")        ${t.real.lost.length}
  the same authors' other works offered  ${t.real.others}
    called "not" (left out)               ${t.real.othersNot}
    called "is" (still offered)           ${t.real.othersIs.length}
invented citations (${t.fabricated.n}), ${t.fabricated.found} found something
  every record called "not" (caught)     ${t.fabricated.caught}
  something left to cite (missed)        ${t.fabricated.missed.length}
model calls ${t.calls} (${t.cached} cached)${t.failed.length ? `, failed: ${t.failed.join(' ')}` : ''}`)
if (t.real.lost.length) console.log(`\nLOST — each hides a real source:\n  ${t.real.lost.join('\n  ')}`)
if (verbose && t.real.othersIs.length) console.log(`\nother works still offered as "is":\n  ${t.real.othersIs.join('\n  ')}`)
if (t.fabricated.missed.length) console.log(`\nmissed invented citations:\n  ${t.fabricated.missed.join('\n  ')}`)
