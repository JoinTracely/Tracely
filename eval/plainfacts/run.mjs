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
// Those name the subject in their title ("Australia"). The ones a writer's
// page looks like do not: notes:N[f|t] each alone under "Notes", post:N[f|t]
// each at the end of a short post that is about nothing in particular.
// On the false ones a notes or post round missed: again:N the same request,
// names:N and report:N under another heading (what a second look could send);
// namesTrue:N and reportTrue:N the true ones under those headings; essays:N
// the true sentences of the labelled essays (eval/models/checkset*.json) that a
// second look would ask about, under their own names: harder than the set's.
// Resumable. Only the text and the sentence are sent, never the label. With
// TRACELY_BETA_TOKEN in the environment the calls go through the beta pool,
// which has no daily count; the token is never printed or written.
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

/* A post that names nothing the sentences are about. */
const POST = 'Teens need plenty of sleep each night. Schools ask students to give their best every day, and they should set a schedule that makes that possible for everyone who has to be there.'
// The heading the server's own second look sends (server/lib/secondLook.js), so what is measured is what ships.
const { headingOf, standsAlone } = await import(pathToFileURL(path.join(HERE, '..', '..', 'server', 'lib', 'secondLook.js')))
const HEADINGS = { notes: () => 'Notes', again: null, names: headingOf, report: () => 'Report' }

/* The labelled essays' sentences that are not wrong and can be asked about alone, each once. */
export function essayItems() {
  const seen = new Map()
  for (const f of ['checkset', 'checkset-hard', 'checkset-long', 'checkset-narrative']) {
    for (const s of JSON.parse(readFileSync(path.join(HERE, '..', 'models', `${f}.json`), 'utf8')).essays.flatMap((e) => e.sentences)) {
      if (standsAlone(s.text) && ![s.expected?.verdict, ...(s.acceptable ?? [])].includes('false')) seen.set(idOf(s.text), { id: idOf(s.text), text: s.text, label: 'true', seen: false })
    }
  }
  return [...seen.values()]
}

/* The false sentences a plain round (notes, post) did not call false. */
export function missedOf(answers, list = items()) {
  const missed = new Map()
  for (const a of Object.values(answers)) {
    if (a.how !== 'notes' && a.how !== 'post') continue
    for (const id of a.sentences) if (list.find((x) => x.id === id)?.label === 'false' && a.findings.find((f) => f.id === id)?.verdict !== 'false') missed.set(id, a.how)
  }
  return missed
}

/** The checks a plan sends: { key, text, sentences }. Steps on what was missed read `answers`. */
export function checksOf(plan, list = items(), answers = {}) {
  const out = []
  for (const step of plan.split(',')) {
    const [kind, tail] = step.split(':')
    const [, round, only] = tail.match(/^(\d+)([ft]?)$/)
    const one = (how, x, text) => out.push({ key: `${how}:${round}:${x.id}`, how, round: Number(round), text, sentences: [{ id: x.id, text: x.text }] })
    if (kind === 'notes' || kind === 'post') {
      for (const x of shuffled(list, `${kind}${round}`)) if (!only || x.label[0] === only) one(kind, x, kind === 'post' ? `${POST} ${x.text}` : `Notes\n${x.text}`)
      continue
    }
    if (kind === 'again' || kind === 'names' || kind === 'report') {
      for (const [id, how] of missedOf(answers, list)) { const x = list.find((y) => y.id === id); one(kind, x, kind === 'again' ? (how === 'post' ? `${POST} ${x.text}` : `Notes\n${x.text}`) : `${HEADINGS[kind](x.text)}\n${x.text}`) }
      continue
    }
    if (kind === 'essays') {
      for (const x of shuffled(essayItems(), `essays${round}`)) one('essays', x, `${headingOf(x.text)}\n${x.text}`)
      continue
    }
    if (kind === 'namesTrue' || kind === 'reportTrue') {
      const h = HEADINGS[kind.slice(0, -4)]
      for (const x of shuffled(list.filter((y) => y.label === 'true'), `${kind}${round}`)) one(kind, x, `${h(x.text)}\n${x.text}`)
      continue
    }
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

export function score(answers, list = [...items(), ...essayItems()]) {
  const byId = new Map(list.map((x) => [x.id, x]))
  const rows = Object.values(answers).flatMap((a) => a.sentences.map((id) => ({ ...byId.get(id), how: a.how, round: a.round, got: a.findings.find((f) => f.id === id)?.verdict ?? null })))
  const count = (r) => r.reduce((acc, x) => ((acc[x.got ?? 'missing'] = (acc[x.got ?? 'missing'] ?? 0) + 1), acc), {})
  const out = {}
  for (const how of ['solo', 'group', 'notes', 'post', 'again', 'names', 'report', 'namesTrue', 'reportTrue', 'essays']) for (const label of ['false', 'true']) for (const seen of [false, true]) {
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
  const TOKEN = (process.env.TRACELY_BETA_TOKEN || '').trim()
  const release = String(status.release?.commit ?? 'unknown').slice(0, 7)
  const meta = { what: '/api/check, plain facts', base: BASE, releases: [...new Set([...(prior?.meta?.releases ?? []), release])], pool: TOKEN ? 'beta' : 'anonymous free', install: prior?.meta?.install ?? randomUUID(), startedAt: prior?.meta?.startedAt ?? new Date().toISOString() }
  const save = () => writeFileSync(OUT, JSON.stringify({ meta, answers }, null, 1))
  const MAX = Number(arg('--max', TOKEN ? '2000' : '149')) // a free caller's day, less one
  let sent = 0
  // One step at a time: the steps on what was missed need the ones before them.
  for (const step of arg('--plan', 'solo:1,group:1,false:2').split(',')) {
  const todo = checksOf(step, items(), answers).filter((c) => !answers[c.key])
  console.log(`${step}: ${todo.length} checks at ${release}`)
  for (const c of todo) {
    if (sent >= MAX) { console.log(`${sent} checks sent: stopping at --max; run again tomorrow to go on`); break }
    const ask = async () => {
      if (sent++) await new Promise((r) => setTimeout(r, PACE_MS))
      return fetch(`${BASE}/api/check`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Tracely-Install': meta.install, ...(TOKEN ? { 'X-Tracely-Beta': TOKEN } : {}) }, body: JSON.stringify({ text: c.text, sentences: c.sentences, model: 'gpt-5.6-luna' }) })
    }
    let res = await ask()
    // A slow answer (504) is asked for once more, and counted; any other error stops the run.
    if (res.status === 504 && sent < MAX) { console.log(`${c.key}: 504, asking once more`); res = await ask() }
    const data = await res.json().catch(() => ({}))
    if (!res.ok) { console.error(`${c.key}: ${res.status} ${data?.error?.kind ?? ''} ${data?.error?.message ?? ''} — stopping; run again to resume`); save(); process.exit(1) }
    answers[c.key] = { how: c.how, round: c.round, release, sentences: c.sentences.map((s) => s.id), findings: (data.findings ?? []).map(({ id, verdict, explanation, revision }) => ({ id, verdict, ...(explanation ? { explanation } : {}), ...(revision ? { revision } : {}) })), usage: data.usage, ms: data.ms }
    save()
  }
  }
  console.log(JSON.stringify(score(answers), null, 1))
}
