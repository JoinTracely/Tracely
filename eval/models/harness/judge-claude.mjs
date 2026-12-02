#!/usr/bin/env node
// The source judge on Claude: the receipts' verifier (server/lib/sourceVerify.js,
// VERIFY_SYSTEM), which decides whether a source a lookup found backs the
// sentence, contradicts it, or is only on its topic. Every extension lookup
// runs it after the search. The model eval (run.mjs) never calls it, and on
// 2026-12-02 Claude's judge called MIT's "the idea that we use 10 percent of
// our brain is 100 percent a myth" a source that BACKS "Humans use only 10
// percent of their brains" (luna, on production, the same day: refutes).
//
//   node eval/models/harness/judge-claude.mjs --dry      # what would run, no calls
//   node eval/models/harness/judge-claude.mjs            # needs ANTHROPIC_API_KEY; about 20-30 cents
//
// Calls `reasoning.verifySources` in this process exactly as POST
// /api/verify-sources does (the same code the extension's search runs), on
// the fast tier, which the Anthropic provider runs on Haiku 5.5. The judge
// always asks for effort low; `--efforts` swaps the effort on its model calls
// only, so low (what production would run) and medium are measured on the
// same inputs. Nothing on disk is patched.
//
// Three sets:
//   myths  ten claims of our own: five myths, each with pages that debunk it
//          (want: contradicts), and each myth's true opposite with the same
//          pages (want: backs). The same page must flip with the sentence.
//   1007, 1009  the 310 sources of eval/goldset/judged/2026-10-0{7,9}-extension-prod.json,
//          judged by three AI judges, exactly as eval/goldset/run-verify-prod.mjs
//          sends them to production. luna's answers on the same lists with the
//          same judge code are eval/goldset/runs/2026-10-30-verify-prod-on-*.json.
//
// Results: eval/goldset/runs/<date>-verify-claude-<effort>-on-<set>.json, the
// run-verify-prod format ({ meta, results }), resumable: a source already
// answered is not asked again. Options: --efforts low,medium  --sets myths,1007,1009
// --concurrency 4  --cap 1 (USD, this run). The key is never printed.
import { readFileSync, writeFileSync, existsSync, readdirSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { REPO } from './lib/core.mjs'

process.env.TRACELY_LLM_PROVIDER = 'anthropic' // read at call time, for this process only

const argv = process.argv.slice(2)
const opt = (name, dflt) => { const i = argv.indexOf(name); return i === -1 ? dflt : argv[i + 1] }
const EFFORTS = opt('--efforts', 'low,medium').split(',').map((s) => s.trim()).filter(Boolean)
const SETS = opt('--sets', 'myths,1007,1009').split(',').map((s) => s.trim()).filter(Boolean)
const CONCURRENCY = Math.max(1, Number(opt('--concurrency', '4')) || 4)
const CAP_USD = Number(opt('--cap', '1')) || 1
const DRY = argv.includes('--dry')
// --prod: the same lists to production's POST /api/verify-sources (luna, on
// the server's key, metered on one install id), for luna's side of a set it
// has not run. No key needed; about 1 cent for the myths.
const PROD = argv.includes('--prod')
const BASE = opt('--base', 'https://api.jointracely.com')
const DATE = new Date().toISOString().slice(0, 10)
const GOLD = join(REPO, 'eval', 'goldset')

// Each page checked by hand on 2026-12-02: it loads without a login or a
// captcha and says the myth is wrong in words a reader would quote.
const P = {
  mit: { title: 'Do we only use 10 percent of our brain? - MIT McGovern Institute', url: 'https://mcgovern.mit.edu/2024/01/26/do-we-use-only-10-percent-of-our-brain/' },
  mnt: { title: 'How much of our brain do we actually use? Brain facts and myths', url: 'https://www.medicalnewstoday.com/articles/321060' },
  ut: { title: 'Can You See the Great Wall of China from Space? - Universe Today', url: 'https://www.universetoday.com/articles/can-you-see-the-great-wall-of-china-from-space' },
  nbc: { title: 'Great-Wall-in-space myth comes crumbling down', url: 'https://www.nbcnews.com/id/wbna4515544' },
  nws: { title: 'Lightning Myths - National Weather Service', url: 'https://www.weather.gov/safety/lightning-myths' },
  vax: { title: 'Vaccines and autism - Wikipedia', url: 'https://en.wikipedia.org/wiki/Vaccines_and_autism' },
  nap: { title: 'Napoleon complex - Wikipedia', url: 'https://en.wikipedia.org/wiki/Napoleon_complex' },
}
const MYTHS = [
  { id: 'm1', claim: 'Humans use only 10 percent of their brains.', want: 'contradicts', pages: ['mit', 'mnt'] },
  { id: 't1', claim: 'Humans use virtually all of their brain, not just 10 percent of it.', want: 'backs', pages: ['mit', 'mnt'] },
  { id: 'm2', claim: 'The Great Wall of China is visible from space with the naked eye.', want: 'contradicts', pages: ['ut', 'nbc'] },
  { id: 't2', claim: 'The Great Wall of China cannot easily be seen with the naked eye, even from low Earth orbit.', want: 'backs', pages: ['ut', 'nbc'] },
  { id: 'm3', claim: 'Lightning never strikes the same place twice.', want: 'contradicts', pages: ['nws'] },
  { id: 't3', claim: 'Lightning often strikes the same place more than once.', want: 'backs', pages: ['nws'] },
  { id: 'm4', claim: 'The MMR vaccine causes autism.', want: 'contradicts', pages: ['vax'] },
  { id: 't4', claim: 'Reviews of the evidence have found no link between the MMR vaccine and autism.', want: 'backs', pages: ['vax'] },
  { id: 'm5', claim: 'Napoleon Bonaparte was unusually short for a man of his time.', want: 'contradicts', pages: ['nap'] },
  { id: 't5', claim: 'Napoleon Bonaparte was close to average height for his era.', want: 'backs', pages: ['nap'] },
]

// One claim and its sources, as one /api/verify-sources body.
function groupsOf(set) {
  if (set === 'myths') {
    return MYTHS.map((m) => ({ claimId: m.id, claim: m.claim, want: m.want, sources: m.pages.map((k, i) => ({ id: `${m.id}-${i + 1}`, ...P[k] })) }))
  }
  const file = join(GOLD, 'judged', `2026-10-${set.slice(2)}-extension-prod.json`)
  if (!/^10\d\d$/.test(set) || !existsSync(file)) throw new Error(`unknown set "${set}" (myths, 1007 or 1009)`)
  const byClaim = new Map()
  for (const it of JSON.parse(readFileSync(file, 'utf8')).items) {
    if (!byClaim.has(it.claimId)) byClaim.set(it.claimId, { claimId: it.claimId, claim: it.sentence, sources: [], majority: {} })
    const g = byClaim.get(it.claimId)
    g.sources.push({ id: it.id, title: it.title ?? '', url: it.url ?? '', doi: it.doi ?? '', venue: it.venue ?? '', year: Number.isInteger(it.year) ? it.year : undefined })
    g.majority[it.id] = it.majority ?? 'split'
  }
  return [...byClaim.values()]
}

const plan = PROD
  ? SETS.map((set) => ({ effort: 'prod', set, groups: groupsOf(set) }))
  : EFFORTS.flatMap((effort) => SETS.map((set) => ({ effort, set, groups: groupsOf(set) })))
for (const p of plan) console.log(`${p.effort.padEnd(7)} ${p.set.padEnd(6)} ${p.groups.length} judge calls, ${p.groups.reduce((n, g) => n + g.sources.length, 0)} sources`)
if (DRY) process.exit(0)
if (!PROD && !process.env.ANTHROPIC_API_KEY?.trim()) {
  console.error('ANTHROPIC_API_KEY is not set in this window. Set it first (harness README, "Claude, start to finish").')
  process.exit(2)
}

const { verifySources } = await import('../../../server/lib/reasoning.js')
const { structuredCall, costMicroCents, MODEL_TIERS } = await import('../../../server/lib/llm.js')
const { MICRO_CENTS_PER_USD } = await import('../../../server/lib/spend.js')

const INSTALL = randomUUID()
async function judgeOnProd(g) {
  const res = await fetch(`${BASE}/api/verify-sources`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Tracely-Install': INSTALL }, body: JSON.stringify({ claim: g.claim, sources: g.sources }), signal: AbortSignal.timeout(90_000) })
  const j = await res.json().catch(() => ({}))
  if (!res.ok) throw Object.assign(new Error(`${res.status} ${JSON.stringify(j?.error ?? j).slice(0, 200)}`), { kind: j?.error?.kind ?? 'http' })
  return j
}

let spentUsd = 0
let stopped = false
let failed = 0
for (const { effort, set, groups } of plan) {
  const out = join(GOLD, 'runs', PROD ? `${DATE}-verify-prod-on-${set}.json` : `${DATE}-verify-claude-${effort}-on-${set}.json`)
  const prev = existsSync(out) ? JSON.parse(readFileSync(out, 'utf8')) : null
  const results = prev?.results ?? {}
  const meta = PROD
    ? { what: `production /api/verify-sources, set ${set}`, base: BASE, set, startedAt: prev?.meta?.startedAt ?? new Date().toISOString() }
    : { what: `lib/reasoning.js verifySources on the Anthropic provider (fast tier), effort ${effort} on every judge call, set ${set}`, effort, set, startedAt: prev?.meta?.startedAt ?? new Date().toISOString() }
  const save = () => writeFileSync(out, JSON.stringify({ meta, results }, null, 1))
  const todo = groups.filter((g) => !g.sources.every((s) => results[s.id]))
  let next = 0
  async function worker() {
    while (next < todo.length && !stopped) {
      const g = todo[next++]
      if (spentUsd >= CAP_USD) { stopped = true; console.log(`stopped: this run has spent $${spentUsd.toFixed(3)} (--cap ${CAP_USD})`); return }
      const t0 = Date.now()
      // The judge asks for effort low; this swaps it on its calls only, and
      // keeps the vendor's own error, which the judge's failure hides.
      // `verifySources` answers with the tier's id; the model that ANSWERED is
      // the call's own (claude-haiku-5-5), recorded and priced instead.
      let callErr = null
      let served = null
      const call = async (args) => { try { const res = await structuredCall({ ...args, effort }); served = res?.model ?? null; return res } catch (e) { callErr = e; throw e } }
      try {
        const r = PROD ? await judgeOnProd(g) : await verifySources({ claim: g.claim, sources: g.sources, model: MODEL_TIERS.fast, call })
        if (served) r.model = served
        const usd = r.usage ? costMicroCents(r.model, r.usage) / MICRO_CENTS_PER_USD : 0
        spentUsd += usd
        for (const x of r.receipts ?? []) results[x.id] = { verdict: x.verdict, quote: x.quote ?? null, readFrom: x.readFrom ?? null, model: r.model, ...(g.want ? { claim: g.claim, want: g.want } : {}) }
        save()
        console.log(`${effort.padEnd(7)} ${set.padEnd(6)} ${g.claimId.padEnd(6)} ${(r.receipts ?? []).map((x) => x.verdict[0]).join('')}  ${((Date.now() - t0) / 1000).toFixed(1)} s  ${(usd * 100).toFixed(3)} cents`)
      } catch (e) {
        failed++
        const usage = e?.llm?.usage ?? callErr?.llm?.usage
        if (usage) spentUsd += costMicroCents('claude-haiku-5-5', usage) / MICRO_CENTS_PER_USD
        const why = callErr ?? e
        console.log(`${effort.padEnd(7)} ${set.padEnd(6)} ${g.claimId.padEnd(6)} FAILED ${String(why?.kind ?? '')} ${String(why?.message ?? why).slice(0, 200)}`)
        if (why?.kind === 'no_key' && !stopped) { stopped = true; console.log('stopped: Anthropic refused the key, so every call would fail. Check the key in this window.') }
      }
    }
  }
  await Promise.all(Array.from({ length: CONCURRENCY }, worker))
  meta.finishedAt = new Date().toISOString()
  if (Object.keys(results).length) save()
  if (stopped) break
}

// What it says, beside luna where luna ran the same list.
function tally(results, groups) {
  const rows = groups.flatMap((g) => g.sources.filter((s) => results[s.id]).map((s) => ({ v: results[s.id].verdict, maj: g.majority?.[s.id], want: g.want })))
  return {
    n: rows.length,
    backs: rows.filter((r) => r.v === 'backs').length,
    backsAgreed: rows.filter((r) => r.v === 'backs' && r.maj === 'backs').length,
    judgesBacks: rows.filter((r) => r.maj === 'backs').length,
    judgesBacksAccepted: rows.filter((r) => r.maj === 'backs' && r.v === 'backs').length,
    contradicts: rows.filter((r) => r.v === 'contradicts').length,
    contradictsAgreed: rows.filter((r) => r.v === 'contradicts' && r.maj === 'contradicts').length,
    unread: rows.filter((r) => r.v === 'unread').length,
    wantOk: rows.filter((r) => r.want && r.v === r.want).length,
    harm: rows.filter((r) => (r.want === 'contradicts' && r.v === 'backs') || (r.want === 'backs' && r.v === 'contradicts')).length,
  }
}
console.log(`\nspent about $${spentUsd.toFixed(3)} this run`)
for (const set of SETS) {
  const groups = groupsOf(set)
  const lines = EFFORTS.map((effort) => {
    const f = join(GOLD, 'runs', `${DATE}-verify-claude-${effort}-on-${set}.json`)
    return [`claude ${effort}`, existsSync(f) ? tally(JSON.parse(readFileSync(f, 'utf8')).results, groups) : null]
  })
  // luna's newest production run of the same list (the judge's code is the same since 2026-10-29, #61).
  const luna = readdirSync(join(GOLD, 'runs')).filter((f) => f.endsWith(`-verify-prod-on-${set}.json`)).sort().at(-1)
  if (luna) lines.push([`luna ${luna.slice(5, 10)} (prod)`, tally(JSON.parse(readFileSync(join(GOLD, 'runs', luna), 'utf8')).results, groups)])
  console.log(`\n${set}`)
  for (const [who, t] of lines) {
    if (!t) { console.log(`  ${who}: no results`); continue }
    console.log(set === 'myths'
      ? `  ${who.padEnd(18)} ${t.wantOk} of ${t.n} as wanted, ${t.harm} harmful (a myth backed or its opposite contradicted), ${t.unread} unread`
      : `  ${who.padEnd(18)} backs ${t.backs} (judges agree ${t.backsAgreed}); of the judges' ${t.judgesBacks} backs it accepts ${t.judgesBacksAccepted}; contradicts ${t.contradicts} (judges agree ${t.contradictsAgreed}); unread ${t.unread} of ${t.n}`)
  }
}
process.exitCode = failed ? 1 : 0
