#!/usr/bin/env node
// The second look at sentences checked with others (server/lib/secondLook.js), measured on the live server.
//
// A server that does not have it yet is asked for its two halves: a group of
// sentences with their whole essay (what a check sends today), then each
// sentence `secondLooks` picks from that answer, by itself, with the document
// `paragraphLookText` makes. Both functions are the server's own, so what is
// measured is what ships. `settleSecondLook` then decides, offline.
//
//   node eval/secondlook/run.mjs --set fresh --group 8 --out eval/secondlook/runs/<name>.json [--only wrong|right] [--max 60]
//   node eval/secondlook/run.mjs --score eval/secondlook/runs/<name>.json
//   node eval/secondlook/run.mjs --replay eval/secondlook/runs/2026-12-24-labelled.json   (free: saved first answers, saved second looks)
//
// --set    fresh (fresh.json: 15 essays written and fact-checked by a writer
//          who was told nothing about the tool) or labelled (eval/models/checkset*.json)
// --only   which picked sentences get their second look in this run: the wrong ones, or the right ones
// --max    the most requests this run sends. One caller gets 150 checks a day and
//          20 a minute (shared/plan.js); the run stops at the first refusal and resumes with the same --out.
//
// Paid: about 0.06 cents a group and 0.03 cents a second look. Only the text is sent, never the label.
// The caller's id is read from SECONDLOOK_INSTALL and never written to the results.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { fileURLToPath, pathToFileURL } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const { secondLooks, settleSecondLook } = await import(pathToFileURL(path.join(HERE, '..', '..', 'server', 'lib', 'secondLook.js')))
const { shardSentences } = await import(pathToFileURL(path.join(HERE, '..', '..', 'server', 'lib', 'factcheck.js')))
const argv = process.argv.slice(2)
const arg = (k, d = null) => { const i = argv.indexOf(`--${k}`); return i === -1 ? d : argv[i + 1] }
const read = (p) => JSON.parse(readFileSync(p, 'utf8'))

export function essays(set) {
  if (set === 'fresh') return read(path.join(HERE, 'fresh.json')).essays.map((e) => ({ id: e.id, text: `${e.title}\n${e.paragraphs.map((p) => p.map((s) => s.text).join(' ')).join('\n')}`, sentences: e.paragraphs.flat().map((s) => ({ id: s.id, text: s.text, label: s.label === 'false' ? 'wrong' : 'right' })) }))
  return ['checkset', 'checkset-hard', 'checkset-narrative', 'checkset-long'].flatMap((f) => read(path.join(HERE, '..', 'models', `${f}.json`)).essays).map((e) => {
    const paras = []
    for (const s of e.sentences) { const l = paras.at(-1); if (l && l.key === s.paragraph) l.parts.push(s.text); else paras.push({ key: s.paragraph, parts: [s.text] }) }
    const kind = { false: 'wrong', accurate: 'right' }
    return { id: e.id, text: typeof e.text === 'string' && e.text.trim() ? e.text : paras.map((p) => p.parts.join(' ')).join('\n\n'), sentences: e.sentences.map((s) => ({ id: s.id, text: s.text, label: kind[s.expected.verdict] ?? s.expected.verdict })) }
  })
}

/** Each sentence's answer before and after its second look; `after` is null while the look has not been asked. */
export function settled(run) {
  const out = []
  for (const e of essays(run.set)) for (const group of shardSentences(e.sentences, run.group)) {
    const first = run.groups[`${e.id}|${group[0].id}`]
    if (!first) continue
    const picked = new Set(secondLooks(group, first, e.text).map((s) => s.id))
    for (const s of group) {
      const f = first.find((x) => x.id === s.id) ?? { id: s.id, verdict: 'missing' }
      const again = run.looks[s.id]
      out.push({ ...s, essay: e.id, before: f, picked: picked.has(s.id), after: !picked.has(s.id) ? f : again ? settleSecondLook(f, again) : null })
    }
  }
  return out
}

export function score(run) {
  const rows = settled(run)
  const tally = (label, side) => { const r = rows.filter((x) => x.label === label && x[side]); return { n: r.length, calledFalse: r.filter((x) => x[side].verdict === 'false').length } }
  return {
    wrong: { before: tally('wrong', 'before'), after: tally('wrong', 'after') },
    right: { before: tally('right', 'before'), after: tally('right', 'after') },
    asked: rows.filter((x) => x.picked).length, waiting: rows.filter((x) => x.picked && !x.after).length,
    stillMissed: rows.filter((x) => x.label === 'wrong' && x.after && x.after.verdict !== 'false').map((x) => `${x.id} ${x.after.verdict}: ${x.text}`),
    rightCalledFalse: rows.filter((x) => x.label === 'right' && (x.after ?? x.before).verdict === 'false').map((x) => `${x.id} (${x.before.verdict} at first): ${x.text} — ${(x.after ?? x.before).basis}`)
  }
}

/** The labelled essays' saved first answers, and what each becomes with its saved second looks: "every" when all of them say false, "any" when one does. */
export function replay(saved) {
  const all = essays('labelled').flatMap((e) => e.sentences.map((s) => ({ ...s, text0: e.text }))), out = {}
  for (const [group, rounds] of Object.entries(saved.first)) {
    const t = { wrong: { n: 0, before: 0, every: 0, any: 0 }, right: { n: 0, before: 0, every: 0, any: 0 }, notAsked: 0 }
    for (const round of Object.values(rounds)) for (const s of all) {
      const v = round[s.id], k = t[s.label]
      if (!v || !k) continue
      const picked = secondLooks([s, { id: 'other', text: '' }], [{ id: s.id, verdict: v }], s.text0).length > 0
      const looks = picked ? saved.looks[s.id] ?? [] : []
      if (picked && !looks.length) t.notAsked++
      k.n++
      if (v === 'false') { k.before++; k.every++; k.any++ } else if (looks.length) { if (looks.every((x) => x.verdict === 'false' && x.basis)) k.every++; if (looks.some((x) => x.verdict === 'false' && x.basis)) k.any++ }
    }
    out[`groups of ${group}`] = t
  }
  return out
}

async function main() {
  if (arg('replay')) { console.log(JSON.stringify(replay(read(arg('replay'))), null, 1)); return }
  if (arg('score')) { console.log(JSON.stringify(score(read(arg('score'))), null, 1)); return }
  const OUT = arg('out'); if (!OUT) { console.error('--out or --score is required'); process.exit(2) }
  const run = existsSync(OUT) ? read(OUT) : { set: arg('set', 'fresh'), group: Number(arg('group', 4)), base: arg('base', 'https://api.jointracely.com'), startedAt: new Date().toISOString(), groups: {}, looks: {}, hung: 0, usage: { input: 0, cached: 0, cacheWrite: 0, output: 0 } }
  const install = (process.env.SECONDLOOK_INSTALL || '').trim() || randomUUID()
  const save = () => writeFileSync(OUT, JSON.stringify(run, null, 1))
  const all = essays(run.set), only = arg('only')
  let left = Number(arg('max', 60)), stop = null
  const ask = async (text, sentences) => {
    const r = await fetch(`${run.base}/api/check`, { method: 'POST', signal: AbortSignal.timeout(90_000), headers: { 'Content-Type': 'application/json', 'X-Tracely-Install': install }, body: JSON.stringify({ text, sentences: sentences.map(({ id, text: t }) => ({ id, text: t })), model: 'gpt-5.6-luna' }) })
    const b = await r.json()
    if (r.status === 504) { run.hung++; return null }
    if (!r.ok) { stop = `${r.status} ${JSON.stringify(b.error ?? b).slice(0, 200)}`; return null }
    for (const k of Object.keys(run.usage)) run.usage[k] += b.usage?.[k] ?? 0
    return b.findings.map(({ id, verdict, basis, explanation, revision }) => ({ id, verdict, basis, explanation, revision }))
  }
  // Eighteen at a time, then the rest of the minute: a caller gets twenty a minute.
  const send = async (jobs) => {
    const todo = jobs.slice(0, left); left -= todo.length
    for (let i = 0; i < todo.length && !stop; i += 18) {
      const t0 = Date.now(), q = todo.slice(i, i + 18)
      await Promise.all(Array.from({ length: 6 }, async () => { for (let j; !stop && (j = q.shift());) { const f = await ask(j.text, j.sentences).catch(() => { run.hung++; return null }); if (f) j.keep(f) } }))
      save()
      if (i + 18 < todo.length && !stop) await new Promise((r) => setTimeout(r, Math.max(0, 61_000 - (Date.now() - t0))))
    }
  }
  await send(all.flatMap((e) => shardSentences(e.sentences, run.group).map((g) => ({ key: `${e.id}|${g[0].id}`, text: e.text, sentences: g, keep: (f) => { run.groups[`${e.id}|${g[0].id}`] = f } })).filter((j) => !run.groups[j.key])))
  await send(all.flatMap((e) => shardSentences(e.sentences, run.group).flatMap((g) => secondLooks(g, run.groups[`${e.id}|${g[0].id}`], e.text)))
    .filter((s) => !run.looks[s.id] && (!only || s.label === only)).map((s) => ({ text: s.look, sentences: [s], keep: (f) => { if (f[0]) run.looks[s.id] = f[0] } })))
  save()
  console.log('stopped:', stop, '| hung:', run.hung); console.log(JSON.stringify(score(run), null, 1))
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main()
