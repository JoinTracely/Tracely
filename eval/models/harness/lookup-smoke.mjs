#!/usr/bin/env node
// Two real lookups through the server's Anthropic provider: the extension's
// source search (/api/sources, a web search that must answer JSON) and the
// desktop's (/api/find-sources, a search that must happen). These are the two
// paths the provider bridges rather than maps (its header), and the model eval
// (run.mjs) never calls them.
//
//   node eval/models/harness/lookup-smoke.mjs [--claim "..."]   # needs ANTHROPIC_API_KEY
//
// Starts a local server on port 4499 with TRACELY_LLM_PROVIDER=anthropic (no
// Supabase, no spend pools: a local server), makes one call to each route,
// writes both answers to eval/models/results/lookups-<time>.json (gitignored)
// and stops the server. About 5-10 cents: up to 3-4 web searches at $10 per
// 1,000 each, plus the tokens of the pages they return. The key is never printed.
import { spawn } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { REPO, RESULTS } from './lib/core.mjs'

const argv = process.argv.slice(2)
const i = argv.indexOf('--claim')
const claim = i === -1 ? 'Regular exercise lowers the risk of type 2 diabetes.' : argv[i + 1]
if (!process.env.ANTHROPIC_API_KEY?.trim()) {
  console.error('ANTHROPIC_API_KEY is not set in this window. Set it first (harness README, "Claude, start to finish").')
  process.exit(2)
}

const PORT = 4499
const base = `http://127.0.0.1:${PORT}`
const env = { ...process.env, PORT: String(PORT), TRACELY_LLM_PROVIDER: 'anthropic', TRACELY_SEARCH_PROVIDER: '' }
const srv = spawn(process.execPath, ['server/server.js'], { cwd: REPO, env, stdio: ['ignore', 'pipe', 'pipe'] })
let log = ''
srv.stdout.on('data', (d) => { log += d })
srv.stderr.on('data', (d) => { log += d })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

// A short line per answer: how many sources came back and what each was judged.
function summary(body) {
  const list = Array.isArray(body?.sources) ? body.sources
    : Object.values(body ?? {}).find((v) => Array.isArray(v) && v.some((x) => x && typeof x === 'object'))
  if (!list) return `keys: ${Object.keys(body ?? {}).join(', ')}`
  const tally = {}
  for (const s of list) { const k = s?.verdict ?? s?.stance ?? s?.relevance ?? 'listed'; tally[k] = (tally[k] ?? 0) + 1 }
  const verified = list.filter((s) => s?.verified === true).length
  return `${list.length} source(s) ${JSON.stringify(tally)}${verified ? `, ${verified} verified` : ''}`
}

const out = { claim, at: new Date().toISOString(), calls: [] }
let failed = 0
try {
  let up = false
  for (let n = 0; n < 60 && !up; n++) {
    try { up = (await fetch(`${base}/api/status`)).ok } catch { await sleep(250) }
  }
  if (!up) throw new Error('the local server did not start; its log:\n' + log.slice(-1500))
  for (const path of ['/api/sources', '/api/find-sources']) {
    const t0 = Date.now()
    const res = await fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ claim }) })
    const text = await res.text()
    let body
    try { body = JSON.parse(text) } catch { body = { raw: text.slice(0, 2000) } }
    const ms = Date.now() - t0
    out.calls.push({ path, status: res.status, ms, body })
    if (res.status !== 200) failed++
    console.log(`${path}  ${res.status}  ${(ms / 1000).toFixed(1)} s  ${res.status === 200 ? summary(body) : JSON.stringify(body?.error ?? body).slice(0, 300)}`)
  }
} finally {
  srv.kill()
  out.serverLog = log.split('\n').filter((l) => l.startsWith('[tracely]')).slice(-40)
  mkdirSync(RESULTS, { recursive: true })
  const file = join(RESULTS, `lookups-${out.at.replace(/[:.]/g, '-')}.json`)
  writeFileSync(file, JSON.stringify(out, null, 2))
  console.log(`saved ${file}`)
}
process.exit(failed ? 1 : 0)
