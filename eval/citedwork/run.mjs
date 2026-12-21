// Does the model's cited-work check (POST /api/cited-check, server/lib/
// citedCheck.js) keep real citations and catch the wrong ones? It decides
// whether FEATURES.citedCheck goes on in the extension.
//
// The set is eval/fabrication/references.json: 36 real and 11 invented
// two-author citations, labelled from knowledge of the literature. Each is
// cited one way, "Context (A and B, Y).", looked up by the same free lookup
// "Find the cited work" makes (compareSource, Crossref and Open Library, run
// here), and every record it would offer (at most three) is sent to the
// route on production.
//
// Paid. Each citation that finds something is one call on the fast model,
// about 0.1-0.2¢: under $0.10 for the set. Say so before running it. The
// calls go through the BETA pool (X-Tracely-Beta), never the pool free users
// share, one every PACE_MS (the route's floor is 2 s), honouring a 429's
// Retry-After. The lookups are free and kept in the --out file, so a re-run
// asks the model only about what is missing.
//
// The token is read from the environment and never printed or written.
//
//   TRACELY_BETA_TOKEN=… node eval/citedwork/run.mjs --out eval/citedwork/runs/<date>.json [--base URL] [--pace 2.2] [--limit N]
//   node eval/citedwork/score.mjs eval/citedwork/runs/<date>.json
import { writeFileSync, existsSync, readFileSync, mkdirSync } from 'node:fs'
import path from 'node:path'
import { execSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { fileURLToPath, pathToFileURL } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const argv = process.argv.slice(2)
const arg = (name, dflt = null) => { const i = argv.indexOf(name); return i === -1 ? dflt : argv[i + 1] }
const OUT = arg('--out')
const BASE = arg('--base', 'https://api.jointracely.com')
const PACE_MS = Number(arg('--pace', '2.2')) * 1000
const TOKEN = (process.env.TRACELY_BETA_TOKEN || '').trim()

// The citations, as a student would write them.
export function citations() {
  const set = JSON.parse(readFileSync(path.join(HERE, '..', 'fabrication', 'references.json'), 'utf8'))
  return set.references.map((r, i) => {
    const [a, b] = r.surnames
    const citation = `(${a} and ${b}, ${r.year})`
    const context = r.context.charAt(0).toUpperCase() + r.context.slice(1)
    return { id: `${r.label}-${String(i).padStart(2, '0')}`, label: r.label, surnames: r.surnames, year: r.year, citation, sentence: `${context} ${citation}.` }
  })
}

// What "Find the cited work" would offer: at most three records, only their catalogue fields.
export const offered = (lookup) => (lookup?.resolved ? lookup.matches : []).filter((m) => m && typeof m.title === 'string' && m.title.trim()).slice(0, 3)
  .map((m, i) => ({ id: `w${i + 1}`, title: m.title, authors: m.authors ?? [], year: Number.isInteger(m.year) ? m.year : null, venue: m.venue ?? '', venueType: m.venueType ?? '', doi: m.doi ?? '' }))

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (!OUT) { console.error('--out is required'); process.exit(2) }
  if (!TOKEN && !/localhost|127\.0\.0\.1/.test(BASE)) { console.error('TRACELY_BETA_TOKEN is not set'); process.exit(2) }
  const { compareSource } = await import(pathToFileURL(path.join(HERE, '..', '..', 'server', 'lib', 'evidence.js')).href)
  const items = citations().slice(0, Number(arg('--limit', '100000')))
  mkdirSync(path.dirname(OUT), { recursive: true })
  const out = existsSync(OUT) ? JSON.parse(readFileSync(OUT, 'utf8')) : null
  const results = out?.results ?? {}
  const install = out?.meta?.install ?? randomUUID()
  let commit = null
  try { commit = execSync('git rev-parse --short HEAD', { encoding: 'utf8' }).trim() } catch {}
  const meta = { what: '/api/cited-check on compareSource records, beta pool', base: BASE, startedAt: out?.meta?.startedAt ?? new Date().toISOString(), install, harnessCommit: commit }
  const save = () => writeFileSync(OUT, JSON.stringify({ meta, results }, null, 1))
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

  // The free part first: every lookup, kept.
  for (const c of items) {
    if (results[c.id]?.works) continue
    let lookup
    try { lookup = await compareSource({ citedRef: c.citation }) } catch (err) { lookup = { resolved: false, matches: [], error: String(err?.message ?? err).slice(0, 200) } }
    results[c.id] = { ...c, works: offered(lookup) }
    save()
    await sleep(1100) // Crossref's polite pace
  }
  const todo = items.filter((c) => results[c.id].works.length && !results[c.id].ok)
  console.log(`${todo.length} of ${items.length} citations found something to check, about $${(todo.length * 0.002).toFixed(2)}`)
  let first = true
  for (const c of todo) {
    if (!first) await sleep(PACE_MS)
    first = false
    const r = results[c.id]
    for (let attempt = 1; attempt <= 3; attempt++) {
      const t0 = Date.now()
      let res, body
      try {
        res = await fetch(`${BASE}/api/cited-check`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Tracely-Install': install, ...(TOKEN ? { 'X-Tracely-Beta': TOKEN } : {}) },
          body: JSON.stringify({ sentence: r.sentence, citation: r.citation, works: r.works }),
          signal: AbortSignal.timeout(60_000),
        })
        body = await res.json().catch(() => ({}))
      } catch (err) {
        Object.assign(r, { ok: false, error: String(err?.message ?? err).slice(0, 200), ms: Date.now() - t0 })
        save()
        break
      }
      if (res.status === 429 && attempt < 3) {
        await sleep(Math.max(3, Number(res.headers.get('retry-after')) || 3) * 1000)
        continue
      }
      Object.assign(r, { ok: res.ok, status: res.status, ms: Date.now() - t0, fits: Array.isArray(body.works) ? body.works : null, cached: Boolean(body.cached), model: body.modelUsed ?? null, error: res.ok ? null : (body.error?.message ?? null) })
      save()
      console.log(`${c.id} ${res.status} ${(r.fits ?? []).map((f) => f.fit).join(',')}`)
      break
    }
  }
  meta.finishedAt = new Date().toISOString()
  save()
  console.log(`done. Score: node eval/citedwork/score.mjs ${OUT}`)
}
