// Famous works cited by one surname and a year ("(Milgram, 1963)"): is the
// right one among the three records "Find the cited work" has checked?
// Free: Crossref and Open Library only, through server/lib/evidence.js as it
// is on this branch. No model, no key, two to three minutes (Crossref allows few at once).
//
// names.json has 72: 52 the ranking was chosen on ("ranked-on") and 20 written
// afterwards ("unseen"). Add to it; never drop a miss. The bar before a
// release: at least 60 of the 72. A lookup an index refused counts as a miss,
// so run it alone. A miss offers nothing wrong by itself (the check that
// follows, /api/cited-check, is the filter): it sends the writer to a source
// search instead.
//
// cites.json has 120 more, a third each by one name, two names and "et al.",
// written by someone who had not seen the ranking: 60 it was then changed on and
// 60 scored once afterwards. The bar there: at least 85 of the 120.
//
//   node eval/citedwork/names.mjs            the 72
//   node eval/citedwork/names.mjs --cites    the 120, five minutes or so
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { authorWorks, compareSource } from '../../server/lib/evidence.js'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const CITES = process.argv.includes('--cites')
const LIST = JSON.parse(readFileSync(path.join(HERE, CITES ? 'cites.json' : 'names.json'), 'utf8'))
const BAR = CITES ? 85 : 60
const SHOWN = 3 // CITED_CHECK_WORKS in extension/content.js
const AT_ONCE = 2 // Crossref refuses a fourth request at once, and a refusal is not a miss of the ranking
const norm = (s) => String(s ?? '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().replace(/^(?:the|a|an) /, '')

const heads = (t) => norm(String(t).split(/[:?]/)[0])
// What the extension asks (citedLookupPlan): one name, or "et al.", by author; two names as the citation is written.
const several = (x) => /et al/.test(x.cite ?? '')
const pair = (x) => /&| and /.test(x.cite ?? '')
const ask = async (x) => pair(x)
  ? (await compareSource({ citedRef: x.cite.slice(1, -1) })).matches
  : (await authorWorks({ author: x.author, words: x.sentence, year: x.year, several: several(x) })).works

const rows = []
for (let i = 0; i < LIST.length; i += AT_ONCE) {
  rows.push(...await Promise.all(LIST.slice(i, i + AT_ONCE).map(async (x) => {
    const shown = (await ask(x)).filter((w) => Math.abs((w.year ?? 0) - x.year) <= 1).slice(0, SHOWN)
    return { ...x, shown, found: shown.some((w) => norm(w.title).includes(CITES ? heads(x.title) : norm(x.title))) }
  })))
}
for (const set of ['ranked-on', 'unseen']) {
  const r = rows.filter((x) => x.set === set)
  console.log(`${set}: ${r.filter((x) => x.found).length} of ${r.length}`)
}
if (CITES) for (const [kind, is] of [['one name', (x) => !pair(x) && !several(x)], ['two names', pair], ['et al.', several]]) {
  const r = rows.filter(is)
  console.log(`${kind}: ${r.filter((x) => x.found).length} of ${r.length}`)
}
for (const r of rows.filter((x) => !x.found)) console.log(`  missed ${r.cite ?? `${r.author} (${r.year})`}, ${r.title}; shown: ${r.shown.map((w) => w.title.slice(0, 60)).join(' | ') || 'nothing'}`)
const ok = rows.filter((x) => x.found).length
process.exitCode = ok >= BAR ? 0 : 1
console.log(process.exitCode ? `BELOW THE BAR: ${ok} of ${rows.length}, wanted ${BAR}` : `passes: ${ok} of ${rows.length}`)
