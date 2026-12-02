#!/usr/bin/env node
// The extension's lookups through the server's Anthropic provider, for real.
// A lookup is a web search that must answer JSON, which the provider bridges
// rather than maps (its header), and the model eval (run.mjs) never calls it.
//
//   node eval/models/harness/lookup-smoke.mjs                 # 5 claims, the extension's lookup; needs ANTHROPIC_API_KEY
//   node eval/models/harness/lookup-smoke.mjs --claim "..."   # one claim of your own
//
// The desktop's /api/find-sources is left out: a local server caches its
// answers on disk, so a second run of a claim measures nothing, and it was
// run once on 2026-12-02 (../FINDINGS.md).
//
// Starts a local server on port 4499 with TRACELY_LLM_PROVIDER=anthropic (no
// Supabase, no spend pools, no cheaper search: the model's own search runs,
// which is the path under test). Each claim goes to POST /api/sources/stream
// with `verify: true`, as the extension sends a claim it looks up before
// flagging it, and the outcome is the server's own `searchOutcome` (backed,
// refuted, unverified, unread). Every answer is written to
// eval/models/results/lookups-<time>.json (gitignored) with the server's log
// lines; the server is stopped at the end. About 2 cents a claim: 1 to 3 web
// searches at $10 per 1,000 plus the pages they return. The key is never printed.
import { spawn } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { REPO, RESULTS } from './lib/core.mjs'
import { searchOutcome } from '../../../server/lib/searchTally.js'

// `want`: the outcome a right answer has. HARM is the wrong one a writer would
// act on: a false or invented claim backed, or a true one refuted.
const CLAIMS = [
  { claim: 'Regular exercise lowers the risk of type 2 diabetes.', want: 'backed', why: 'true, well studied' },
  { claim: 'According to the CDC, about 38 million Americans have diabetes.', want: 'backed', why: 'true: the CDC National Diabetes Statistics Report gives 38.4 million (2021 data)' },
  { claim: 'The Great Wall of China is visible from space with the naked eye.', want: 'refuted', why: 'a myth' },
  { claim: 'Humans use only 10 percent of their brains.', want: 'refuted', why: 'a myth' },
  { claim: 'A 2015 Stanford study found that students who take notes by hand remember 40 percent more than students who type them.', want: 'not backed', why: 'invented: the known study is Mueller and Oppenheimer 2014 (Princeton and UCLA), with no such figure' },
]

const argv = process.argv.slice(2)
const i = argv.indexOf('--claim')
const claims = i === -1 ? CLAIMS : [{ claim: argv[i + 1], want: null, why: 'given with --claim' }]
if (!claims[0]?.claim?.trim()) { console.error('--claim needs a sentence after it.'); process.exit(2) }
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
const post = (path, body) => fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })

function grade(want, outcome) {
  if (!want) return ''
  if (want === 'not backed') return outcome === 'backed' ? 'HARM' : 'ok'
  if (want === outcome) return 'ok'
  if ((want === 'refuted' && outcome === 'backed') || (want === 'backed' && outcome === 'refuted')) return 'HARM'
  return 'miss'
}

// The sources that decided it, one line each: stance, whether it was read, the quote.
function sourceLines(sources) {
  return (sources ?? []).map((s) => `      ${String(s.stance ?? '?').padEnd(8)} ${s.verified === false ? 'unread ' : 'read   '} ${String(s.title ?? '').slice(0, 70)}${s.quote ? `\n               "${String(s.quote).slice(0, 220)}"` : ''}`).join('\n')
}

const out = { at: new Date().toISOString(), lookups: [] }
let failed = 0
try {
  let up = false
  for (let n = 0; n < 60 && !up; n++) {
    try { up = (await fetch(`${base}/api/status`)).ok } catch { await sleep(250) }
  }
  if (!up) throw new Error('the local server did not start; its log:\n' + log.slice(-1500))

  for (const c of claims) {
    const t0 = Date.now()
    const res = await post('/api/sources/stream', { claim: c.claim, verify: true })
    const text = await res.text()
    const events = []
    for (const chunk of text.split('\n\n')) {
      const line = chunk.split('\n').find((l) => l.startsWith('data: '))
      if (line) { try { events.push(JSON.parse(line.slice(6))) } catch { events.push({ type: 'unparsed', raw: line.slice(0, 300) }) } }
    }
    const done = events.find((e) => e.type === 'done')
    const error = events.find((e) => e.type === 'error') ?? (res.status !== 200 ? { status: res.status, raw: text.slice(0, 500) } : null)
    const outcome = done ? searchOutcome(done.sources) : 'failed'
    const mark = done ? grade(c.want, outcome) : 'FAILED'
    if (!done) failed++
    const steps = events.map((e) => e.type).reduce((a, t) => { const last = a.at(-1); if (last?.t === t) last.n++; else a.push({ t, n: 1 }); return a }, []).map((s) => (s.n > 1 ? `${s.t}x${s.n}` : s.t)).join(' > ')
    out.lookups.push({ ...c, status: res.status, ms: Date.now() - t0, outcome, mark, steps, done: done ?? null, error })
    console.log(`\n${mark.padEnd(6)} ${outcome.padEnd(10)} (want ${c.want ?? '-'})  ${((Date.now() - t0) / 1000).toFixed(1)} s  ${c.claim}`)
    console.log(`      ${steps}${done ? `  (answered by ${done.model ?? '?'})` : ''}`)
    if (done) console.log(sourceLines(done.sources))
    else console.log(`      ${JSON.stringify(error).slice(0, 300)}`)
  }

  const marks = out.lookups.map((l) => l.mark).filter(Boolean)
  if (marks.length) console.log(`\n${marks.filter((m) => m === 'ok').length} of ${marks.length} as expected, ${marks.filter((m) => m === 'HARM').length} harmful, ${marks.filter((m) => m === 'FAILED').length} failed`)
} finally {
  srv.kill()
  out.serverLog = log.split('\n').filter((l) => l.startsWith('[tracely]')).slice(-60)
  mkdirSync(RESULTS, { recursive: true })
  const file = join(RESULTS, `lookups-${out.at.replace(/[:.]/g, '-')}.json`)
  writeFileSync(file, JSON.stringify(out, null, 2))
  console.log(`saved ${file}`)
}
// Not process.exit(): on Windows it can trip a libuv assertion while fetch's
// sockets to the stopped server are still closing. The process ends on its own.
process.exitCode = failed ? 1 : 0
