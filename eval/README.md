# eval/ — what is live and what is a record

Two kinds of thing live here. Mixing them up costs money or sends an agent
chasing a number nobody is measuring any more.

## Live (run these; each spends real API money — say what a run costs first)

| Path | What | Run |
|---|---|---|
| `models/harness/` | The model eval behind every tier, effort and prompt decision. Sets: `checkset.json`, `checkset-hard.json`, `checkset-long.json`, `checkset-narrative.json`. Results are gitignored; conclusions go in `models/FINDINGS.md`. | `models/harness/README.md` |
| `models/FINDINGS.md` | The dated log of what was measured and decided. Append a dated section; never rewrite an old one. | — |
| `revision/` | Fix-in-doc revision checks. | its README |
| `kinds/` | The model's kind of writing (`/api/kind`) on the extension's three corpora of 937 documents, beside the rules (`readKind`). About 0.1¢ a document: $0.31 for the fresh set, $0.94 for all three. | `kinds/run.mjs` (against production, beta pool), then `kinds/score.mjs` (free) |
| `citefit/` | The wrong-source check (`/api/check` with `citeFit: true`) on 90 cited sentences written blind, 36 more that cite a work by name over a Works Cited, and the owner's twenty-sentence answer key. Twelve checks, a few cents. The bar for `FEATURES.citeFit` is at the top of the script. | `citefit/run.mjs --out …` (against production; beta pool with the token, else one anonymous free install), then `--score` (free) |
| `citedwork/` | "Find the cited work". **Free, and the exam before any citation change:** `node eval/citedwork/names.mjs` (72 famous works cited by a name and a year; bar 60), plus `server/test/citation-exam.test.js`, which scores `runs/2026-12-23-read.json` in every `npm test`. Paid, a few cents: `run.mjs` (the model's check on 36 real and 11 invented citations). | `citedwork/names.mjs` |
| `secondlook/` | The second look at sentences checked with others (`server/lib/secondLook.js`): what a check says first, and after each doubtful pass is asked about by itself. `fresh.json` is 120 sentences (60 wrong, 60 right) in 15 essays by a writer told nothing about the tool: score it once, never tune on it. Free: `run.mjs --replay runs/2026-12-24-labelled.json`. | `secondlook/run.mjs --set fresh --out …` (against production, a few cents), then `--score` (free) |
| `plainfacts/` | 42 well-known false facts and their true look-alikes on `/api/check`, alone and in fours. A few cents. After a deploy that touches the check: `notes:1f,post:1f` (bar: 82 of 84 called false), then `notes:1t,essays:1` (none called false). The first is one free caller's day and so is the second. | `plainfacts/run.mjs --out … --plan …` (beta pool with the token, else one anonymous free install), then `--score` (free) |
| `annotations/` + `scripts/validate-annotations.mjs` | Hand labels for the desktop retrieval eval and their validator. | `npm run eval:validate` |
| `RUBRIC.md` | The grading rubric the server's `/api/grade` prompt is built from (`server/shared/rubric.js`; `server/test/rubric.test.js` pins the port). | — |

The `eval:*` scripts in the root `package.json` drive the **desktop** retrieval,
citation and critique evals against `eval/reports/`; they are paid runs. Ask Sam
before running one.

## Records (frozen, August 2026 — read, do not update)

- `baseline.md` — the labelled retrieval baseline (30/102 precision) that the
  desktop's scoring in `src/main/services/search/` was fitted against. Source
  comments cite it by this path; leave it here.
- `rerun-2026-08-09.md`, `label-review-01.md` — the rerun and label audit.
- `retrieval/`, `critique/`, `fabrication/`, `citations/`, `bibliography/` —
  each folder's `FINDINGS.md` is the record of one August measurement, with the
  scripts that produced it. `critique/expected.json` was written before the run
  it grades, on purpose.

`preview.html` and the `*-cache.json` files are build output and HTTP caches;
they are ignored and rebuilt by the scripts.
