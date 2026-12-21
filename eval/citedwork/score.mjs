// Scores a run of eval/citedwork/run.mjs. Free: it reads the file.
//
// The number that decides is LOST: a real citation whose own work (a record
// by every cited author) the model called "not". Each one hides a student's
// real source. The bar to switch FEATURES.citedCheck on is no lost citation
// that isn't explained by a wrong record (the lookup's record by those names
// being another work), and the invented citations caught.
//
//   node eval/citedwork/score.mjs eval/citedwork/runs/<date>.json [--verbose]
import { readFileSync } from 'node:fs'

const file = process.argv[2]
if (!file) { console.error('usage: node eval/citedwork/score.mjs <run.json> [--verbose]'); process.exit(2) }
const verbose = process.argv.includes('--verbose')
const { meta, results } = JSON.parse(readFileSync(file, 'utf8'))

const fold = (s) => String(s ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
const family = (name) => fold(String(name).trim().split(/\s+/).pop())
const byCited = (work, surnames) => surnames.every((s) => (work.authors ?? []).some((a) => family(a) === fold(s)))

const t = {
  real: { n: 0, found: 0, ownOffered: 0, ownKept: 0, lost: [], otherOffered: 0, otherCaught: 0 },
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
    for (const w of r.works) {
      const f = fit(w)
      if (byCited(w, r.surnames)) {
        t.real.ownOffered++
        if (f.fit === 'not') t.real.lost.push(`${r.id} ${r.citation}: "${w.title}" (${w.year}) — ${f.reason}`)
        else t.real.ownKept++
      } else {
        t.real.otherOffered++
        if (f.fit === 'not') t.real.otherCaught++
      }
    }
  } else if (r.works.every((w) => fit(w).fit === 'not')) t.fabricated.caught++
  else t.fabricated.missed.push(`${r.id} ${r.citation}: ${r.works.map((w) => `"${w.title}" (${w.year}) ${fit(w).fit}`).join('; ')}`)
  if (verbose) console.log(`${r.id} ${r.citation}\n${r.works.map((w) => `   ${fit(w).fit.padEnd(6)} ${w.title} (${w.year}) ${w.authors.slice(0, 3).join(', ')}${fit(w).reason ? ` — ${fit(w).reason}` : ''}`).join('\n')}`)
}

console.log(`${meta?.what ?? ''} · ${meta?.base ?? ''} · harness ${meta?.harnessCommit ?? '?'}`)
console.log(`
real citations (${t.real.n}), ${t.real.found} found something
  records by the cited authors offered   ${t.real.ownOffered}
    kept (is or unsure)                   ${t.real.ownKept}
    LOST (called "not")                   ${t.real.lost.length}
  records by other authors offered       ${t.real.otherOffered}
    called "not"                          ${t.real.otherCaught}
invented citations (${t.fabricated.n}), ${t.fabricated.found} found something
  every record called "not" (caught)     ${t.fabricated.caught}
  something left to cite (missed)        ${t.fabricated.missed.length}
model calls ${t.calls} (${t.cached} cached)${t.failed.length ? `, failed: ${t.failed.join(' ')}` : ''}`)
if (t.real.lost.length) console.log(`\nLOST — each hides a real source:\n  ${t.real.lost.join('\n  ')}`)
if (t.fabricated.missed.length) console.log(`\nmissed invented citations:\n  ${t.fabricated.missed.join('\n  ')}`)
