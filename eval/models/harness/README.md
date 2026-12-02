# The model eval harness

Runs candidate `{model, effort}` configs through THIS checkout's production
code and records every call, so `../FINDINGS.md` can be re-measured after a
provider change or before a tier change. Zero dependencies; Node 22+.

```sh
# the three tiers, both tasks, 2 reps (~$1.50 on 2026-09-21 prices; astra is $1.16 of it)
OPENAI_API_KEY=... node eval/models/harness/run.mjs \
  --configs gpt-5.6-luna@medium,gpt-5.6-terra@low,gpt-6-astra@low --reps 2
# every config FINDINGS.md measured (~$3.25)
OPENAI_API_KEY=... node eval/models/harness/run.mjs --configs all --reps 2
# mechanical scores for whatever is in eval/models/results/
node eval/models/harness/score.mjs [--rep 1] [--detail] [--json out.json]
```

### Claude (2026-12-02)

A `claude-*` config runs through the server's Anthropic provider
(`server/lib/providers/anthropic.js`): `run.mjs` sets
`TRACELY_LLM_PROVIDER=anthropic` for its own process and needs
`ANTHROPIC_API_KEY`. The provider is process-wide, so a run is all Claude or
all OpenAI. Effort is `low`, `medium` or `high`. Priced in `lib/core.mjs`
(`claude-haiku-5-5`, `claude-sonnet-5-5`, `claude-opus-5-5`).

```sh
node eval/models/harness/run.mjs --configs claude-haiku-5-5@low,claude-haiku-5-5@medium,claude-sonnet-5-5@low --reps 2 --dry   # 62 calls a config
ANTHROPIC_API_KEY=... node eval/models/harness/run.mjs --configs claude-haiku-5-5@low,claude-haiku-5-5@medium,claude-sonnet-5-5@low --reps 2 --cap 3
node eval/models/harness/score.mjs   # scores every result file in results/; luna's rows appear only if luna ran into it too
```

Measured before switching anything: luna@medium's 110/110 on the check is
the bar (`../FINDINGS.md`). Claude asks for no OpenAI-only feature on these
two tasks; the differences in how the provider bridges a web search are in
its header and do not touch them.

### Claude, start to finish (a lost key included)

On Windows, in PowerShell. The key goes from the Console to a password
manager and that one window, never into the repo, Discord, a chat, or the
Claude app's terminal panel (an agent can read that panel).

1. **A key.** A parent opens the Claude Console (platform.claude.com),
   Tracely's organization (linked to the Max plan's credits from claude.ai →
   Settings → Billing): API keys → Create key → copy it into a password
   manager. A lost key cannot be shown again: make a new one, then delete the
   old. Keep the organization's monthly limit low (about $5), auto-reload off.
2. **A window.** File Explorer → the repo folder → type `powershell` in the
   address bar. `git branch --show-current` names the branch with this
   harness (`feat/anthropic-provider` until #74 merges; then `main`, after
   `git pull`).
3. **The key, into that window only** (nothing shows as it is pasted):
   ```powershell
   $env:ANTHROPIC_API_KEY = [Net.NetworkCredential]::new('', (Read-Host -AsSecureString 'Anthropic key')).Password
   ```
4. **The measurements.** All four check sets and the critique ran on
   2026-12-02 (`../FINDINGS.md`); their results stay in `results/` and are
   not run again. To run them anew (about 20 cents):
   ```powershell
   node eval/models/harness/run.mjs --configs claude-haiku-5-5@medium --tasks check --reps 2 --checkset eval/models/checkset-hard.json --out 'eval/models/results/hard/<config>.json' --cap 1; node eval/models/harness/run.mjs --configs claude-haiku-5-5@medium --tasks check --reps 3 --checkset eval/models/checkset-narrative.json --out 'eval/models/results/narrative/<config>.json' --cap 1; node eval/models/harness/run.mjs --configs claude-haiku-5-5@medium --tasks check --reps 3 --checkset eval/models/checkset-long.json --out 'eval/models/results/long/<config>.json' --cap 1
   ```
   `--cap` counts the whole ledger, so raise it once the ledger nears $1. A
   run that stops resumes when the same line is run again.

   **The extension's lookups** (about 10 cents), the path `run.mjs` never
   touches: five claims, two true, two myths and one with an invented
   study, each through `/api/sources/stream` with `verify: true` on a local
   server, as the extension looks a claim up before flagging it:
   ```powershell
   node eval/models/harness/lookup-smoke.mjs
   ```
   Each line says `ok`, `miss` or `HARM` (a myth backed, a true claim
   refuted), the sources and their quotes, and which model answered. Add
   `--claim "..."` for a sentence of your own.

   **The source judge** (about 30 cents, about 10 minutes): the verifier
   every lookup runs after its search, on fixed lists, at effort low (what
   production would run) and medium. Five myths with pages that debunk them,
   their true opposites with the same pages, and `eval/goldset`'s 310 judged
   sources, beside luna's answers on the same lists:
   ```powershell
   node eval/models/harness/judge-claude.mjs
   ```
   Results go to `eval/goldset/runs/<date>-verify-claude-<effort>-on-<set>.json`
   (committed, like the other runs) and the summary prints at the end. A run
   that stops resumes when the same line is run again. `--prod` sends the
   same lists to production's luna instead (no key; the myths cost about a
   cent).
5. **Close the window** (the key goes with it). Scoring is free:
   ```powershell
   node eval/models/harness/score.mjs --results eval/models/results/hard --checkset eval/models/checkset-hard.json
   ```
   (the same with `narrative` and `long`). The bar is luna@medium's own runs
   (`../FINDINGS.md`, the 2026-10-30 section): hard 96% with 2 critical in a
   local run of 2026-10-01 and 92% on production; narrative and long 100%.
6. **Switching** (measured 2026-12-02: not as the main provider, since the
   lookups' judge accepts fewer good sources; as a backup in an OpenAI
   outage). Name Anthropic in PRIVACY.md
   and the website's copies; in Railway → `Tracely` → Variables set
   `ANTHROPIC_API_KEY` (the saved key) and `TRACELY_LLM_PROVIDER=anthropic`,
   keep `OPENAI_API_KEY`, then Deploy and run `server/scripts/healthcheck.sh`.
   **Undo:** delete `TRACELY_LLM_PROVIDER` and Deploy; everything is back on
   OpenAI in about two minutes.
7. **A key lost after the switch:** make the new key, put it in Railway's
   `ANTHROPIC_API_KEY` and Deploy, and only then delete the old one in the
   Console. Deleting first takes every check down (`no_key`) until the new
   key is in. Out of credit, or no key at hand: undo as in 6.

`--dry` lists what would run without calling anything. Other options
(`--tasks`, `--essays`, `--claims`, `--sentences`, `--batch`, `--cap`,
concurrency) are documented at the top of `run.mjs`. Runs are resumable: an
item already recorded `ok` for a rep is skipped. Results and the spend ledger
go to `eval/models/results/`, which is gitignored — they carry raw model
output and are not committed.

## Against production (`run-prod.mjs`)

The OpenAI key lives only on the server, so a laptop measures the check as
users get it: every checkset essay goes to `POST /api/check` on
`api.jointracely.com` through the beta pool (`X-Tracely-Beta`, read from the
environment, never printed), as the extension's first check of a document
sends it. The deployed prompt, model and effort are what is measured, and
`/api/status`'s commit names the config (`prod-<commit>`).

```sh
node eval/models/harness/run-prod.mjs --dry                      # 28 calls: checkset ×2, hard ×2, narrative ×3, long ×3
TRACELY_BETA_TOKEN=... node eval/models/harness/run-prod.mjs     # ~10 min, ~10-20¢ of the beta pool; scores when done
node eval/models/harness/run-prod.mjs --score --dir eval/models/results/prod-<date>
```

Each set is scored twice: `prod-<commit>`, the server's verdicts (the rows
`../FINDINGS.md` has measured since 2026-09-23), and `prod-<commit>+ext`, what
`extension/content.js` on this checkout shows of them (`flagShown` on an
essay, `coveredByLaterCitation`) — a hidden flag counts as an unmarked
sentence. Paced at one call every 4 s (the 20/min caller limit), resumable,
`--cap` 1 USD.

## No patched server

The harness imports `server/lib/factcheck.js` and `server/lib/reasoning.js`
from this checkout and calls them exactly as the routes do. Nothing on disk is
patched. (The original run used a private server copy with three patches;
none is needed now: the tier ids and their prices are the server's own, and
the old `supportsEffort` patch changed no behaviour.)

A candidate that is NOT one of the server's tiers (e.g. `gpt-5-nano`,
`gpt-4.1`) would be coerced to the fast tier by `chooseModel`. `run.mjs`
therefore adds each such model to the server's exported `ALLOWED_MODELS` set
in its own process only, and says so on the console. Every record carries the
model and effort each HTTP call actually SENT (`http[].model`,
`http[].effortSent`, `effortMismatch`), so a silent substitution cannot pass
unnoticed.

## How each task maps onto production

**check** calls `runFactCheck({ text, sentences, model, effort })`, exactly
what POST /api/check does, with its validation limits re-applied (text <=
30,000 characters, 1-40 sentences, each <= 2,000). One essay is one call with
all its sentences, keyed by the extension's `hashText()` — the first check of
a freshly opened document. Note the harness calls `runFactCheck` directly, so
the route's per-tier effort pin (`checkEffort`) does not apply:
`gpt-5.6-luna@low` really runs at low.

**critique** calls `critique({ claimText, strengthScore, evidenceSummary,
referenceCheck?, model, effort })`, the desktop branch of POST /api/critique.
The desktop sends no effort, so production runs the server default, `low`.
The request bodies are `../critique-inputs.json`, built once by the desktop's
real pipeline (detection, live OpenAlex / Crossref / PubMed / Wikipedia /
World Bank retrieval, MiniLM ranking, reference checks, the evidence summary)
and frozen, so every config sees identical input. The expected verdicts are
`eval/critique/expected.json`.

## What the numbers are

- **Cost** is computed from each call's raw usage block at `lib/core.mjs`
  `PRICES`, including cache writes
  (`usage.input_tokens_details.cache_write_tokens`, 1.25x input on luna,
  terra and astra). `score.mjs` also reports a "cold" cost that prices all
  input at the cache-write rate (or the input rate for models without one).
  Back-to-back runs share a long system prompt and get cache hits sporadic
  production traffic would not, so read measured and cold as a range.
- **Latency** is from wherever you run it, with calls in flight
  concurrently — not from the production server.
- **Effort fallback.** If a model 400s blaming effort, the server silently
  retries without it and disables it for that model for the process. Every
  record carries `effortSent` / `effortMismatch`; `score.mjs` counts them.
- **Spend cap.** Every call reserves an estimate in the ledger before it
  starts and settles its real cost after; a call is refused once settled +
  open reservations + its own reservation would reach `--cap` (default $12,
  ledger-wide across processes).

## Fidelity caveats

1. The critique inputs were captured with no Semantic Scholar key (that
   provider returned nothing, as in packaged builds), with the paid web
   fallback answered 503, and without the stance model (packaged-build
   behaviour; it only affects `strengthScore` support). Detection missed 2 of
   the 26 claims in 3 draws; for those `claimText` is the whole sentence and
   the search came from detecting on it alone (`detection:
   "fallback-solo-detect"`).
2. The critique set is near ceiling: almost every config misses the two claims
   whose retrieval found no relevant source, leaving about 2 points of
   headroom. Differences show mostly in verdict nuance, cost and latency.
3. gpt-4.1 runs as the server would call it — no reasoning parameter, default
   temperature. The retired relay used temperature 0.
