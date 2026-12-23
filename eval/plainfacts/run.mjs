// Plain false facts on the check, measured: POST /api/check on
// eval/plainfacts/set.json, each sentence sent ALONE under a short title (as a
// writer's typing pause sends it) and in mixed groups of four.
//
// Paid, and small: about 0.02 cents a check, under 5 cents in all. A free
// caller gets 150 checks a day (shared/plan.js FREE_DAILY_CHECKS) and 20 a
// minute, so a run is sized to fit ONE install id: `--plan` picks what is sent.
//
//   node eval/plainfacts/run.mjs --out eval/plainfacts/runs/<date>.json [--plan solo:1,group:1,false:2] [--base URL] [--pace 3.3]
//   node eval/plainfacts/run.mjs --score eval/plainfacts/runs/<date>.json
//
// Plans: solo:N every sentence alone, round N · false:N the false ones alone,
// round N · true:N the true ones alone · group:N groups of four, round N.
// Resumable. Only the sentence and its title are sent, never the label.
import { writeFileSync, existsSync, readFileSync, mkdirSync } from 'node:fs'
import path from 'node:path'
import { createHash, randomUUID } from 'node:crypto'
import { fileURLToPath, pathToFileURL } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const argv = process.argv.slice(2)
const arg = (name, dflt = null) => { const i = argv.indexOf(name); return i === -1 ? dflt : argv[i + 1] }

const idOf = (text) => createHash('sha256').update(text).digest('hex').slice(0, 8)

export function items() {
  const { pairs } = JSON.parse(readFileSync(path.join(HERE, 'set.json'), 'utf8'))
  return pairs.flatMap((p) => ['false', 'true'].map((label) => ({ id: idOf(p[label]), title: p.title, text: p[label], label, seen: p.seen === true })))
}

/* A fixed shuffle, so every run sends the same order and the same groups. */
export function shuffled(list, seed) {
  return [...list].sort((a, b) => (idOf(`${seed}|${a.text}`) < idOf(`${seed}|${b.text}`) ? -1 : 1))
}

/** The checks a plan sends: { key, text, sentences }. */
export function checksOf(plan, list = items()) {
  const out = []
  for (const step of plan.split(',')) {
    const [kind, round] = step.split(':')
    const order = shuffled(kind === 'false' || kind === 'true' ? list.filter((x) => x.label === kind) : list, `${kind === 'group' ? 'group' : 'solo'}${round}`)
    if (kind === 'group') {
      for (let i = 0; i < order.length; i += 4) {
        const g = order.slice(i, i + 4)
        out.push({ key: `group:${round}:${i / 4}`, how: 'group', round: Number(round), text: `Notes\n${g.map((x) => x.text).join('\n')}`, sentences: g.map(({ id, text }) => ({ id, text })) })
      }
    } else for (const x of order) out.push({ key: `solo:${round}:${x.id}`, how: 'solo', round: Number(round), text: `${x.title}\n${x.text}`, sentences: [{ id: x.id, text: x.text }] })
  }
  return out
}

export function score(answers, list = items()) {
  const byId = new Map(list.map((x) => [x.id, x]))
  const rows = Object.values(answers).flatMap((a) => a.sentences.map((id) => ({ ...byId.get(id), how: a.how, round: a.round, got: a.findings.find((f) => f.id === id)?.verdict ?? null })))
  const count = (r) => r.reduce((acc, x) => ((acc[x.got ?? 'missing'] = (acc[x.got ?? 'missing'] ?? 0) + 1), acc), {})
  const out = {}
  for (const how of ['solo', 'group']) for (const label of ['false', 'true']) for (const seen of [false, true]) {
    const r = rows.filter((x) => x.how === how && x.label === label && x.seen === seen)
    if (r.length) out[`${how} ${label}${seen ? ' (the two seen first)' : ''}`] = { n: r.length, ...count(r) }
  }
  const wrong = rows.filter((x) => (x.label === 'false' ? x.got !== 'false' : ['false', 'questionable', 'incoherent', null].includes(x.got)))
  return { ...out, misses: wrong.map((x) => `${x.how}:${x.round} ${x.label} → ${x.got}: ${x.text}`).sort() }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (arg('--score')) {
    const { answers } = JSON.parse(readFileSync(arg('--score'), 'utf8'))
    console.log(JSON.stringify(score(answers), null, 1))
    process.exit(0)
  }
  const OUT = arg('--out')
  if (!OUT) { console.error('--out or --score is required'); process.exit(2) }
  const BASE = arg('--base', 'https://api.jointracely.com')
  const PACE_MS = Number(arg('--pace', '3.3')) * 1000
  mkdirSync(path.dirname(OUT), { recursive: true })
  const prior = existsSync(OUT) ? JSON.parse(readFileSync(OUT, 'utf8')) : null
  const answers = prior?.answers ?? {}
  const status = await fetch(`${BASE}/api/status`).then((r) => r.json()).catch(() => ({}))
  const meta = { what: '/api/check, plain facts', base: BASE, release: String(status.release?.commit ?? 'unknown').slice(0, 7), pool: 'anonymous free', install: prior?.meta?.install ?? randomUUID(), startedAt: prior?.meta?.startedAt ?? new Date().toISOString() }
  const save = () => writeFileSync(OUT, JSON.stringify({ meta, answers }, null, 1))
  const todo = checksOf(arg('--plan', 'solo:1,group:1,false:2')).filter((c) => !answers[c.key])
  console.log(`${todo.length} checks at ${meta.release}`)
  for (const [i, c] of todo.entries()) {
    if (i) await new Promise((r) => setTimeout(r, PACE_MS))
    const res = await fetch(`${BASE}/api/check`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Tracely-Install': meta.install }, body: JSON.stringify({ text: c.text, sentences: c.sentences, model: 'gpt-5.6-luna' }) })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) { console.error(`${c.key}: ${res.status} ${data?.error?.kind ?? ''} ${data?.error?.message ?? ''} — stopping; run again to resume`); save(); process.exit(1) }
    answers[c.key] = { how: c.how, round: c.round, sentences: c.sentences.map((s) => s.id), findings: (data.findings ?? []).map(({ id, verdict, explanation, revision }) => ({ id, verdict, ...(explanation ? { explanation } : {}), ...(revision ? { revision } : {}) })), usage: data.usage, ms: data.ms }
    save()
  }
  console.log(JSON.stringify(score(answers), null, 1))
}
