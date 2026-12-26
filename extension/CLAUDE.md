# extension/ — the Chrome extension (either developer; Sam uploads)

Read the root `CLAUDE.md` first. `README.md` here says what ships.

## The shape of it

- **No build step.** `manifest.json`, `background.js`, `content.js`,
  `docs-hook.js`, `options.*`, `onboarding.*`, `fonts/`, `icons/` ship exactly as committed
  (`server/scripts/pack-extension.sh`). `dev/` never ships.
- **`content.js` is one 6,700-line file with a FILE MAP at the top.** Add code
  inside the section it belongs to. The lines marked `TEST ANCHOR`, and every
  marker in `server/test/helpers/anchors.js`, are fixtures that
  `server/test/ext-*.test.js` slice by: never rename or re-indent them
  (`ext-anchors.test.js` fails by name if you do).
- **`FEATURES`** near the top of `content.js` switches whole features off
  without deleting code (flow flags, Explain in depth, the citation toggles are
  off; genre detection, evidence hints, local checks are on). Prefer a switch
  to a deletion.
- **`background.js`** relays every API call; its `API_PATHS` must stay inside
  `EXTENSION_API` in `server/server.js` (`ext-api-paths.test.js`). A new route
  is appended on the server first, deployed, then used by a build.
- **`docs-hook.js`** is the in-page engine for Google Docs (reads, marks,
  Fix in doc, Cite in doc). `ANNOTATION_REQUESTER` is our Web Store id and is
  pinned by the manifest `key`, so every build — unpacked betas included — has
  the same id (`test/spend.test.js` derives it from the key and holds the hook
  to it). Chrome runs one at a time: remove the old entry before loading.

## Two listings (2026-10-21)

The Web Store item Tracely will publish to is on **Merrick's** developer
account, id **`pkaihmliboboiafoodfaoflflcpipcnd`**. It is a **draft**: it was
created on 2026-10-21 to fix the id, which the manifest `key` pins, and
nothing has been published from it (owner, 2026-10-24: "none is published
yet"). Builds since 2.21.69 carry its id.
- **Publish to that item, never a new one.** A new item gets a new id, and
  then the manifest `key`, Supabase's redirect allowlist and
  `TRACELY_EXTENSION_ID` would all have to change with it.

The old listing, `dffmoeebkkghhgcklkbmaibfhgiegmdm`, is on Sam's account and
stays at 2.21.1: its installs keep working, because they call the same
server, but they never update. So:
- **The server admits both ids** (`TRACELY_EXTENSION_ID`, comma-separated),
  and Supabase's redirect allowlist has both `https://<id>.chromiumapp.org/`
  addresses. Never drop the old id while its installs are in use.
- **A beta loaded unpacked now has the new id.** Testers remove the old entry
  before loading it.
- **The listing's text** (summary, description, single purpose, permission
  reasons, data use) is in `STORE-LISTING.md` beside this file.

## Tests, version, release

- `cd server && npm test` runs the extension's tests (29 files slice
  `content.js`; the end-of-turn hook runs just these for an extension turn).
- **Bump the version once per PR, in the last commit, with
  `node server/scripts/bump-extension.mjs patch`** (or `minor`). Never in a
  cleanup PR. `ext-docs-edit.test.js` pins the manifest's permissions and
  shape, not the number.
- **Store zip:** `pack-extension.sh` → manifest at the zip root, no
  `beta.json`, no localhost permission; Sam uploads; label the PR
  `needs:sam-store-upload`; the store row in `STATUS.md` moves when he does.
  **Beta zip:** `--beta` carries the Pro-grant token — never to the store.
- The Web Store cannot roll back. The server stays compatible with every
  installed version (`LEGACY_MODEL_TIER`, `EXTENSION_API` append-only).

## Frozen while a build is installed

Routes and their response fields, error `kind`/`message` text, the
401-then-anonymous behaviour, `corsHeaders()`, port 4477, the host, the
Supabase project, the plan names, the Stripe `PORTAL_URL`. Changing any of
them is an extension release coordinated with a deploy, never a server-only
change (`server/CLAUDE.md`, "Two products on one server").

## Sources: only what backs the sentence, with its receipt

`backingSources` (content.js) offers a search result only when it backs the
sentence: `supports`, and `refutes` for a sentence flagged false or
incoherent. Since 2.21.25 it also never offers a source the server could not
read (`verified: false`): until 2.21.97 those sat under a collapsed "Couldn't read these —
check them yourself" with Open only; since then they are not shown at all ("Calm messages", below). A backing source shows its receipt —
"The source says: “…”" and "from the abstract" / "from the page" — in both
panels and the Docs hover card; Cite in doc and Copy cite exist only on the
backing list. A server without receipts (no `verified`) behaves as before.
The server half is `server/lib/sourceVerify.js` (`server/CLAUDE.md`).

**A refuting source is never cited for the sentence it contradicts**
(2.21.68). Owner, 2026-10-18: "the sources it found say that it refutes
this, so why would we cite it in the doc?" `backingSources` still keeps a
`refutes` source for a sentence flagged false or incoherent, because it shows
why the sentence is wrong. But Cite in doc cites the sentence as written, so:
- **No cite buttons on it.** Such a source shows its receipt and its link,
  never Cite in doc or Copy cite (`citableHere`). That holds in the Docs
  panel, the field panel and the hover card, where a refuting source's
  primary is Suggest fix, or Open article when there is no fix.
- **The list says why.** Its title is "Sources that disagree with your
  sentence", with a line that points to the fix (`DISAGREE_COPY`).
- **The search button is renamed.** On a wrong sentence it reads "See what
  sources say", not "Find a source" (`claimIsWrong`).
- **After the fix,** the fixed sentence is kept as checked, not sent again
  (2.21.86, "Edits leave nothing behind" below).

Tests: `server/test/ext-backing-sources.test.js`.

Since 2.21.41 every source row says how citable it is, beside its publisher:
Peer-reviewed, Official, Reference work, News of record, Encyclopedia, or
Check this one, with the reason on hover. The text is the meta's own grey,
because colour means a finding. `backingSources` offers the most citable
first, a stable sort, so within a tier the server's order stands.
`credibilityOf` (the "source credibility" block in the shared helpers) is a
copy of the desktop's `src/shared/sourceCredibility.ts`, decided from the
publisher and never by the model. Tests:
`server/test/ext-source-credibility.test.js`, including a check that the
two copies agree.

**Remove a detail.** Owner, 2026-10-13: only a small part or detail, never
the claim. When nothing backs a sentence but the server found a source that
backs all of it except one small detail (a source with `partial: { quote,
missing, trimmed }`, `server/lib/claimTrim.js` decides what counts),
`backingSources` returns it as `partial`, never in the backing list. Both
panels and the Docs hover card then show `TRIM_COPY`: the source, what it
says, the detail it doesn't mention, the sentence with that detail struck
through, and three buttons:
- **Remove the detail** goes through `docFix` with the trimmed sentence
  (`trimPlan`, key `trim:<hash>`), or `fixInField` in a field. The click
  handlers call `docFix` themselves, because edits only start from a click
  (`ext-docs-edit.test.js`).
- **Copy it without the detail** replaces Remove when Docs cannot be edited.
- **Keep as is** drops the card, and "nothing backs it" is back.

Once the detail is removed, the new sentence's sources are that source,
backing, with its receipt (`trimmedSourceEntry`): no second search. A
partial result is saved with the doc like a source list. Tests:
`server/test/ext-trim-detail.test.js`.

## What Tracely types: plain spaces

Since 2.21.71 (owner, 2026-10-23: "tracely keeps making these big spaces").
Every text typed into a document goes through `typedText` (shared helpers):
Docs mode's `runDocEdit` cleans its job first (`typedJob`, before Review all
or the preview sees it), and field mode's `replaceInField` and `fixInField`
do the same. A model's fix, a source's words or a citation can carry a
no-break, narrow, thin or em space, or two spaces where one belongs.
- **Every `\p{Zs}` becomes a plain space.** Line breaks and tabs stay.
- **Runs of spaces become one**, unless the replaced text has a run of its
  own: a writer's two spaces after a full stop stay.
- **The ends follow the replaced text's**, so a fix never doubles the space
  beside its sentence.
- **Never what is looked FOR** (`find`, `before`): it must match the document.

Which character the owner saw was not identified (the chat turned it into a
plain space), so this covers them all. Tests:
`server/test/ext-typed-spaces.test.js`.

**And no stretched line** (2.21.118, `FEATURES.plainSpaces`). Owner,
2026-12-22: "Tracely fixes it, and I click accept, it makes the spaces extra
large for some reason". The likely cause, found on the stand-in: Docs
stretches every line of a justified paragraph but the last, so a paragraph of
one line looks the same justified or not, until a longer fix makes it two.
- **What is looked at** (`tpSpacesBefore`): the changed paragraph when it was
  ONE line, and each line Tracely added (a Works Cited entry). A paragraph
  that already had stretched lines is the writer's layout and is left alone.
- **How** (`tpKeepSpaces`, `tpStretched`): once Docs has drawn it stretched,
  the hook's `alignLeft` puts the caret there, presses Docs' own shortcut
  (Ctrl/Cmd+Shift+L), checks that no word changed (a letter it typed instead
  is undone) and gives the writer's selection back. A line far from the view
  isn't drawn yet, so it is looked at when the writer scrolls there, for ten
  minutes, never while they type.
- It is a step of its own in Docs' history; Undo on the card still takes the
  edit back. Not checked in real Docs. Tests: "plain spaces" in
  `ext-type-preview.test.js`, "alignLeft" in `ext-docs-edit.test.js`.

## Every card ends in a fix

Owner, 2026-10-08: a card with only Dismiss is a comment, not help. Since
2.21.26 each note offers the edit it asks for, made in the Doc with Undo:
an unnamed source is **named** from a backing source ("Some researchers have
argued" → "Lee (2021) has argued", `nameTheSource`, the style's own marker);
a line that doesn't belong, a correction left in, a reference listed twice or
cited nowhere gets **Delete** (asks once more first; `deleteEditFor` replaces
the passage and a neighbouring sentence with that sentence, because the hook
never deletes outright); a quote without its page gets a **page box**
(`pageEditFor`; the writer types the number, Tracely never supplies it); a
review note with a rewrite gets **Rewrite in doc**. Tests:
`server/test/ext-card-fixes.test.js`.

## Calm messages: Tracely says what is, not what failed

Since 2.21.97. Owner, 2026-12-17, with a screenshot of the panel's header in
red: "get rid of red text errors here … many times it says that text too
large, cant scan … generate better error messages for everything. Please
also try to find ways to minimize errors a lot." And, of a card that read
"Nothing backs this as written / The search found 1 source on this topic,
but none says what this sentence says … ▸ Couldn't read these — check them
yourself (2)": "people think they are errors. Number 1, get rid of the
couldnt read these, people dont need to know that. Number 2, instead of
saying nothing backs this as written, say not found on internet, fix claim
or delete claim. Make it seem like tracely is right, not that tracely failed
searching … Generally think of all instances of things like this and fix all
of it".

**Not found online** (`NOT_FOUND_COPY`, beside `RECEIPT_COPY`). One block
for every claim no source backs (`notFoundHere`: searched, nothing backing,
no detail to trim; pages it couldn't open count as nothing), a looked-up
"unverified" claim, and an unnamed study (`UNFOUND_COPY` now reads from it):
- **Its title** (`notFoundHead`): "Not found online", "Statistic not found
  online" (`isStatistic`) or "Study not found online" (`unfindableStudy`).
  The verdict label for `unverified` is the same ("Unverified claim" until
  2.21.97). The desktop and `server/shared/marks.js` still say "Unverified
  statistic" for their own kind.
- **Its words:** "No source online says this. Fix the claim or delete it."
  (`NOT_FOUND_COPY.body`; a study's and a field's say the same their way).
  No count of pages, no "Tracely couldn't", no "Search again".
- **Its buttons**, in the card's grid: **Fix claim** (the check's own fix
  when it has one, `data-doc-fix`; else what a source says on the point,
  `findBetterClaim` or a study's `findReplacement`, which is Free's shining
  upgrade button, `betterBtnHtml`) and **Delete claim**. A field can't
  delete, so it has Fix claim and says to delete it. The Suggested fix block
  shows with it.
- **Gone:** the unread list (`unreadSourcesHtml`, `dmUnread` return
  nothing), the panels' "nothing backs it" and evidence-first branches, the
  hover card's "Couldn't read these" title, and the locked plans line under
  the study card.

**Status line and failures** (`failureStatus`, beside `offlineError`). The
header's status is never red (`.status.error` is `--w-faint`) and never the
server's or Chrome's words:
- offline: "Reconnecting. Checks resume on their own."
- a timed-out or cut-short check ("The model took too long to answer — try
  a smaller portion of text.", the owner's "text too large"): "Still
  checking. Long passages take a moment." (It is retried by itself, below.)
- the extension reloaded: "Tracely updated. Refresh this page to keep going."
- the plan's limit: the server's words, which say when it resets.
- A search: `searchFailureNote` ("Searching is slow right now. Try again in
  a moment.", "You're offline. Search again when you're back.", …); a
  cited-work lookup: `citedFailureNote`; an edit Docs refused:
  `editReasonText` ("Google Docs was busy. Try again in a moment"). The
  refusal's code still goes to Copy diagnostics. Hover-card failure titles
  are grey (`DM.hint`), never red: colour only means a finding.
- Smaller: a live search's page it didn't open is "Skipped"; Show me where
  that can't find its line says "Scroll a little, then try again".

**Fewer errors at the source:**
- **A smaller batch, at once** (`nextCheckSize`, `CHECK_SIZE`, beside
  `holdFailed`). A check sends up to 40 sentences. One that timed out or was
  cut short is sent again on the next read at half the size, down to 8 (one
  of the server's shards), instead of being held 30 s to fail the same way;
  each answer grows the size back by half. In production, 7 of about 400
  checks in three days timed out, all large batches.
- **The server keeps what answered** (`server/lib/factcheck.js`
  `runFactCheck`). A sharded check whose shard fails for any reason, not
  only a timeout, answers with the other shards; the failed sentences are
  absent, which every installed build already re-sends. Server-side, so it
  needs a deploy; nothing in the response changes.
- **Offline that wasn't** (`background.js`). The hosted server gets 5 s to
  answer the probe (`HOSTED_PROBE_TIMEOUT_MS`; it had the local server's
  1.5 s, so a slow school network read as offline for a minute). Down, it is
  probed again after 10 s (`PROBE_RETRY_MS`), not 60. A call whose
  connection dropped probes once more and is sent again.

Not checked in real Docs. Tests: `ext-unfound-study`, `ext-backing-sources`,
`ext-find-source`, `ext-check-timing`, `ext-reconnect`,
`factcheck-shards` (all in `server/test/`).

## The live source search

Since 2.21.29 the Docs search runs through `searchSources` →
`POST /api/sources/stream` (server-sent events, relayed by `background.js`
over a `tracely-stream` port) and the card shows what is happening: the real
sites found, each one's reading, then the same answer `/api/sources` gives.
A server without the route (404, or 403 for an unknown route) is asked the old
way; a search the server took on and lost is never asked again (it would pay
twice). The search starts on the press of "Find a source", "Keep writing"
closes the card without cancelling, and a "Sources ready" note says when it
is done. Nothing in the live view says a source backs anything — that is the
receipts' answer. Tests: `server/test/ext-live-search.test.js`.

**Every search is drawn as it runs** (2.21.107). Owner, 2026-12-21: "how come
underlines that are stated as statistics not found online say finding evidence
on this point... when I say fix claim? I thought it already made up its mind?
And when searching for sources, its just a single static line. People think
that means it just doesnt work. Mockup a searching animation (with favicons)
on figma and implement it", then "make sure to always use favicons". The
design is the Figma file "Tracely searching animation"
(`UGVtXZNZZplT7U6CNWNMxV`, in Herrick's drafts).
- **Fix claim's words.** The verdict was decided; Fix claim searches for what
  a source says on the point, to quote as the fix. Its loading line read
  "Finding evidence on this point…" (a study) or "Finding a better claim…",
  under one still line, so it looked like a second check. Both now say
  "Finding a source to fix it with" (`UNFOUND_COPY.finding`,
  `BETTER_COPY.finding`) over the animation.
- **One drawing, everywhere** (the "── the live search, drawn" block after
  `faviconUrl`). `liveSearch()` is a search's state; `liveStep` reads each
  streamed event (found, links, read, judging); `liveEvents` repaints once a
  frame, only while that search is the one shown. The panel and Fix claim draw
  `searchAnimHtml` (a line, a lane of the sites' icons, a bar); the hover card
  draws `dmSearchAnim` (rows, as before, with the same states). Find a source
  in a Doc, Find a source in a text box (which never streamed until now: it
  goes through `searchSources` too), Fix claim and Replace with evidence in
  both modes all pass their events; they used to pass `() => {}`.
- **The stages:** a magnifier glides over six empty slots and a light passes
  over them until sites come back; each site's icon pops in, 90 ms after the
  one before; a ring turns round each while it is read, a check pops on when
  it is, and a page it skips fades; while Tracely checks which back the
  sentence, a light sweeps along them. The bar only moves forward and stops at
  90% until the answer. Transform and opacity only; the loops carry a negative
  delay from the search's start (`saLoop`, WAAPI `currentTime` in the hover
  card), so a redraw carries them on. Motion off or reduced: the same states,
  standing still (`.sa.still`).
- **Always the site's icon** (`faviconUrl`): a DOI or handle link now gets its
  resolver's icon, where it got the two-letter tile. A failed image leaves its
  chip's grey, never a letter.

Checked on the Docs stand-in with a scripted stream (found, links, five reads,
judging, done): the panel's card went from the magnifier to the icons, their
rings and checks, the skipped ones faded, then the answer; the hover card's rows
did the same. Not checked: real Docs, a text box, dark mode, Fix claim in the
browser (the tests cover its markup). Tests: `server/test/ext-live-search.test.js`.

**What a search sends as context** (2.21.70; Codex review C2): the
sentence's own neighbourhood, never the document's head (`searchContext`,
shared helpers).
- A text of at most 6,000 characters is sent whole, as before.
- Longer, the window is centred on the sentence's own place (`seg.start`/
  `seg.end`, so a repeated sentence keeps its occurrence), and moves in to
  sentence or paragraph ends.
- Every search sent the first 6,000 characters until 2.21.70, so a claim
  past them was searched without its paragraph.
- Replace with evidence sends 3,000 characters, because its reworded claim
  is not in the text and the server then keeps only the context's first
  3,000 (`claimWindow`).

Tests: `server/test/ext-search-context.test.js`, which includes the server's
`claimWindow` on the claim the review lost at offset 8,001.

## Answers as they come (2.21.121)

Owner, 2026-12-23: "is there a way we could have it check faster? Like
grammarly does", then "Build all three". A pasted 25-sentence essay showed
nothing for 17 s, although most answers were in at 5 s.

- **Each part is drawn as it arrives** (`checkSentences`,
  `POST /api/check/stream`, `FEATURES.liveCheck`). The server checks up to
  four sentences a call and sends each call's answers when it finishes. Both
  `cycle()`s take them with `take`, which keeps only what is new: the last
  event repeats every answer, and a lookup or a fix may have moved a sentence
  on since. A later answer for a sentence replaces an earlier one (a wrong
  source is found beside the check, not after it). An older server is asked
  the old way (`liveCheckMissing`); a check it took on and lost is an error,
  never asked again, because that would pay twice.
- **A finished sentence or a paste is read at once** (`endsSentence`,
  `inputEndsSentence`, `sentenceDone`): 1.5 s later in a Doc, because
  Google's export has the text only once it is saved, with one more read if
  it had nothing new; 0.35 s later in a field. A running check finishes
  first. Never sooner than `READ_FLOOR_MS` after the last read, nor while
  Google is throttling. The timer's 3 s reads now stop 12 s after the last
  key (30 s before), so a Doc is not read more often overall.
- **Lookups start with the first part, two at a time.** While the check is
  still answering, only statistics are looked up, since they always come first;
  the rest is picked from the whole answer. `lookupLeft` holds a check to the
  same five in all its parts, so nothing costs more.

Timed on the Docs stand-in with the real model, one run each, old then new:
the first fact underlined after a paste 22.6 s and 4.2 s, the last 22.6 s and
11.8 s; a typed sentence 3.3 to 5.2 s and 2.8 to 3.4 s (three each); five
lookups of 12 s decided in 92 s and 40 s. Not timed in a real Google Doc.
Tests: `server/test/ext-live-check.test.js`, `ext-lookup-first.test.js`.

## Citations in context

Since 2.21.30: a citation that names only a person ("(Shiraishi)") asks
`/api/compare-source` with `author` + the essay's subject words. Since 2.21.122
what comes back is only a list of candidates: each is checked against the
sentence before it is offered ("The work you cited", below). A sentence excusing a
missing detail ("does not need a publication date because…") is the writer's
note: never a verdict on it, its card offers Delete and Find the cited work,
never a search to cite it. **One underline per span:** a note over the whole
of a flagged sentence rides on that sentence's mark ("Also here" in its card);
one on its citation sits beside it (`tipCoversSentence`, `factSpanOf`). Tests:
`server/test/ext-citation-context.test.js`.

## The panel

Since 2.21.31 (owner, 2026-10-08: "make this more organized polished …
restructure it") the panel is one list, most serious first: **Claims**, then
**Citations** (the citation notes and the reference list's), then **Writing
feedback** (the review's notes and the stray lines), then the folded
evidence. `foldCards` keeps one card open — the underline last clicked or the
card last opened (`focusCard`), else the first, kept open while the writer
works in it — and folds the rest to a title and one line. The header never
says "all clear" over open notes (its counts: below); the launcher counts the
citation notes too. A citation that is only a surname after a reported claim
("(Shiraishi)", no Works Cited entry) is "Citation names no work" and runs the
author lookup, not "Unnamed source". Tests: `server/test/ext-panel-layout.test.js`.

Since 2.21.54 (owner, 2026-10-14: "remake this extension widget overlay but
more clean. Right now too cluttered, confusing, not well structured, wordy
… include the tracely logo somewhere but make it a solid color") the panel
follows the Figma frame **Overlay Mockup - Widget (Clean)** (Real Tracely
UI, node `627:165`; its components are on the board beside it, `626:147`).
From top to bottom:
- **The header:** the Tracely mark in solid brand orange
  (`MARK_SOLID_SVG`, traced from the store icon and inlined, so no page
  policy can refuse it), the name, and the kind-of-writing chip. What that
  kind means for citations is the chip's hover (`genreNote`). Then Turn off
  (a power icon; in a field it is "Turn off on this site"), Settings and
  Close.
- **One row of tabs** is the count, the filter and the legend at once
  (`panelHeadHtml`): All, then Errors, Evidence and Citations. Each has
  its kind's icon in its line's colour (`kindIcoHtml`, `.k-*` from
  `MARK_COLORS`) and its count, and the long words ("4 factual errors") are
  its title. A tab leaves only its kind's cards (`panelFilter`, in
  `foldCards`), with its first card open. All, or the same tab again,
  shows every kind. There is no legend row and no "Claims (N)" heading: the
  groups are named for screen readers only.
- **The list:** the open card shows its kind, the sentence (two lines),
  why, the suggested fix, then Apply fix · Find a source · a copy icon (Copy
  fix where Docs can't be edited). "Or paste a URL" appears only once a
  search has run for that sentence. Folded cards are one row each: a
  tinted icon tile, the title, one line of the sentence and a chevron.
  `decorateCard`'s buttons go before the copy icon. The "Reading this as …"
  line stays only for a kind Tracely is quiet on, where it explains the
  empty panel.
- **The footer** is drawn only when it offers something: "N fixes to
  review" · Review all (`walkOfferHtml`, the old "Let Tracely fix these"
  strip), or a site's "Turn on for this site".

Buttons are 8px rounded rectangles and the panel is 440px wide.

**A press is never lost to a redraw** (2.21.84; owner, 2026-12-11: "the
all, errors, evidence, and citation buttons on top dont work"). Every render
replaces the whole panel, and a live search or a lookup renders on each event
it streams. A button replaced between the press and the release never gets
its click, so the tabs (and any button) failed while Tracely was searching.
`pressGuard` (on the widget's shadow root, `shadow.__press`) holds each
mode's render while a press is down on the panel and runs the latest one just
after the click; a release that never comes lets go after `PRESS_HOLD_MS`.
Reproduced on a Docs stand-in: with the guard off, a tab pressed during a
redraw lost its click; with it on, the filter applied.

**Show me where** (2.21.84; owner, the same day: "add buttons on each of these
that is show me where where it brings you to the underline in the text"). Every
card ends its own row with it (`showWhereButtons`; a row of its own when the
card has none). In a Doc (`showWhere`): Docs draws only the pages near the
view, so the editor goes to about where the sentence's place in the text says,
then a little either side, until `svgLocate` finds it; it is centred and washed
in its finding's colour for 1.6 s. It moves the view only, never the caret or
the text, and never asks for a sign-in (`SIGNED_OUT_OK`). Not found: the button
says "Couldn't find it on the page". Without the annotation layer it goes to
the estimate. In a field the box scrolls to the sentence and the page centres
its underline. Checked on a Docs stand-in that draws only lines near the view
(a sentence ~1,800px down, not drawn at the press, was centred and washed);
not checked in real Docs. Tests: `server/test/ext-press-guard.test.js`.

Since 2.21.89 the "Sources you could cite" cards have it too, under their
quote (owner, 2026-12-14, from a tester: "in the popup theres like 5 cite in
docs that appear, but no underlines"). Those sentences check out, so nothing
in the Doc marks them, and they were the one card without the button
(`SHOW_WHERE_CARDS`). Their wash is the neutral grey, since they are not a
finding. The folded evidence recommendations still have none. Checked on
the Docs stand-in with a looked-up, backed sentence seeded in its saved
checks: the card showed the button under its quote, and at 1100×420 it
scrolled the editor from the top to the sentence, centred it and washed it
grey.

## A named source is a citation issue; an unnamed one needs evidence

Owner, 2026-10-14, on the flawed AI paper: "According to a 2023 study
conducted by Harvard University, approximately 87% …" should be a citation
issue, not "Needs evidence". "A survey of 25 students at a California high
school found …" should be "Needs evidence", not a citation issue, "as the
survey hasnt been verified, so you cant classify the claim as correct but
improperly cited".

`citationHygieneTips` gives each source it doesn't cite one of two kinds:
- **`uncited`, "Source not cited" (amber, a citation issue).** The sentence
  names who did the work (`sourceNamedIn`): the study's own "by" or "from"
  ("study conducted by Harvard University", "research from Stanford"),
  "according to the National Education Association", or a name in the study
  itself ("a 2024 Pew survey"). It never counts a place ("at a California
  high school") or a kind of body ("leading universities"). Its fix is
  Find a source, then cite.
- **`vague`, "Needs evidence" (blue).** Nobody is named. It is counted with
  "need evidence" (`EVIDENCE_TIP_KINDS`), drawn blue (`markKind`
  questionable) and listed under "Unnamed sources".

The note decides the sentence's kind (`attributionBySentence` →
`sourceAttr`, passed to `flagShown`). For a named source, the model's
"needs evidence" and "missing citation" verdicts give way. For an unnamed
one, only "missing citation" does: the model's own "Needs evidence" card
stays (with its explanation and its search first) and carries the note
(`withoutCarriedNotes`, one card, not two). A false or incoherent verdict
never gives way.

Across the 124 argument-genre documents in the repo, 82 unnamed-source
notes turn from amber to blue. Only the paper's Harvard and Pew sentences
are named and uncited. Tests: `server/test/ext-source-attribution.test.js`.

## A reference list made as a list

Owner, 2026-10-14: Tracely flagged the National Education Association
entry as "Not cited in your text" though the paper cites "(NEA, 2024)", and
also underlined the paper's title. The plain text of that paper was already
right, so the difference was in the document. With the References as a
list, each entry arrives with its marker ("* …", "1. …"), which the page
does not show:
- **The entry no longer matched its citation.** `worksCitedBlock` now takes
  the marker off every entry (`LIST_MARK`: bullets, dashes, "1." "1)" "(1)").
  A list numbered for layout, under a paper that cites (Author, year), is
  checked like any other. A list cited by number, (1) or [1], is not traced
  by name. "[1]" and MLA's "---." are kept as they are. A page break or a
  no-break space beside the heading no longer hides the list.
- **The underline fell on the title.** The quote, with its marker, was not
  on the page. `svgLocate` then matched line by line, and the title's first
  line sits inside the entry's own title. A line wholly inside a quote now
  counts only beside the rest of it, on the line above or below.

Which glyph Google Docs' text export uses for a bullet was not checked
against a real export, so every common one is taken off. Across 240
documents in the repo (16 with a reference list), no flags changed. Tests:
`server/test/ext-reference-list-markers.test.js`.

**A list in the writing** (2.21.113). Owner, 2026-12-21, with a Doc of
twenty bulleted facts: twenty errors in the panel and not one underline
("make sure anything on tracely the errors always come with underline").
Each item reached `segmentText` with its marker, so its sentence was
"* World War II ended in 1944.", which no line on the page holds, and
`svgLocate` drew nothing. The check also echoed the "* " into its fix, which
Apply fix would have looked for in vain. Now `segmentText` leaves a line's
marker (`LIST_MARK`, after any indent) out of its sentences, in both modes.
- **A sentence's hash changes with it,** so a list item checked before
  2.21.113 is checked once more.
- **Checked on the Docs stand-in,** whose export writes "* " and whose page
  draws "●" before the words: before, no item was underlined and the cards
  quoted "* The Great Wall…"; after, every flagged item was, and Apply fix
  replaced the words and kept the bullet. Not checked in real Docs.

Tests: `server/test/ext-splitter.test.js`.

**A new Doc** (2.21.119). Owner, 2026-12-23: "sometimes when you first type a
wrong sentence, it flags but doesnt underline, and you need to refresh the
screen for it to underline". docs.new, "Blank document" and New in Drive open
`/document/create`, and Google writes `/document/d/<id>/edit` over that
address with no new page load. `docs-hook.js` was registered only for
`/document/d/…`, so it was never in that page: no text layer, no underline, no
in-doc edit, until a refresh. The owner's own reading had shown it
(`layer: 0`, 13 findings), and it fits the 2026-12-11 report ("some
computers", some buttons do nothing).
- The manifest registers the hook at `/document/create` too, with or without
  `/u/<n>/`. The list of Docs still has none.
- Docs mode needs the Doc's id, so at `/create` it waits for it
  (`awaitNewDoc`, two minutes at most). It used to not start at all when it
  got there first.
- The account slot is read from `/document/u/<n>/create` too.
- **Checked on a stand-in** that opens at `/create` and rewrites its address,
  with the hook only where the manifest puts it: on 2.21.118 a badge of 1 and
  no underline, or no Tracely at all; on 2.21.119 the underline, both ways.
  That Google does the same is inferred from the symptom: not checked in real
  Docs. Tests: `server/test/ext-new-doc.test.js`, `models.test.js`.

**More than 40 findings** (2.21.114). The same day, a longer list: "why
didnt it flag the rest of the stuff?", and a tester: "i put a bullet point
of 50 fake facts and it highlighted like 45 and left 5 out … they were all
the bottom ones". The owner's Doc's saved checks had every wrong fact as
"false", high confidence, so the check had found them all. Drawing stopped
at 40: `requestDocsMarks` sent the first 40 findings to be placed, because
`docs-hook.js` took at most 40 wants, and the notes shared what was left of
the same 40.
- **One cap on both sides, 400** (`DOC_MARKS_MAX` in `requestDocsMarks`, the
  hook's wants). `svgLocate` places only the lines Docs has on screen, so
  more marks cost little.
- **Checked on the Docs stand-in,** 50 bulleted facts all answered false,
  scrolled to the bottom: on main the last ten ("Wrong food") had no
  underline and the 24 above them did; after, every fact line on screen had
  one, and no long task ran. Not checked in real Docs.

Tests: `server/test/ext-long-docs.test.js`.

## Let Tracely fix these, and the panel's header

Since 2.21.33 (owner, 2026-10-08: "it waits a while when it clicks find
citations. It also waits after each fix for you to confirm. I want to have it
finish everything and theres like multiple things waiting for you to
choose"): one press prepares every change `walkPlan` can make. The searches
start together (`fetchSources { batch }`, 3 at a time and 3 a minute — the
server allows a caller 4), and each change is planned by its card's own
function (`docFix`, `docCite`, `docDeleteTip`) with `runDocEdit` only
recording it (`editGate.collect`, nothing sent). The panel lists them as
they are ready — before → after, the backing source — with Accept, Skip and
Accept all; an accepted change is planned again against the doc as it is
then and goes in without a second preview (`editGate.approved`), one at a
time, each after a fresh read. The cursor still types a single card's edit;
nothing drives it through the flags any more. Tests:
`server/test/ext-fix-all.test.js`.

The header counts each kind with its own icon in its finding's colour —
factual errors (red), need evidence (blue), citation issues (amber), and
writing notes when they are on (they are off: see below) — as tabs that
filter the list since 2.21.54 (above, "The panel"); "All
clear" only when nothing is open and the check is done. There is no "next
check in" countdown. The panel drags by its header, stays on screen, is
remembered per site (`tracely.widget.panelPos`), and a double-click puts it
back. Tests: `server/test/ext-panel-layout.test.js`.

Beside the name, a neutral chip says what Tracely reads the writing as
(owner, 2026-10-13). Since 2.21.57 it names one of 56 kinds, and only when
Tracely is sure (`readKind` → `docShown`, `kindTitle`; "56 kinds, named only
when sure", below). An essay's own kind needs 40 words. It is display only:
what is checked follows the kind's genre. Tests:
`server/test/ext-writing-kind.test.js`.

## No overreach: one sentence at a time, no writing tips

Owner, 2026-10-13: "make tracely extension and app both not overpower stuff.
Like for example right now it shouldnt replace more than one sentence at once
which it currently does. It shouldnt help with general writing tips either, so
please remove writing tips in general. That said, from now on needs evidence
should be blue instead of orange."

- **A fix is one sentence for one sentence.** `usableRevision` drops a
  revision of more than one sentence (`oneSentenceFix`, counted with
  `splitLineSentences`), for a card's fix and the "Explain in depth" fix
  alike. A fix saved by an earlier build is held to the same rule when the
  verdict caches load.
- **"Let Tracely fix these" has no Accept all.** Each change is accepted on
  its own; Reject all stays. This replaces the 2026-10-09 Accept all
  cursor tour.
- **No writing tips:** `FEATURES.essayFeedback`, `resumeTips` and `offTopic`
  are false. No `/api/review` call is made, and no essay notes, resume tips,
  off-topic lines or leftover-correction notes are shown. (Since 2.21.105 the
  model's off-topic lines are shaded, the owner's exception: "A line that
  doesn't fit", below.) `detectGenre` still
  runs on every read, since the kind of writing decides what is checked.
  There is no "Writing note" in the legend.
- **"Needs evidence" is blue** (`#2563eb`): its underline, icon, dot and card
  wash. The launcher's count badge keeps the brand orange; it counts
  findings and is none of them.

Tests: `server/test/ext-no-overreach.test.js`, `ext-fix-all.test.js`.

## What a verdict is about

Since 2.21.75. Owner, 2026-10-24, on a twenty-sentence sheet
(`server/test/fixtures/verdict-classes-sheet.js`): "Keep factual truth,
source alignment, and temporal scope distinct." His Doc's saved verdicts
showed that every red came straight from the check (nothing was looked up),
and:
- **True figures with the wrong citation came back "false".** "The IEA
  reported … (UNESCO, 2023)" and WHO's estimate cited to NASA were both
  explained by the check itself as the citation being wrong. Two more of
  the same pattern came back "accurate".
- **Conclusions that don't follow came back "false".** The check's
  explanations ("associations … do not establish …") were its own
  definition of "incoherent", which two similar sentences got.

The check has no verdict for a wrong citation: `wrong_source` comes only
from the separate citeFit call (on since 2.21.119). So `classifyFinding` (shared
helpers, "what a verdict is about") reads each verdict again against what
the check said, with no new call:
- **"false" whose fix changes only the citation** → `wrong_source`, amber
  "Wrong source cited", keeping the check's explanation and fix
  (`citationOnlyFix`). Since 2026-12-23 the server answers those itself for
  a build that sends `citeFit: true`, with no fix: that citation was the
  model's own, never looked up (`citationOnlyFixes`, `server/lib/citeFit.js`).
- **"false" on a premise-and-conclusion sentence** ("Because P, C",
  "P, proving that C", "P; therefore C", "P, these findings show that C")
  whose fix keeps the premise word for word and whose explanation says it
  does not establish the conclusion → `incoherent`, "Doesn't make sense",
  still red (`inferenceOnlyFix`). A false premise, or an explanation that
  states a fact instead, stays "false". Words like "always" decide nothing.
- **"accurate" with one organisation credited in the words and another in
  the parenthetical** → `wrong_source`, with "The sentence credits …, but its
  citation names …" and Find a source (`wrongCitation`). Organisations only
  (an acronym, or a name with a body's word: `orgLike`), never a person.
  One body written two ways is never a mismatch (`sameBody`: one name
  inside the other, or initials found in order, so CDC, DOE and UNICEF
  match their names). It reads more verbs than `orgCredited` does
  ("identifies", "notes", "shows"…) through its `verbs` argument;
  "Source not cited" keeps its own.
- **A "false" whose fix changes the claim stays "false"**: a sentence can be
  wrong and wrongly cited.

A verdict is read once (`cls`, `CLASSIFY_GEN`). New findings are read as they
arrive (`classifyInto` after the findings loop) and saved ones on the next
read (inside each mode's `inheritVerdicts`), so a Doc already checked
changes without being checked again. `FEATURES.verdictClasses` switches it
off. Nothing it produces is looked up, and nothing it changes was, so model
calls and searches are unchanged.

Measured, free: across the repo's 1,854 documents (22,627 distinct
checkable sentences, 422 with one work citation) `wrongCitation` fires only
on the sheet and on one sentence of the owner's 2026-10-15 key: "The
American Academy of Sleep Medicine recommends … (CDC, 2024)", which that key
marks correct, because the CDC republishes the Academy's guidance. The owner
kept the card there (2026-10-24: "keep the AASM card"): it asks the writer
to name in the sentence the source they cite, which holds either way. On the four model checksets (178 sentences) the
credited-but-other-cited and reasoning rules can touch none, and the
citation-only rule only the Fleming sentence (cited and false, twice).

Not covered: a citation that names no body in the sentence's words ("Venus
… (OECD, 2023)") is still citeFit's to judge. A dated estimate given without
its year (WHO's 1.28 billion is 2019's) is not flagged. A wrong citation on
a "Needs evidence" sentence is left to its lookup. Not checked in a browser.
Tests: `server/test/ext-verdict-classes.test.js`.

## Look it up before flagging it

Since 2.21.73. Owner, 2026-10-23: "look them up before flagging them and
instead if they are right dont flag them at all and if they arent flag them
as false claim … Never flag things for being unverified, you call shots".
Of a claim nothing backs: "unverified claim but be more assertive and dont
act like tracely just didnt find it … state recommend deleting it". The
owner chose up to 5 lookups a check, their own allowance, and no flag (a
quiet cite button) for a claim that checks out but cites nothing. The
"look it up before flagging it" block in the shared helpers holds it.
- **What waits.** A "Needs evidence" (`questionable`) or "Missing citation"
  (`needs_citation`) verdict is never drawn, carded or counted
  (`LOOKUP_FIRST`, `lookupHides` in `flagShown`). The unnamed-source note
  ("vague") is not shown either (`tipKindShown`). A false, incoherent or
  wrong-source verdict is drawn as before.
- **A study a later citation seems to cover** (2.21.120; owner's test essay,
  2026-12-23). A "needs_citation" sentence is dropped when a citation later in
  its paragraph covers it (`coveredByLaterCitation`), so a made-up "2023
  survey of 40 teachers" drew nothing: the next sentence, on something else,
  ended in "(Launius 163)". A study the sentence never names
  (`unfindableStudy`) is now "study", not "cited", unless a sentence up to
  that citation points back to it (`POINTS_BACK`: "The researchers also…").
  It is looked up, and drawn only when nothing backs it or a source says
  otherwise. Backed, unread or not looked up, it stays quiet: writers do cite
  a real one a sentence later. Tried live: of 5 real studies 4 were backed
  and 1 unread, none drawn; 3 made-up ones all drawn. It fires on 1 of the
  20,911 sentences in the repo's own essays.
- **What is looked up.** Every sentence `flagShown(…, beforeLookup)` would
  show, so a named or unnamed source's claim is looked up rather than given
  way to its note. Up to `LOOKUP.perCheck` (5) a check, picked statistics
  first, then a named or cited source, then a study (`lookupPicks`). Two
  at a time (`LOOKUP.atOnce`), after the writer's own search, at most 6 a
  minute (`lookupWaitMs`; the server allows a caller 8). One at a time and
  3 a minute until 2.21.121 ("Answers as they come"). A later check picks up
  the rest (`lookupAgain` goes round once more for a check that landed
  mid-run). Verdicts kept from an earlier visit are looked up once
  (`lookupKicked`).
- **How.** `fetchSources(hash, true, { lookup: true })` in both modes: the
  sentence as written (no `correction`), sent with `verify: true`, which the
  server meters on `VERIFY_LIMITS`, never the writer's searches
  (server/CLAUDE.md, "The extension's lookups"). Its signature line is a
  test anchor, so the option is read from `arguments[2]`.
- **What it decides** (`lookupOutcome`, `lookedUp`, kept with the verdict as
  `lookup` and `from`, so a sentence is looked up once while it stands):
  - **A read source backs it:** no flag. If the sentence cites nothing, its
    sources wait folded at the panel's foot under "Sources you could cite"
    (`couldCiteItems`, `couldCiteSectionHtml`), with the mode's own Cite in
    doc and Copy cite, and Show me where (2.21.89). Neutral, never a finding
    colour, never underlined; hidden when Citation issues are off.
    **Since 2.21.91 this is the citations switch's** (below): with the
    switch on, such a claim stays a blue "Needs a citation" card and
    underline, and the folded section is gone.
  - **A read source says otherwise:** "False claim" (`refuted`, red), whose
    explanation is what that source says (`LOOKUP_COPY.refuted`). It keeps
    the check's fix, and its sources show as "Sources that disagree"
    (`claimIsWrong`).
  - **Nothing it read backs it:** "Unverified statistic" when it states a
    figure (`isStatistic`), else "Unverified claim" (since 2.21.97
    "Statistic not found online" and "Not found online", with Fix claim and
    Delete claim: "Calm messages", above) (`unverified`, red,
    counted under Errors and switched with Needs evidence). Its fix is
    deleting it: the check's rewrite goes, and the card is the "study
    Tracely can't find" card (below) in its own words, `LOOKUP_COPY`:
    "Tracely searched for this and nothing backs it. It may be made up, so
    we recommend deleting it…". Replace with evidence is offered only for a
    study. A source that backs all of it but one detail still offers to
    remove that detail.
  - **It found sources but could open none, or the lookup failed:** until
    2.21.105, no flag and nothing said. Since then (owner, 2026-12-20: a
    claim "was never flagged as false"), a claim no lookup can reach is
    drawn as the check called it, blue, with a line saying why (`HELD_NOTE`,
    `heldNote`): signed out ("Sign in and Tracely looks this up for you"),
    out of lookups, a failed lookup, or pages it couldn't open. The hold is
    kept with the verdict (`held`, `holdLookups`, `lookupStuck` in
    `lookupHides`), and a lookup that decides takes it off. A failure is
    tried again after `LOOKUP.retryMs` (10 minutes); out of lookups stops
    them until the page loads again.
  - **A general statement** (`isGeneralStatement`, which never counts the
    first word as a name) is looked up too since 2.21.105, last
    (`lookupRank` 4), and drawn only when a source says otherwise:
    nothing found, a page it couldn't open or a hold draws nothing
    (`generalClaim` in `flagShown`). The owner's "Fortnite readded the
    pirate token in its latest update.", alone in a Doc, had never been
    looked up: its one name is its first word. In the saved production
    checks (`eval/models/results/prod-2026-10-30`, 178 sentences) the check
    called nothing "Needs evidence", so these lookups should be rare.
  - **A claim about the latest of something** ("latest", "newest", "this
    season") is backed only by a source from the last 30 days, since
    2026-12-21 (server `lib/claimRecency.js`, no build needed). The owner's
    "The pirate token was added in Fortnite's latest update." had been
    backed by an article six weeks old; now it is "Not found online", or
    "False claim" when a fresher source says otherwise.
- **Off:** Settings → Checking → "Look for evidence automatically"
  (`prefs.autoEvidence`) brings back the marks as they were, unsearched, and
  `FEATURES.lookupFirst` switches the whole of it.
- **The website has a copy** (2026-10-30, Tracely-Website
  `assets/site/demo.js`, `pages/fact-check.js`): signed in, the same five
  lookups a check, statistics first, at most three a minute, the same
  outcomes. `CITATION_MARK`, `WORTHY_QUANTITY` and `WORTHY_NOT_A_QUANTITY` are
  copied there as they are, so copy them again when they change. It has no
  writing kinds, no `citationWorthy` and no Works Cited checks.
- **Its labels** (2.21.74, the cost counters): each lookup also sends
  `lookupTags` (`lookupTagsFor`), never text, which the server counts
  (server/CLAUDE.md, "The cost counters"):
  - `rank` (lookupRank 0-4; 4 is a general statement, since 2.21.105) and `pick` (its place among the check's picks, 1-5);
  - `doc` (`docSourcesTag`: none, some, or related when another sentence
    with sources shares a figure and a longer word, or three longer words);
  - `elsewhere` (Docs only, `elsewhereTag`: whether another Doc on this
    computer looked the sentence up or only checked it).
  They change nothing the writer sees. They decide whether judging the
  sources a document already has, and remembering lookups across documents,
  are worth building. Tests: `server/test/ext-cost-counters.test.js`.

Not covered: a signed-out writer is never looked up (`needsSignIn`); since
2.21.105 their "Needs evidence" claims show blue with "Sign in and Tracely
looks this up for you" (above). Not checked in a browser: the mock server's search always returns a source it couldn't open
(an "unread" outcome, no flag). Tests: `server/test/ext-lookup-first.test.js`.

## A line that doesn't fit

Since 2.21.105. Owner, 2026-12-20, on a physics lab report ending "Fortnite
readded the pirate token in its latest update.": "That line was just straight
up never flagged. For these types of stuff that dont match, never underline
it. highlight it with a light orange that says it doesnt fit into the rest of
the doc." Asked whether to measure it first, he chose "On right away", so
`FEATURES.fitCheck` is on, unmeasured. It reverses the 2026-10-13 "no
off-topic notes" for these lines only; the old word-overlap rule
(`offTopicTips`, `FEATURES.offTopic`) stays off.
- **Who decides: the model** (`askFit`, server `/api/off-topic`,
  `lib/offTopic.js`, prompt `lib/prompts/offTopic.js`, SHA-pinned). In a
  Doc of 60 words and 3 sentences or more, in a kind that is checked
  (`isArgumentGenre`), after each read (beside `requestReview`). It sends
  the document's first 9,000 and last 3,000 characters, its kind's title,
  and the sentences of four words or more not asked about yet, at most 40,
  never the reference list (`fitCandidates`). At most one ask every 20 s
  (`FIT_ASK_GAP_MS`). An older server (404) or a spent day stops the asks
  on that page. The prompt keeps titles, headings, form fields, the
  assignment's own words, hooks, examples, asides, transitions, citations,
  data and notes, "When in doubt, it fits", and an answer that names more
  than five lines is dropped whole.
- **Kept with the Doc** (`tracely.widget.fit.<DOC_ID>`, `keepFit`,
  `seedFit`, `fitSaved`): each sentence asked about, by hash, and each
  shaded line's reason, so a sentence is asked about once while it stands.
- **The shade** (`SHADE_KINDS`, `SHADE_ALPHA` 0.22, lit 0.38): the line's
  wash is always on in light orange `#ff7a1a` (`MARK_COLORS.offtopic`), and
  its bar is clear, so nothing is underlined. Hovering it and its card work
  as for any mark (the bar is still its hit area). The canvas fallback draws
  a band over the words. Not red: it is not an error.
- **Its card and tab:** "Doesn't fit the rest of your document", the model's
  reason, "If it doesn't belong, delete it.", and Delete this line (the
  two-click delete) or Dismiss, which brings back the line's usual checks.
  It has its own tab, "Doesn't fit", with its own icon (`TALLY_ICON.fit`),
  and counts under it (`tipCat`).
- **A shaded line is nothing else:** no fact verdict is drawn or carded
  on it (`currentIssues`), it is never looked up (`lookupCandidates`), and
  no other note is drawn inside it (`requestDocsMarks`, `allTips`).
- **Text boxes:** not asked (Docs only).

Not checked in real Docs or a browser. Tests:
`server/test/ext-fit-check.test.js`, `server/test/off-topic.test.js`.

**And a line the text contradicts** (2.21.118, `FEATURES.clashCheck`). Owner,
2026-12-22: "maybe you could add flags that say whenever something doesn't
make sense within the whole text". The same reading, with `clashes: true`,
also names a sentence another one (or the title) contradicts, with that other
sentence's words. No call is added.
- It is a note of kind `clash`: shaded like a stray line, in the same tab,
  "Contradicts your text", its line "You also say “…”", and Fix it, which
  goes through the route below with the other sentence as what is wrong.
- **It is still a claim:** checked, looked up and underlined as any other. A
  red finding on the sentence makes the clash moot (`MOOT_IF_WRONG`).
- It goes once the other sentence is no longer in the text. A Doc read before
  this version is read once more.

## Each document's own citations switch

Since 2.21.91. Owner, 2026-12-14: "Some literature needs citations, others
do not. Example, if I only write Lamine Yamal is 19 years old, that should not
need a citation … it's hard for Tracely to tell. Please add a toggle next to
the Tracely logo when you open the widget, and also when you hover over the
widget on the bottom without clicking it, have something extend out of it
with a subtle animation where you turn or turn off whether Tracely should
find citations. And make it clear to the user what this toggle does." Before
it, he found that only false facts were underlined: the true, uncited claims
sat at the panel's foot, where new users never look ("They'll just think that
it's Tracely not working because nothing's getting underlined"). His answers:
on or off only, no guessing; per document; on by default; off still checks
the facts; on underlines a true but uncited fact **in blue**.

- **The switch** (`citationsOn`, after `kindShown`). Each Doc by its id,
  each text box by its site (`citeDocKey`, set by each mode), kept in
  `docPrefs[key].cite` (`setCitationsOn` → `setDocPref`, so every mode's
  settings listener redraws). A document with no choice of its own follows
  Settings → Checking → Citation issues (`showCitations`, on).
  `FEATURES.citationsSwitch` switches the whole of it.
- **On** (`citesAsked`):
  - a "Needs evidence" or "Needs a citation" claim is drawn blue as soon as
    it is checked, signed out too (`lookupHides` is false), and is still
    looked up;
  - a source backs it and it cites nothing: it becomes "Needs a citation"
    (`lookedUp`, `LOOKUP_COPY.backedUncited`, no rewrite), still blue, and
    its card lists that source with Cite in doc. Citing it ends the line
    (`hasCitationMark` in `flagShown`). A claim backed before 2.21.91 is read
    again once (`CLASSIFY_GEN` 2, `classifyFinding`);
  - a source says otherwise, or nothing backs it: red, as before;
  - the unnamed-source note ("vague") shows again (`tipKindShown`);
  - "Sources you could cite" is gone (`couldCiteItems` returns nothing):
    those sentences are the list's own cards.
- **Off:** no "Needs a citation" (not even looked up), no Wrong source cited,
  no citation notes or Works Cited checks (`kindShown`, `tipKindsOn`), no
  evidence recommendations. A "Needs evidence" claim still waits for its
  lookup, so a false or unsupported one is still red and a true one shows
  nothing.
- **Either way** the kinds of writing that never cite (`GENRE_OWN`, a DBQ's
  outside evidence, the quiet kinds) stay as they were. He wasn't asked
  whether On should overrule them; that is the open question.
- **Colour:** "Needs a citation" is blue (`MARK_COLORS`, `VERDICT_WASH`,
  `VERDICT_TEXT`, `MARK_ICON`) and counts under Evidence (`verdictCat`,
  `TALLY`). Wrong source cited and the citation notes stay amber, under
  Citations. The desktop still draws a missing citation amber.
- **Where it is** (the widget chrome, beside `launcherHtml`):
  - **The header,** beside the name: "Citations" and its switch, one button
    (`citeHeadHtml`), what it does on hover, and while it is off a line under
    the tabs with Turn on (`citeOffStripHtml`).
  - **The launcher's shelf** (`citePeekHtml`, `wireCitePeek`): with the panel
    closed, a rest of `CITE_PEEK_OPEN_MS` (250) on the launcher slides out a
    card to its left (right, with the launcher on the left): "Ask for
    citations", one line on what on or off does, and the switch. The whole
    card is the switch. It goes `CITE_PEEK_HIDE_MS` (400) after the pointer
    leaves both; the gap between them counts as on it. Keyboard focus brings
    it out. Its state (`citePeek`) survives every redraw, so it never plays
    its slide twice. Reduced motion: a fade only.
  - Its colours are the panel's ink and control grey, never a finding's.
    Switching needs no sign-in.

Not checked in real Docs. Tests: `server/test/ext-citations-switch.test.js`.

## "Needs evidence" is searched first

Since 2.21.73 this runs only with `FEATURES.lookupFirst` off (above).
Owner, 2026-10-13: "instead of having it say six to double check, please
search for it first and say like look for evidence to back it up". A
`questionable` sentence (the card and legend say "Needs evidence", the chip
"N need evidence") is searched automatically. `EVIDENCE_FIRST` sets the
limits: up to 3 of a check's new, shown flags, one at a time, and never the
writer's last 2 searches of the day. The limit uses the `limits.sources` and
`usage.sources` from the entitlement answer (`noteSearchUsage`), less the
automatic searches started since that answer. When nothing backs the
sentence, the card says so and adds "Look for evidence to back it up, or
narrow the claim." (`EVIDENCE_COPY`). In Docs, the first card says what the
search found and opens it with "See the sources", never with a second
search. When it found nothing, "Find a source" searches again (below). A
failed automatic search stops the rest and is not reported. Every
other flag's automatic search is still behind the opt-in Auto-src switch
(`FEATURES.autoSources`, off). Tests: `server/test/ext-evidence-first.test.js`.

## A study Tracely can't find

Owner, 2026-10-15, on "A study involving 12 college students found that 10
participants reported positive experiences using AI": "something like this
should be flagged as should be deleted, as tracely cant find anything like
this. Furthermore, make it where pro and student plans has tracely find
evidence on the web to replace this with, that fits the text".

- **Which sentences.** A sentence that reports what an unnamed study found
  (`STUDY_REPORTS`, with no one named by `sourceNamedIn` and no citation in
  it), once its search has come back with nothing that backs it
  (`unfoundStudy`). "Nothing" means no source, no detail to trim, and no
  source it couldn't open: an unread page might be that study, so it never
  says "can't find" over one. A named source stays a citation issue.
- **What it says.** The card (both panels, the Docs hover card's problem
  card and its sources step) reads "Tracely couldn't find this study" (since
  2.21.97 "Study not found online", with Fix claim: "Calm messages") with
  **Delete the sentence**. That is the note's one-replace delete
  (`docDeleteSentence`, through the preview, with Undo). The card's own fix
  row goes, so it has one set of buttons. A field can't delete a sentence,
  so there it says to.
- **Student and Pro: Replace with evidence.** The owner chose this over a
  reworded sentence: no model writes it, so every word is the source's or
  names it.
  - Tracely searches the point the study is said to have found, without the
    study: no counts, no figures, and "participants" become who it was of
    (`studyFinding`: "College students reported positive experiences using
    AI.").
  - It takes the first source that backs that point and has a one-sentence
    receipt of at most 45 words, and offers its words quoted, with who said
    them, in the doc's style (`evidenceReplacement`): "According to Lee and
    Park (2023), “…”". In MLA, a body that published its own work is cited
    by title, and the body is still named in the sentence.
  - **Replace in doc** puts the sentence and its reference entry in as one
    group with one Undo (`citePlan` with `swapped`). In a field it is
    Replace in field, or Copy.
  - It spends one of the plan's source searches. On Free the card has one
    line on what Student and Pro add, and See plans (`canRecommend`).

Not seen in a browser: the mock server's search always returns a source it
couldn't open, so it never comes back empty. Tests:
`server/test/ext-unfound-study.test.js`.

## A wrong claim's way out

Since 2.21.77. Owner, 2026-10-25: "when tracely finds sources to refute,
thats all it does. It should say delete claim/evidence or something. And
pro/student plans should have a button that says replace with better claim,
and that should happen. For free plan, have that be a shiny orange/red button
that when they click on it there is animation that said upgrade plan." His
example was sentence 20 of the verdict sheet ("Although artificial
intelligence can improve efficiency in certain educational tasks, these
findings demonstrate that replacing all classroom teachers …"): "Doesn't make
sense", with no fix of its own.

Every card whose claim is wrong (`claimIsWrong`: false, incoherent, refuted),
unless it is the unfound study's card, has a second row (`BETTER_COPY`): in
both panels under the card's own row, and in the Docs hover card's problem
card (`paintBetter`).
- **Delete claim, on every plan.** It is the unfound study's one-replace
  delete (`docDeleteSentence`, key `del:<hash>`, the preview and Undo). It is
  the ink button only when the card has no fix; otherwise Apply fix stays the
  first. A field can't delete a sentence, so a field card has none.
- **Replace with better claim, on Student and Pro** (`canRecommend`). No model
  writes it: it is what a source says on the point, quoted with who said it
  (`evidenceReplacement`, as Replace with evidence). `findBetterClaim`, in
  each mode:
  - **A refuting source the card already has,** read and with a
    one-sentence quote, is used as it is, with no search (`betterPick`). Its
    quote then backs the new sentence, so it carries `supports` there.
  - **Otherwise one search** (`betterClaimQuery`): an incoherent sentence's
    premise (`premiseOf`, from classifyFinding's `INFERENCE`, a concession's
    "Although" taken off), backed; else the check's own fix, backed; else the
    sentence as written, and a source that says otherwise. It spends one of
    the plan's source searches, never a lookup's. When the card's own search
    already asked about the sentence as written, nothing is searched again.
  - It goes in like a study's evidence: Replace in doc (`citePlan` with
    `swapped`, one Undo), Replace in field, or Copy. Nothing found says so and
    points to Delete claim.
- **On Free** the same button is the brand orange running into red, with a
  spark and a shine passing over it (`button.act.shine`, `dmShine`). Pressed,
  "Upgrade your plan" springs in under the row with a light sweeping across
  it, the first time only (`betterUpsell`, `betterUpsellHtml`, `dmUpsell`),
  with Get Pro, Get Student (`openOrderPage`) and Not now. Reduced motion:
  no shine, and the card just appears. The red is the owner's ask; elsewhere
  colour still means a finding.
- **The hover card's sources step:** a refuting source's second button is
  Replace with better claim, which goes back to the problem card, where the
  answer shows. It used to be a Preview that could never open.

Checked in the browser pane on a page that runs the real WIDGET_CSS and the
real card markup, Free and Pro, light and dark: the shine and the card's
spring run. Not checked: the hover card, and real Docs. Tests:
`server/test/ext-better-claim.test.js`.

## A fix that fits the whole text

Since 2.21.118 (`FEATURES.fitFix`, on by the owner's request, unmeasured).
Owner, 2026-12-22: "a lot of the times when Tracely fixes something, it
changes the meaning (like it directly reverses it) … which fixes the sentence
in isolation by itself, but causes it to not make sense within the majority
of the text … So make it work within the whole context of the text, albeit
without making it much more expensive."
- **Linked sentences are one finding** (`tiedRun`, `joinTied`). A sentence
  that concludes from the one before it ("Therefore", "This suggests that",
  `CONCLUDES`) belongs with it, in one paragraph, three at most. Two of them
  wrong are underlined, counted, carded and fixed once ("Fixed together").
- **The fix is written against the text** (`fitFixRun`, `POST /api/fit-fix`,
  server/CLAUDE.md): how it opens, 5,000 characters before, 3,000 after, never
  the reference list. It keeps the writer's point and takes it down only as
  far as the truth needs; a fix that still says the opposite says so on its
  card (`FIT_COPY.opposite`).
- **The check's own fix goes in as it is** when only a number or a name
  changes and nothing hangs on it, or the sentence stands alone on its line
  (`fitNeeded`, `plainSwap`): that costs nothing.
- **"Not found online"**: the server first says what evidence would do the
  sentence's job there, that is searched for (two searches at most), and the
  sentence is rewritten round what was found. With no source it becomes the
  writer's own point, claiming no study and no figure (`FIT_COPY.own`).
- **It goes in as one group** (`docApplyFit`): each changed sentence, the
  citation, its entry; one Undo. Refused when the text around it changed
  since (`FIT_COPY.moved`).
- **Cost:** a fix is about 0.1 cent more than before; a claim nothing online
  says is 1.5 to 3 cents, nearly all of it the searches, which count as the
  writer's own.
- An older server (404), a failure or the switch off: "The smallest fix",
  below. Text boxes do the same.

Not checked in real Docs or with the real model. Tests:
`server/test/ext-fit-fix.test.js`, `server/test/fit-fix.test.js`.

## The smallest fix

Since 2.21.111; since 2.21.118 the way back when the route above has no
answer. Owner, 2026-12-21: "can you try to fix tracely by having it
so when I fix a claim or replace something I try to change as little as I
can compared to the past writing while actually fixing it? I feel like right
now we are switching the full sentence or deleting the whole claim which
makes it a little annoying for users." Asked how, he chose an AI edit of only
the wrong words over keeping the sentence and adding the quote, and "On right
away" (`FEATURES.sourceFix`, unmeasured).

Measured first, free, on the saved production checks
(`eval/models/results/prod-2026-10-30`): the check's own fixes (Apply fix)
were already small, a median of 4 words changed, but Fix claim and Better
claim replaced the whole sentence with the source's quote ("According to Lee
(2023), “…”"), and a fix whose changes sat at both ends of a sentence was
retyped whole.
- **The source is found as before** (`pickReplacement`, `betterPick`): a
  read source with a one-sentence quote on the point, or the refuting source
  the card already has.
- **Then the smallest edit** (`smallFixFor`, the "The smallest fix" block
  after `betterPick`; `docSmallFix` and `fieldSmallFix` in the modes):
  `POST /api/source-fix` with the sentence, its paragraph
  (`paragraphOf`) and that source (server/CLAUDE.md). The model changes only
  what the quote contradicts or doesn't back: a number, a name, "all" made
  "most", a detail it never mentions.
- **Checked here too:** one sentence, and `smallFix`, the server's
  `smallEnough` numbers (`ext-small-fix.test.js` holds the two equal). Then
  it is cited as Cite in doc cites (`citedFix`: the style's marker joined
  with any citation already there, or named aloud in a kind with no list),
  and `breaksText` must pass. Anything doubtful, an older server (404), a
  failure or the switch off leaves the quote, as before.
- **The card** says "Your sentence, fixed" (`SMALL_FIX_COPY.label`) over
  the sentence with its citation, in the panel and the hover card; the quote
  keeps "Replace with". While the edit is asked for, the search's drawing
  stays under "Changing only what the source doesn't back"
  (`SMALL_FIX_COPY.fixing`, `rep.fixing`), about 2 s.
- **Replace in doc types only what changed** (`docReplaceWithEvidence`).
  The hook pastes one span from the first changed word to the last
  (`planDiff`), so a fix near the start plus a citation at the end retyped
  the whole sentence. A small fix goes in as a group: the fixed words (find
  the sentence, replace with `plain`), then the citation on the fixed
  sentence (`citePlan` on `{ ...seg, text: plain }`), then its entry. One
  Undo takes the group back; a failure rolls it back. The Type preview types
  the words, citation included, in place. Two changes inside
  the words themselves (two names swapped) are still one span.
- **Kept as checked:** the fixed sentence is Tracely's own fix
  (`fixedVerdict`, as Apply fix's) and its source is that one, so it is
  neither checked nor searched again.
- **Text boxes:** the same fix, put in whole (Replace in field).

Not checked in real Docs or with the real model. Tests:
`server/test/ext-small-fix.test.js`, `server/test/source-fix.test.js`.

## One line, one button

Since 2.21.116. Owner, 2026-12-21: "people don't want to think that much …
if it underlined something saying 'octopuses have nine feet' … just one
little thing: 'octopuses have eight feet, not seven.' … Instead of four
buttons ('Suggest Fix,' 'Delete Claim,' 'Better Claim'), it could literally
just be 'Fix It' … You choose whether to say 'Delete Claim' or 'Fix Claim.' For
'Delete Claim,' say, for the caption on the overlay, 'Claim is false and
unneeded in text.' Make everything more concise like that." The three helpers
sit before `SPARK_PATH`; both panels and the hover card read them.
- **The line** (`cardWhy`): the check's first sentence, or, when that is long,
  what the fix changed (`fixLine`: "Octopuses have eight arms, not nine.", no
  model). A looked-up "False claim" says the correction too: `askCorrection`
  asks `/api/source-fix` once, by itself, for the smallest fix the refuting
  source backs, kept as `f.correct` and used for this line only. It is one
  small call a refuted claim, on Fix it's own daily count. No correction: the
  source's name and quote.
- **The button** (`claimAction`): **Fix it** when the card has a fix, or can
  look for one; **Delete claim**, with "Claim is false and unneeded in the
  text.", once there is none. A sentence whose own search already asked about
  it as written says Delete claim from the start (`fixState`, read through
  `repOf`), by the rule the press goes by (`askedAsWritten`): Fix it used to
  turn into Delete claim as it was pressed. Delete is offered only when it can go through
  (`canDeleteSentence`). In a Doc, Fix it on the hover card goes straight to
  the preview, with no card in between. "See what sources say" and "Find the
  cited work" are gone from a wrong claim. On Free, where Tracely can't look
  for a fix, the shining Fix it stays beside Delete claim.
- **No evidence asked of a wrong claim** (`noteMoot`): "If it's contradicted,
  it no longer needs evidence". An unnamed, uncited, unlisted or pageless
  source note is neither an "Also here" nor a card of its own on a false,
  incoherent, refuted or not-found sentence.
- **Titles that say it all have no line** ("Not cited in your text", "Listed
  twice"), and the other notes are one short sentence.
- **The card is only as tall as what is in it.** "There are big white gaps in
  the overlay that buttons don't fill" was 2.21.110's held height. Now
  `popKeep` remembers the box the card had when a repaint made it shorter under
  the pointer. A pointer in that box still counts as on the card, until it is
  on the card itself or leaves both.

**The audit of the same day** ("sometimes the overlay jumps, and other times
buttons don't really work … audit everything"): three reads of the code, 24
findings; each fix has a test (`ext-one-button.test.js` and the files it
names).
- **Offers the edit then refused.** The one he saw: a source's quote cut inside
  a bracket ("(31.7%") became the replacement, and Replace in doc won't leave a
  mark open. The quote now goes back to before the bracket (`closedQuote`), and
  no fix, trimmed sentence or source that leaves one open is offered
  (`usableRevision`, `backingSources`, `pickReplacement`). A refusal nothing
  can change says "Change it by hand", not "Try again", until the doc changes
  (`final`). An entry whose title leaves one open is handed over to paste, and
  its citation still goes in. Delete claim works on a bulleted item
  (`deleteEditFor` reads its line without the marker, as `segmentText` does).
  The page box takes "3.1.56" and a poem's lines (`pageFor`). "(Smith 45)" gets
  only its entry, never a second citation. A sentence in the doc twice is
  replaced where its card hangs. Review all plans one change a sentence.
- **Presses that said nothing.** A pasted link was wiped by every redraw
  (`keepTyped`). The hover card now says why Replace, Delete or Remove the
  detail was refused. A second Accept in Review all waits instead of failing
  for good (`fixBatch.applying`). ✓ and ✕ hold still while the words type. A
  text box says "Replaced" only when it was, and its Show me where always shows
  something or says it can't.
- **Jumps.** The sources list keeps its scroll through a repaint. A repaint
  with nothing new keeps the card's side. A card is not closed from under the
  pointer when its underline is redrawn, and a note opened from "Also here"
  hangs from its sentence (`popOwns`). The panel's top holds while the pointer
  is on it (`panelHold`). A tab goes to its card at once: the next render
  stopped the smooth scroll partway.

Tests: `server/test/ext-one-button.test.js`.

## The pill, Settings in the panel, and a look for each card

Since 2.21.117. Three designs the owner approved on 2026-12-22 ("Build all
three"; Figma "Tracely extension UI", Proposals 2026-12-21).

**A look for each card.** Owner: "'Contradicted' looks weird because it's the
same red dot as all the other ones." Each kind has its own mark, in its own
colour, on the hover card, the panel's cards and rows; the word is always
beside it. Contradicted alone has a solid red band across the top, and sets
"You wrote" against what is so ("In fact", or the source by name) when both are short enough
(`contradictedPair`; stacked when they don't fit side by side). A "Needs a
citation" whose source Tracely already found names it and cites it in one
press; it used to say a source backs this and send the writer to find it.
Labels on the cards are in sentence case, never capitals.
Tests: `server/test/ext-finding-looks.test.js`.

**The pill.** Owner: "a minimized concise little strip, like a little pill
that's next to the thing … and it tells you when it's done." A search the
writer asked for (`live.asked`: Fix it, Find a source) that is still running
when its card closes goes on in a pill in the margin beside its line.
- It says what is happening with the sites' own icons, then what came of it
  ("Fix ready", "No fix found", "Try again"). Pressing it opens the card,
  hanging from the pill (`popAnchor.pill`); its × hides it for good.
- A search Tracely started by itself has no pill, and neither has one whose
  card is open. It is long, short or only an icon by the margin's room
  (`pillFit`), whole again under the pointer. Two never overlap.
- It rides the scroll with the text, and is hidden while its line is off
  screen. Its shrinking from the card is its own (`shrinkToPill`); a card
  closed any other way still only fades.
Tests: `server/test/ext-search-pill.test.js`.

**Settings in the panel.** Owner: "when I click the little settings icon, it
opens a new little tab. I don't like that." The gear slides Settings in over
the findings, one size on every page; back, Esc and × leave.
- It is a layer beside the widget's root, in a CLOSED shadow root, updated in
  place: a check redraws the panel under it without touching it.
- It writes the same `prefs`, `docsEnabled` and `enabledSites` as the
  Settings page. Its words are that page's (a test keeps them equal).
- **Never move into it:** the account's email, Sign out, Export and Delete
  account. A page the panel sits on must not be able to reach them (the
  security review). Those, Documents, Memory and the full What's new are on
  the Settings page, one button away.
- The worker's `tracely-shortcut` reads the panel's key, or opens Chrome's
  own shortcuts page; the address is never the message's.
Tests: `server/test/ext-settings-panel.test.js`.

## "Find a source" always does something

Owner, 2026-10-13: "find a source action button doesnt work properly".
Three things made it look dead, and each is fixed:

- **A press never waits.** `sourcesInflight` counts only the writer's own
  searches. An automatic one (`EVIDENCE_FIRST`) waits for the writer's,
  never the other way round. Before, a press during the automatic "Needs
  evidence" search found the one slot taken, and the card flipped back
  without a word. Two presses on two sentences both run; the server allows
  a caller 8 a minute (4 until 2026-12-23).
- **A failed search says why, in the card that asked** (`sourceFailures`,
  `searchFailureNote`). The server's limit messages are shown as they are.
  `no_key`, `server` and 5xx answers read "Tracely's source search isn't
  working on our side right now". Offline reads "Couldn't reach Tracely".
  (Calmer since 2.21.97: "Calm messages", above.)
  An automatic search's failure shows only in its own hover card, when the
  writer opens it.
- **A "Needs evidence" card whose own search found nothing searches again**
  on Find a source. It used to reopen the same empty answer.

Field mode also no longer re-searches a sentence that already has sources.
Tests: `server/test/ext-find-source.test.js`.

## The first run (2.21.127)

A first install opens `onboarding.html`, once (`background.js`
`onInstalled`, reason "install"; an update opens nothing). Owner, 2026-12-25:
"Build it … Follows the Figma screens on first install, with Google sign-in
only". The design is the Figma page "Extension onboarding" (New Tracely
Website file, `85:2`). History: 2.21.98 to 2.21.105 opened the website's
/welcome, and 2.21.106 to 2.21.126 nothing (2026-12-20: "completely get rid
of this welcome onboarding").

- **It shows at `jointracely.com/welcome`** (2.21.129; owner, 2026-12-25: "make
  the link not this sketchy looking thing: chrome-extension://…"). Chrome always
  shows an extension page's own address, so the worker opens /welcome, one
  small page in the website repo that frames `onboarding.html` over the whole
  tab. Nothing moved: the page, its storage and its sign-in are still the
  extension's, and the site can't read into the frame. The manifest's
  `web_accessible_resources` lets only www.jointracely.com frame it. The page
  says `tracely-welcome-here` when it is up. If the worker hasn't heard that in
  4 s (offline, a blocked site), it opens `onboarding.html` in that tab, so the
  site can break without breaking a first run.

- **Eight steps, one paper.** The question is on the left; on the right the
  person's own paper in Google Docs fills in with each answer: sign in, name,
  what you do, citation style, Tracely catching and citing one sentence, how
  you found it, Docs on or off, ready. `onboarding.js` has a FILE MAP.
- **It opens whole** (2.21.128; owner, the same day: "it glitches for a bit for
  some reason and then loads"). It used to ask the worker whether you were
  signed in, which waits for the server (up to 5 s), over a half-empty page, and
  then the paper slid into place. Now it reads that from this Chrome's storage,
  and nothing shows (`body.opening`) until the first screen is drawn. Never
  put a server answer in front of the first screen.
- **What it changes:** `prefs.citeStyle`, and `docsEnabled` only from Turn it
  on for Docs. That screen says what is sent and why, in the words of the card
  in the Doc. The Web Store asks for it before the yes, so keep it.
- **Nobody is stuck.** A closed or refused Google window shows Continue
  without an account (some schools block the sign-in). Every screen works
  with no name, no server and no shortcut set.
- **The name stays in the tab** (`sessionStorage`, so a reload resumes) and
  goes nowhere. "How did you find Tracely?" posts one fixed word to
  `/api/onboard/event` with src "extension" (`server/lib/onboard.js`
  `STEPS`); a server without the route refuses it and nothing shows.
- **The cards, the launcher, the pill and the Docs ask are copies** of
  `content.js`'s. Change them together.
- **Everything is in the package:** two OFL fonts (`fonts/`, licences in
  `OFL.txt`), no remote script, style, font or picture. The orange's
  characters are drawn from a grid in the code. They wave slowly and gather
  under the mouse like the website's (2.21.129; owner: "make this interactive
  on the onboarding just like the website"): about 14 drawings a second, none
  in a hidden tab, and with motion reduced they only answer the mouse.
- **The free month** still comes with signing in here with the email /start
  was given (server `claimByEmail`).

Tests: `server/test/ext-onboarding.test.js`, `ext-welcome-tab.test.js`.

## Sign in first

Since 2.21.82. Owner, 2026-10-30: "please make sign in more prominent, for
example when an overlay button is pressed the please sign in first is
required". Signed out (`needsSignIn`), Tracely still checks, underlines and
explains. The block is `SIGNIN_FIRST` in the widget chrome, behind
`FEATURES.signInFirst`.
- **What asks.** Every button that does something for the writer: fix, cite,
  copy, delete, search, Review all, on a Free plan's Replace with better claim
  too. `signInGate` (the widget's shadow root, both modes) and `popSignInGate`
  (the hover card, which sits outside it) hear the click in the capture phase,
  so the button's own handler never runs. A new `button.act` or `dmBtn` asks
  unless it is named as free.
- **What never asks.** Whatever looks, leaves, takes back or turns Tracely
  on: `SIGNED_OUT_OK`, `popSignInGate`'s `free` list (by the button's words,
  the only thing a hover-card button has), and every button that isn't
  `.act`: Dismiss, Never flag, Close, Settings, the tabs and the folds.
- **The card.** "Please sign in first", over the page with the page dimmed
  (`signInSheetOpen`). It goes in the shadow root beside `.root`, because every
  render rewrites `.root`. Not now, Esc or a click outside closes it. A
  closed Google window is a cancel, not a failure (`signInFromCard`).
- **Afterwards.** The press is made again (`pressOf` finds it after a redraw),
  so the writer gets what they pressed. Pressing Not now while Google's window
  is open keeps the sign-in and presses nothing. The hover card stays while the
  card is up and for `SIGNIN_HOLD_MS` after, so the pointer can reach it
  (`signInOpen`, in `hoverState`). Lookups held for an account start at
  once (`signedInNow`).
- **Before any press.** A strip under the panel's tabs (`signInStripHtml`), and
  a note above the launcher while the panel is closed and something is flagged
  (`signInNoteHtml`). Its ✕ puts it away for the day, on that site
  (`tracely.signinNote`).
- **Cosmetic, like the plan gate.** The server still answers a signed-out
  call, because installed builds rely on it (`EXTENSION_API`).
- **School accounts.** Google blocks under-18 Workspace for Education accounts
  from third-party apps their admin hasn't configured, by default. Any Google
  account works here and the sign-in never touches the Doc, so the card says
  to use a personal one. How many students this stops is not measured.

Checked in the browser pane on a Docs stand-in and a text box running the real
content.js, with a fake worker and `useRelay` forced on: the note, strip, card,
Not now, the replay in the panel, hover card and field, and both themes. Not
checked: a real Google sign-in, and real Docs. Tests:
`server/test/ext-sign-in-first.test.js`.

## Signed out, and out of searches

Since 2.21.82 a signed-out press stops at Sign in first (above), so the search
card below shows only with `FEATURES.signInFirst` off.

Owner, 2026-10-16. On being signed out: "it just says it can't find
sources and doesn't cite anything, without explaining why, so it sounds
like Tracely is glitching. Please add a little pop-up beforehand that says
you need to be logged in." On running out: "show an alert like 'Uh-oh, you
ran out of free searches,' and prompt users to 'Get Pro for more' or 'Get
Student plan for more.'"
- **Signed out** (`needsSignIn`, from the worker's `signedIn` and
  `configured` on `tier`):
  - **What runs:** nothing is searched. A search the writer asks for puts a
    `signin` entry in `sourceFailures`. No automatic or Review all search
    runs.
  - **What the cards show:** the panel cards show "Sign in to find sources"
    with Sign in with Google (`searchGateHtml`). The Docs hover card shows
    the same, with Not now.
  - **Signing in:** the worker's own Google window (`signInFromCard` →
    `tracely-signIn`). Then the searches that were asked for run
    (`signInThenSearch`). Anything but a cancel opens Settings → Account.
  - **Where it never asks:** without accounts (`unenforced`, no project), on
    a test build's Pro grant, before the worker answers, or on a page with no
    worker (tests, `/try`).
  - **It is cosmetic.** The server still answers a signed-out search, on the
    free allowance counted per install id.
- **Out of searches** (the server's 429 `plan_limit`):
  - The card reads "Uh-oh, you ran out of free searches" (or "…of
    searches" on a paid plan), with the server's own words under it, which
    say when the searches come back.
  - The buttons are Get Pro for more and Get Student plan for more on Free,
    and Get Pro for more on Student (`upgradesFor`, `openOrderPage`). Pro, a
    test build and a server that sells nothing get no plans.
  - It is not an error in the panel's header, and the hover card no longer
    offers "Search again" for it.
- **Colour:** neither block is red, because colour means a finding. The
  hover card's title wraps for these (`dmHead`'s `wrap`).

Tests: `server/test/ext-search-gates.test.js`.

## What each plan gets

Owner, 2026-10-13: "it should not say explain in depth for pro, the only
things that pro users should need is extra evidence recommendations, so
extra evidence that tracely thinks will make their essay or writing BETTER.
Normal tracely only helps with their mistakes and bad parts, pro and
student plans allow for tracely to give recommendations."

- **Free (Starter)** gets the flags, their one-sentence fixes and their
  sources, "Needs evidence" searched first included.
- **Student and Pro** also get **evidence recommendations**
  (`evidenceCandidates`, `RECOMMEND_COPY`). These are up to three accurate
  sentences that make a causal or arguing point and carry no source. They
  sit folded at the foot of the panel, under "Evidence recommendations".
  Nothing is searched until Find evidence, which spends one of the plan's
  source searches. The gate is `canRecommend` / `RECOMMEND_PLANS`
  (content.js) and `RECOMMEND_PLANS` (options.js); `mirror-contracts`
  keeps both equal to the paid plans. Like `canDeep`, it is cosmetic.
- **On Free**, the section is one line saying what Student and Pro add,
  with See plans (`openOrderPage`). It has no card, quote or search.
- **"Explain in depth" is off** (`FEATURES.deepDive` false). The hover card
  draws nothing, and the panel's row is hidden by its CSS. The server's
  `deep: true` path stays for installed builds.

Settings shows an Evidence recommendations tile or the locked line. The
Thorough meter is gone from the extension's Settings, because Thorough now
only serves desktop critiques. Tests: `server/test/ext-evidence.test.js`,
`ext-2-20.test.js`, `ext-settings-page.test.js`, `extension-beta.test.js`.

## Edits leave nothing behind

Since 2.21.86. Owner, 2026-12-14, a list from testers:
- "Sometimes after I fix a fact, part of the fixed sentence briefly is
  underlined yellow, before the whole sentence then becomes yellow."
- "When I cite a sentence, part of the newly cited sentence is still
  underlined yellow for a bit, before becoming not yellow."
- "When I fix a sentence with a false fact … in a few seconds the new
  sentence has something wrong with it as well."
- "When I click on a sentence and click 'find a source,' and then 'cite in
  doc,' nothing happens", "the work cited on the bottom has nothing added
  to it", and, citing in APA a sentence that already had a citation, "two
  parentheses back to back".

What was found, on the Docs stand-in with a stand-in for the page hook that
applies the edits (main against this branch):
- **Marks from the text as last read.** Until the next read, the underlines
  were still placed from the old text: the old sentence's verdict while the
  edit landed, then a note quoting part of it (its "Source not cited"). Each
  fell on whichever lines of it the edit left word for word. On main, three
  pieces of underline stayed on the cited sentence after "Citation added".
  Now an edit's old sentences (`quietEdit`, its replace steps' `find`) and
  every mark inside them (`quietMark`, in `requestDocsMarks`) draw nothing
  from the moment it is sent until a read shows the doc changed. A refused
  edit, or Undo, brings them back at once. A sentence in the doc twice is
  left alone. Branch: no underline on it until the new text's own.
  Since 2.21.115 the quiet also ends 30 s after the paste, whatever the
  reads say (`EDIT_QUIET_MS`, the same 30 s `editedHashes` keeps the old
  sentence out of the panel). Owner, 2026-12-21, from a tester who deleted a
  flagged sentence and typed it back: no underline, though the panel listed
  it. Typed back before a read saw it gone (the export runs behind, longer
  while Google answers 429), the doc read as it did when the edit was sent,
  so no read "showed the doc changed" and the sentence, with the one Delete
  took along, stayed unmarked until anything else in the doc changed. On the
  stand-in with its export held back: on main neither sentence was
  underlined a minute later; with the fix the neighbour was underlined
  within 10 s and the retyped one by 54 s, when the panel lists it again.
- **Tracely's own fix is not checked again.** It went back to the check,
  which answered differently. The fix is kept as `accurate` under the hash
  the next read gives it (`fixedVerdict`, from what was sent, spaces
  cleaned), so it is neither drawn nor sent. A sentence the writer then
  changes is checked as usual.
- **The card went back to Cite in doc on a sentence that was gone.** Once
  the read settles the edit (`settleEditStates`), the open card for the old
  sentence fell back to its source list, and pressing Cite in doc again did
  nothing: `docCite` found no sentence and said nothing. On main the card
  turned from "Citation added" back to "1 source found" within a second, and
  the second press sent nothing. Now the card keeps saying what was done
  while its sentence is gone (`citedGone` in `paintSources`; a fixed
  sentence's own card, `gone` in `paintPop`, which painted it empty). And
  a refused Cite in doc says why, in the card that asked and the status line
  ("that sentence changed since it was checked"), never nothing.
- **A second citation joins the first** (`citeIntoSentence`). The same
  work cited in another style is swapped ("(Sidoti)" becomes "(Sidoti,
  2025)"); another work's citation closing the sentence is joined ("(Lee,
  2021; Sidoti, 2025)"); an aside in parentheses is not a citation, and the
  marker goes beside it. A citation meant to replace one the sentence has
  twice is never joined to it (`join` false).
- **Works Cited.** On the stand-in the entry went in every time. In real
  Docs the entry needs Docs' text API and a document end the hook knows; when
  either fails, the marker goes in and the entry is copied, and the card says
  to paste it. Not reproduced in real Docs, so not changed beyond the
  above: a tester's Copy diagnostics (`edit` lines, `endShape`) will say
  which. Since 2.21.88 the entry has two more ways in ("The entry goes in
  with its citation", below).

Not reproduced: "When I click over a sentence, it flashes". On the stand-in,
a click on an underlined sentence, and Docs redrawing that line, left every
bar and the lit wash as they were. Tests: `server/test/ext-docs-edit.test.js`.

## A press always answers

Since 2.21.93. Owner, 2026-12-16: "when we click delete this copy, nothing
happens. Please audit whole app thouroughly and fix all issues such as
this".
- **Delete this copy did go through, behind the panel.** The second copy of
  an entry is near the end, out of view, so the Type preview pinned its
  Accept card beside the box of the last press (`tpNotePress`; since
  2.21.118 it scrolls to the change instead, and there is no such card). That box was
  `.root`, which is only the launcher's 56px; the open panel spills out of
  it. So the card sat under the panel, and only a sliver of Accept showed
  below it, or none in a short window. Every change pressed from the panel
  whose words were off screen did the same: Cite in doc's entry alone, Apply
  fix, Delete claim. Now the box is the panel's (`.panel`, `.root` only with
  it closed), the card goes beside it, level with the button pressed, and it
  stacks above the panel (z-index 2147483647, was 902).
- **A Delete that can't start says why** (`pressRefused`, beside
  `docDeleteTip`), in its card and the status line, as Cite in doc does since
  2.21.86: its passage changed since the last read, or another edit is going
  in. It used to return without a word.

Checked on the Docs stand-in with 30 paragraphs before the list and the
entry listed twice: on main the card opened under the panel; on the branch
it opened beside it, Accept deleted the second copy, and its card and count
went. Not checked in real Docs.

**Already cited** (2.21.112). Owner, 2026-12-21, of a friend's press on the
hover card's Cite in doc: "he tried to click this and it didnt work". His
sentence already ended in "(Creator)", and his Works Cited listed the page.
A citation generator had read Giggle Academy's author tag ("Giggle Academy |
Giggle Creator") as a person named Creator, and Tracely reads it the same
way, so its MLA marker was "(Creator)" too. With the marker in the sentence
and the page's address in the list, `citePlan` plans nothing. `docCite` then
said "already cited" in the panel's status line only, and the hover card
redrew the same Cite in doc. Now that press sets the cite's edit state to
`already` (`ALREADY_COPY`, `alreadyCitedNote`, beside `citeIntoSentence`):
- **The hover card** says "Already cited" over "(Creator) is already in this
  sentence, and your Works Cited lists this source.", with Done and Back.
- **The panel's button** reads "Already cited ✓", greyed, with the same line.
- **When the entry can't go in,** the line says it is copied, to paste, and
  the card shows it with Copy entry.
- It holds while the doc is as it was (`settleEditStates`). Once the doc
  changes, the button is the writer's again.

The author tag itself was not changed: "Name | Site" or "Site | Role" is
still read as one person.

Then the audit the owner asked for, of every button in both modes and the
hover card (an agent's read of the code, each finding checked before it was
fixed):
- **A press the page redraws over.** The hover card's "Find a source" starts
  its search on pointerdown, and the search repaints the card (`paintPop`
  empties it) before the click: signed out, the sign-in card never opened.
  The hover card and Review all's margin cards now wait for a press on them
  too (`pagePress`, a `pressGuard` on the page with an `only` filter). A
  guard also hears the press on the window, ahead of the Type preview's own
  listener, whose Reject renders in that task. Each paint asked for runs once
  on release (a Set), so the panel's and the card's both run.
- **Every edit that can't start says why** (`pressRefused`, `BUSY_NOTE`):
  Apply fix, Replace with evidence, Add Works Cited, Add page, Rewrite in
  doc, complete an entry, Replace citation, a transition, Undo, the link
  box's Cite, Review all, and `runDocEdit` itself when a card's own awaits
  (citePlan's dry runs) let another edit start first. A Type preview that
  could not be shown says so instead of reading as a Reject. A second press
  on a button whose own change is going in leaves it saying Applying.
- **The hover card shows a failed note fix** (`popEditNote`): Delete, Add
  page, Rewrite and Add its entry, as the panel does. The panel keeps a
  Delete's note after its button is gone.
- **The hover card opens beside the open panel** (`openPanelRect` in
  `placeDocsPopover`), which stacks above it.
- **Copy rewrite** looked only in the writing tips, which are off, so the
  Two citation styles card's did nothing. It finds any note now
  (`anyTipById`, the field's `tipById`).
- **No Show me where on a card with nothing to show** ("No Works Cited"
  quotes nothing, so it could only say "Couldn't find it on the page").
- **Smaller:** the page box takes "p. 45", "pp. 45–46" or "page 45"
  (`pageOf`) and says what it wants when it is empty; an empty link box's
  Cite says to paste a link; Find a source, Find the cited work, Add its
  entry and Remove the detail say when their sentence changed; the Added
  note's Show me says when it can't find the line; a greyed Undo says on
  hover that only the latest change can be undone there; a field's Show me
  where washes its sentence with motion off too.

Not covered: the desktop app was not audited. Not checked in real Docs.
Tests: `server/test/ext-type-preview.test.js`,
`server/test/ext-card-fixes.test.js`, `server/test/ext-press-guard.test.js`,
`server/test/ext-hover-card.test.js`.

## Underlines hold while the text holds

Owner, 2026-10-08: "use tracely at night … wake up and different things are
underlined". Fact verdicts are kept per sentence with the doc (`VCACHE_KEY`)
and never asked again while the sentence stands. Since 2.21.32 the review
(the writing-feedback notes) is kept with the doc too (`RCACHE_KEY`,
`reviewSnapshot` / `restoreReview`): a reload reads back the same notes and
makes no call. After an edit, a note about one sentence stays while its
paragraph is word for word what the last review read (`carryReviewNotes`);
a changed paragraph, and whole-essay or relational notes (thesis, structure,
relevance, contradiction, the DBQ's), get the new review's answer. Fields keep
nothing across loads. Never re-ask the model about text it has already
answered for: a second answer is a different answer. Tests:
`server/test/ext-stable-marks.test.js`.

## Colours and marks

The verdict vocabulary is the desktop's (`docs/design-file.md`, "UI
decisions"): red `#d93636` wrong or incoherent, orange `#ff5900`
questionable, amber `#ffb800` missing citation, a faint grey still checking —
and never colour alone. (Since 2.21.91 a missing citation is blue, with
needs evidence: "Each document's own citations switch", above.) Since 2.21.34 every line is one solid line (owner,
2026-10-09: "make them all solid and straight line"). The kind is named in
words on the underline's card, and shown as an icon in the panel's header
tabs, which are its legend since 2.21.54. Colour only ever means a finding.

From 2.21.34 to 2.21.85 the kind was also an icon in the page's left margin
beside the line where each mark starts (`MARK_ICON`, `drawMarginIcons`: one a
line, the most serious; drawn in Docs' SVG so it scrolls and zooms with the
text). It is off since 2.21.86 (owner, 2026-12-14: "I don't like the little
exclamation points on the left side"): `FEATURES.marginIcons`, kept as a
switch. Tests: `server/test/ext-mark-patterns.test.js`.

## The hover card, and fix-all's suggestions in the doc

Since 2.21.34 (owner, 2026-10-09: the card "compacts when it is under the
screen … jumps around"): the card's FULL height decides where it goes
(`popNaturalHeight` — it used to be measured after its own cap, so near the
bottom it was squeezed and then judged by the squeezed size); below when it
fits, else above when it fits, else the roomier side; it keeps its side while
it fits and always while the pointer is on it (`popHeld`). It moves as ONE
PIECE: side and size are decided when it opens or its content changes
(`popPlanned`, reset by `paintPop`), never by a scroll, which only carries it
with its line — half out of view included; it is lost only once the card has
left the view. Its button rows wrap rather than clip (`dmActions`).

Since 2.21.71 (owner, 2026-10-23: "Tracely overlay sometimes cuts out on the
bottom when I click suggest fix"): a click is made with the pointer on the
card, so it keeps its side while its content grows. It used to be capped to
the room left, and its `overflow: hidden` cut off what did not fit, buttons
included, because only a list of sources had a scroll region of its own. Now
(`placeDocsPopover`):
- **A capped card scrolls itself** (`overflowY: auto`), and its row of
  buttons (`dmActions`, `data-dm-actions`) is sticky at its bottom over the
  card's colour. The buttons sit where they always do: checked in Chrome,
  16px above the inner edge, scrolled or not.
- **A held card still moves once** when its side cannot show even a short
  card (`MIN_CARD`) and the other side has more room (`cramped`), because its
  buttons would otherwise be past the edge of the screen.

Not checked in real Docs.

Since 2.21.35 the hover is Grammarly's (owner, 2026-10-09: "the cursor
detection hover system is bad. make it as snappy and just like grammarly …
when I stop hovering over underline, sometimes it stays"). 2.21.34 held the
card while the pointer got closer to it and needed the pointer to stop on
another underline; a decision only ran on a mouse move, so a pointer that
stopped while held left the card up for good (reproduced on the stand-in:
still open 5 s later). Now every state but "on the card or its own
underline" ends in a timer (`hoverIntent`; a timer whose decision no longer
holds decides again, move or no move): it opens in ~0.1 s
(`HOVER_OPEN_MS` 70), another underline takes over in `HOVER_SWAP_MS` (90),
empty page closes it in `HOVER_HIDE_MS` (140), and only inside the safe
triangle does it wait for the pointer to rest (`HOVER_REST_MS` 220). The card
hangs from the POINTER's spot on the line (`popAnchorDx`, `POP_CARET`), not
the line's middle, so straight down is the card. Leaving the window, typing
in the doc (`typingClosesCard`, not into the card) and Esc close it; the
panel and the suggestions cover the underlines beneath them
(`overTracelyUi`). Tests: `server/test/ext-hover-card.test.js`,
`server/test/ext-hover-intent.test.js`.

Since 2.21.36 (owner, 2026-10-09: "how come hovering off it doesnt make the
overlay go away? … the sweet spot where when I go off of it it goes away but
not so fast that I cant go back if I suddenly change my mind. Also add
animations for the overlay popups"): on the stand-in the card stayed only
while the pointer was on it or on its own underline — and since it hangs
under the pointer, moving DOWN off a line lands on it. Off both, it now waits
`HOVER_HIDE_MS` (350; 2.21.35 closed in 140, before a change of mind could
reach it), fading toward 35% and drifting 4px while it waits (`popLeaving`:
opacity and `translate` only); the pointer back brings it straight back,
else it leaves from where the fade got to. The moves are heard in the
CAPTURE phase, mouse and pointer both, so a page that stops them on their
way up (Docs may, over its own chrome — not checked in real Docs) cannot
leave a card waiting; leaving the card feeds the hover itself
(`pointerleave`), and a throw in the hover can never leave a card up
(`hoverDecide` in a try). Motion: the card pops out of its underline with a
little give (`POP_SPRING`, 260ms), its rows step in (`stepIn`, again when its
step changes — never on a repaint of the same), the suggestions in the
margin slide in once each (`fixCardsShown`), and the notes above the launcher
rise in once (`.ready-ping.enter`). Reduced motion: no movement, only the
dimming that says it is leaving.

Since 2.21.37 (owner, 2026-10-09: "overlay when hovering over underlines
still keep jumping around"): measured on the stand-in with motion off, a card
held its place on its underline — what moved was around it. It opened
wherever the pointer entered its line (main: x=354, 494 or 641 for one line),
a pass across a paragraph opened a card (70 ms), another underline took over
in 110 ms, and 2.21.36's spring, slide, scale and drift moved every one. Now
the card hangs from the START of its line (`POP_LINE_IN`: the same place
every time — 368 for all three), opens after `HOVER_OPEN_MS` 160 (a pass
opens nothing), switches after `HOVER_SWAP_MS` 220, ignores a 1px change in
its line's box, and opens, switches and leaves with fades (a 4px rise on
open; nothing scales or bounces).

Since 2.21.85 (owner, 2026-12-14: "when I hover over a underline, and drag my
cursor onto the overlay, it clips away from my cursor. … also make the
highlight when I hover over unerline not flicker"). Measured on the Docs
stand-in before the fix:
- **The card opened away from the pointer.** With the pointer at x=901 on its
  line, the card hung from the line's start at x=385-705. Now it hangs from the
  line's start only while the pointer is within the card's reach from there;
  past that, it opens just far enough right to be under the pointer
  (`popHangX`; 620-940 for the same hover).
- **A pause on the way closed it.** A rest in the safe triangle over empty page
  closed the card after `HOVER_REST_MS` (300 ms), so a 0.45 s pause lost it. Now
  that rest waits `HOVER_TRI_MS` (1.2 s). It is still a timer, so a pointer
  that stops never leaves a card up for good. A rest on another underline
  still swaps after `HOVER_REST_MS`.
- **The highlight flickered.** Underlines are re-matched every 900 ms, and each
  re-match rebuilt the hovered sentence's wash at 0 and faded it back in: three
  drops to 0 in 3 s. A wash for the hovered or open sentence is now rebuilt lit,
  so `paintDocsActive` has nothing to fade.

After: no drop in 90 samples, and every path to the card (quick, slow, curved,
with a 0.45 s or 0.9 s pause) reached it. Not checked in real Docs. Tests:
`server/test/ext-hover-intent.test.js`.

Since 2.21.110 (owner, 2026-12-21: "bro why is the overlay jumping again when I
drag my mouse to click something on the overlay?"): the card hangs from its
whole LINE, never from the piece of underline under the pointer (`lineSpanOf`,
beside `popHangX`; `markLine` in Docs mode). Docs draws a line as several runs
(a citation, a link, a change of style), so one sentence's line is several
bars. The card hung from the piece the pointer entered, and the underlines are
rebuilt about once a second; the follow loop (`popFollowFrame`) then found its
anchor again as the line's FIRST piece, and the card moved sideways by the
distance between the two, out from under a pointer on its way to it. The
stand-in of 2.21.85 drew each line as one rect, so it never showed. Now the
hover's hit, the follow loop and `requestPlace` all read the line: the same
sentence's bars level with the anchor that touch it.
- **Measured** on the Docs stand-in drawing lines in runs of three words, with
  its frames run on a timer (the hidden pane runs none), five paths from an
  underline onto the card: on main the card moved sideways after opening in 4
  of 5 (by 115 to 474 px, the first frame after opening) and closed before the
  pointer arrived in 2; on the branch it moved in none and every path reached
  it. Lines drawn as one rect open where they did.
- **Also:** a card now opens from the start of the line whichever piece the
  pointer entered by ("the same place every time", 2.21.37), where it used to
  start at that piece.
- **Until 2.21.115, a repaint under the pointer never made the card shorter**
  (since 2.21.116 the card fits what is in it: "One line, one button")
  (`paintPop`,
  `popUnderPointer`; a peer session's report the same day). "Find the cited
  work" turned a 250px card into "Looking up the work you cited", 156px: its
  bottom rose 94px, the pointer on the button was below it, and it closed
  0.65 s later. While the pointer is on the card (`popHeld`, or the last move
  inside its box) it keeps at least the height it had, for as long as it is
  open, as the panel keeps its list's across tabs (`moListMin`). It still
  grows. On the stand-in with real pointer events: 250px while looking up,
  then 473px with the answer, open throughout. The price: a step shorter than
  the last leaves room at the card's foot.

Not checked in real Docs.

Since 2.21.86 (owner, 2026-12-14: "make the overlay as large as it needs to
be, sometimes on different devices I have to scroll on the overlay to see all
the sources", and "when I scroll down and click 'find a source,' it just
sends me back to the top"): a card is capped only when it is taller than the
window (`placeDocsPopover`). One taller than the room on its side moves over
its own line by just what it lacks (`popShift`, decided with the side, so a
scroll still carries it as one piece), and its tail is hidden. The move only
ever grows the card's span, so a pointer on it stays on it. On the stand-in
at 1280×560, the sources card was capped at 255px with a scrolling list on
main, and each repaint put that scroll back at its top; on this branch it
is whole, 417px, from the window's top. Tests:
`server/test/ext-hover-card.test.js`.

Since 2.21.95 (owner, 2026-12-17: the hover cards are "a little too clogged
… the arrangement of the 4 buttons on the card are not clean … the
'Contradicted -- check this fact' could just be 'contradicted'"):
- **One grid of equal buttons** on the problem card (`dmGrid`): two to a row,
  the card's action first, Dismiss last; an odd count gives the first the
  whole top row. A wrong claim's Delete claim and better claim join that grid
  (`paintBetter(hash, put, row)`, which returns the upsell to go under it)
  instead of a second, ragged row. The better-claim button says **Better
  claim** everywhere (`BETTER_COPY.replace`; it was "Replace with better
  claim").
- **"Contradicted"**, not "Contradicted — check this fact", in all three
  copies (`VERDICT_LABEL`, `server/shared/marks.js`, the desktop's
  `problemCopy.ts`).
- The mock's explanations (`factcheck.js` `MOCK_RULES`) are one short
  sentence each.

Since 2.21.96 (owner, 2026-12-17: "make sure nothing glitches"):
- **"Sentence fixed" holds until the pointer leaves.** The doc read after a
  fix settles the edit's state (`settleEditStates`) and forgets the old
  sentence (`editedHashes`), and `paintPop` then had nothing to paint: an
  empty white box under the pointer. The card's step keeps `fixed: <edit
  key>` while the edit is applied, and drops it when Undo starts.
- **A card with nothing to say closes** (`paintPop`'s `!f || !seg` exit), a
  microtask after the paint and only when no edit is in flight. It forgets
  the step first, so the next hover opens the first card (owner, 2026-10-25).
- `dmBtn` has a fixed 16 px line: "Applied ✓" took the tick from a fallback
  font and the row grew a pixel.
- A source's Cite in doc / Copy cite (`.src-actions`) are equal halves, as
  the panel's `.row` grid makes its own.
- **Every other card the same way** (owner, the same day: "the same for all
  other overlays"). `dmActions` hands a row of only buttons to `dmGrid`, so
  every step's buttons are the same even grid (a row with a hint or link in
  it stays a wrapping row). The fix card is its title, the revision and its
  buttons: the rule line and "What the check found" (the card before it)
  are gone, and a false claim's fix card says "Suggested fix" (the desktop's
  `fixFlowCopy.ts` still says "What to check"). The sources step drops
  "Ranked by how directly …". Shorter: "Sentence fixed" ("Undo, or ⌘Z, puts
  it back."), a backed claim that cites nothing (`LOOKUP_COPY.backedUncited`)
  and the sign-in sheet (`SIGNIN_FIRST.body`).
- **The panel the same way** (owner, the same day: "the rest of the UI, for
  example 'Panel, All tab'"). A `.row` of two or more `button.act` and
  nothing else (no icon button, no hint) is a two-column grid of equal
  buttons, an odd first button spanning the row (`WIDGET_CSS`, beside
  `.row > button.act`); a row with an icon button lets its text buttons
  grow instead. "Show me where" joins a row with fewer than two text
  buttons, else starts its own (`showWhereButtons`). A folded card hides
  everything but its title and quote with `!important`, so the grid's
  `display` never unfolds it. Shorter: the uncited, vague, unlisted,
  unfindable and note-to-self messages, the citations-off line, the empty
  state and the consent text (`DOCS_CONSENT_TEXT`).
- **The Docs ask is one question** (2.21.126; owner, 2026-12-25: "get rid of
  all this clunk and just make it say Check this document with tracely?"). The
  card is the question, Turn on for Google Docs and Not now. One line stays in
  the footer beside Privacy (`DOCS_CONSENT_TEXT`), and it must: the Web
  Store wants what is sent and why said in the extension itself, before the
  yes, and neither the listing nor PRIVACY.md counts. The rest (every few
  seconds, turn it off) is in Settings, beside the switch. No line inside the
  panel's outline (`.panel.ask`): no box round the question, no rule over the
  footer (owner, the same day). The paused, off and "Off for this document"
  cards (`pausedHtml`) are the same sheet.

Checked on a Docs stand-in (SVG `rect[aria-label]` lines, the hook's ping
answered editable), editable and not. Not checked in real Docs. Design file:
"Tracely extension UI (2.21.93)" (`bEKXw1NXpX9bqAk9fq4YIC`): the hover card
frames, "Just added, with the fixed card" and "Sign in first" match.

"Let Tracely fix these" ("go do all of them and then disappear and just leave
the accept reject"): the press closes the panel; as each change is ready the
cursor goes to its underline (only when on screen — never a scroll) and leaves
a suggestion in the page's right margin, Docs-suggestion style (`fixCardEl`,
`placeFixCards`: before → after, the source, ✓ Accept / ✕ Reject, stacked and
following the scroll). The cursor leaves with the last one; a note above the
launcher has Accept all / Reject all (`fixPingHtml`). The notes above the
launcher are wired with the chrome, not the panel — they only show while it is
closed. Tests: `server/test/ext-fix-all.test.js`.

Since 2.21.37 (owner, 2026-10-09: "when you click accept all there is no
cursor but I want tracely cursor to go around and change each one and leave
the accept or reject choice next to each change that it makes") each change
is made IN ITS PLACE: the cursor goes to it, strikes the words it takes out
on their exact runs (`fixInlineGeo` → `svgRangeRects`, the Type preview's own
locating) and types the new words into a chip right under the change with
✓ Accept and ✕ Reject (`fixMarkMake`, `fixMarkReveal`, `fillFixChip`,
`placeFixMarks`: chips keep clear of each other and of struck words).
Nothing reaches the Doc until Accept; Accept all sends the cursor
round again to click each ✓ (`fixClickAccept`). A change the page can't show
in place — the Works Cited list, a sentence Docs isn't drawing whole — keeps
its card in the margin. A test page opts in with `harness.canEdit` (its edits
go nowhere: "Docs' editor isn't ready").

## While the page scrolls

Since 2.21.55 (owner, 2026-10-15: "when you scroll up and down when tracely
is typing suggestions, it is really laggy and the cursor and stuff clips out
of frame"). The struck words, the chips, the margin cards, the Type preview
and the cursor are all overlays over the text, and each of them used to
follow it every frame. Each frame they read the page's geometry, then wrote
their own, then read again, so Chrome laid the document out several times a
frame while Docs was scrolling it. Their layers also covered the whole
window, so a half-scrolled strike or chip painted over Docs' toolbar. Now
(the "while the page scrolls" block in content.js):

- **While the page moves, they step aside.** A scroll (`noteDocScroll`, heard
  in the capture phase) fades every layer out in 90 ms and makes it inert.
  Nothing is measured until `SCROLL_SETTLE_MS` (140 ms) after the last
  scroll; then `docSettle` places each once, where its words now are, and
  fades it back. Grammarly's cards do the same.
- **Every layer is the document's box.** `clipLayer` / `docClip` give the
  editor's scroll area with `overflow: hidden`. Inside it a position is the
  client's less the box's corner, so nothing of Tracely's paints outside the
  document. The Type preview's card is its own fixed box: in the text it is
  clamped inside the document's box, and off screen it sits beside the
  panel's card. Once the cursor is in the text, it is hidden while its words
  are outside the box (`tcPin` / `tcFollow`).
- **No frame loop once the animation is over.** Placing reads every rect and
  every chip's size first, then writes only what changed (`setStyle`). The
  chips and cards are placed when something changes (`scheduleFixPlace`)
  and whenever the underlines are re-located (`followDocLayout`, from
  `requestDocsMarks`). The Type preview runs a frame at a time only while it
  glides, strikes and types; after that it runs every `FIX_PLACE_TICK_MS`.
  Its canvas is redrawn only when its words moved or one more letter went
  in. The tour's glide re-reads its target every frame (`fixGlide`), so a
  scroll mid-glide lands on the words, not where they were.

Measured on a Docs stand-in (an SVG annotation layer like Docs', a scrolling
editor box under a toolbar, 12,000 laid-out nodes). Each of 150 scroll steps
was timed, with that step's frame callbacks and the layout it left behind:
- **Review all, three chips on the page:** 23.8 / 31.7 / 45.8 ms (p50 /
  p95 / max) before, 4.4 / 6.2 / 10.6 ms after. Rect reads per step went
  from 32.6 to 0.
- **A Type preview open:** 12.5 / 19 / 29.4 ms before, 5.0 / 5.9 / 7.6 ms
  after. Rect reads went from 33 to 0.
- **The toolbar:** with a struck line half under it, a strike painted over
  it before and nothing does after.

Not measured in real Docs. Tests: `server/test/ext-fix-all.test.js`,
`server/test/ext-type-preview.test.js`.

## The preview covers no text, and the card starts over

Since 2.21.78. Owner, 2026-10-25, with a screenshot of the IEA sentence's
fix: "when I apply a revision it creates a white box that covers up text".
That box was on purpose: a fix that made its paragraph a line longer was
re-flowed onto a white sheet, with a shadow, laid over the lines below. Now
the Type preview draws nothing outside the paragraph's own lines
(`tpParagraph`):
- **A justified paragraph** (2.21.97; owner, 2026-12-17: "the justified
  alignment issue that streches spaces to align both mragins"). Docs
  stretches each line's spaces but the last, so the run the re-flow
  continued in measured a font up to 5% too big, and its lines were drawn
  ragged. When every line but the last ends at one edge and the runs' widths
  disagree (`justify`), the size is the narrowest run's, and each re-flowed
  line but the paragraph's last is stretched to the edge (`lineStretch`, at
  most three spaces' worth a space). Anywhere else the run's own measure
  stands. Tracely never sets alignment: it pastes plain text, which takes the
  paragraph's own; Format → Align → Left (Ctrl+Shift+L) undoes a justified one.
- **A little longer: its spaces close up** (2.21.92). The re-flow is laid
  out with each space after the change down to half a space (`tight`,
  `TP_SPACE_MIN`, in steps of 5%) until, with every word in, it ends on the
  paragraph's last line. The canvas closes them the same way (its
  `wordSpacing`), in the run's own font; the letters keep their width. Since
  2.21.118 only when that saves a line; otherwise the page opens (below).
  From 2.21.78 to 2.21.91 whole runs were drawn up to 15% narrower
  (`fillText`'s `maxWidth`), and the owner saw it (2026-12-16: "the text
  looks squished"). Only the spaces after the change can close up.
- **Longer than that: the page opens for it** (2.21.118). Owner, 2026-12-22:
  "I want it to always rewrite directly on the doc, never this overlay thing.
  Even if it's really long". From 2.21.78 to 2.21.117 a longer fix was typed
  into the Accept card beside the text; that card (mode `aside`) is gone, and
  what is left of it is a bar with Accept, Reject and what else changes. The
  lines below the paragraph are drawn from copies of Docs' own canvases
  (`tpShots`, `tpCopy`) and move down in one eased move as the typing starts
  (`TP_PUSH_MS`), underlines with them, so nothing is ever covered.
- **A change out of sight is scrolled to first** (`tpReveal`), then typed.
- **After Accept the picture is held** (`tpHold`, `TP_HOLD_MS`) until Docs has
  drawn the change, so the old words never flash back; dropped at once when
  the edit fails. The hover card then hangs from the lines the sentence takes
  now (`popEnd`).
- **What can't be drawn in place** (right-to-left text, a table's cells, a page
  with no text layer) is made at once, as with previews off
  (`showTypePreview` answers "direct"), and Undo is on its card.

And the hover card forgets its step (owner, the same day: "when I hover over
a flag and click the action button such as suggest fix, and I stop hovering
over it, and then I hover over it again, it stays at the next page … I want
it to forget and go back to the original"). `forgetPopStep` runs when the
pointer leaves (`runHoverDecision`'s hide), when another underline takes
over, and on typing or Esc (`typingClosesCard`). A note opened from the
sentence's card ("Also here") forgets that card too. `hideDocsPopover` itself
keeps the step, because Sources ready's Show opens a card at a step on
purpose. Edits and searches carry on: only the card shown is reset.

Not checked in real Docs. Tests: `server/test/ext-type-preview.test.js`,
`server/test/ext-card-forgets-step.test.js`.

## A dismissed card takes its notes

Since 2.21.79. Owner, 2026-10-25: the verdict sheet's sentence 13 ("A 2024
report from the World Health Organization concluded that antibiotics are
effective treatments for viral infections …") was underlined amber. Its saved
verdict was "false" with three refuting sources, and the Doc's dismissed list
held its hash and nothing else: its red card had been dismissed. The "Source
not cited" note on the same sentence rides on the red card while it shows
(`tipCoversSentence`, "Also here"); with the card gone, it drew its own amber
line. Red was never outranked: the red card was dismissed.
- **A note on a whole sentence goes when that sentence's card is
  dismissed** (`citationTips`: a note whose quote hashes to a dismissed
  sentence). That covers both panels, the counts and the underlines. A page
  note sits on the citation beside the sentence and keeps its own Dismiss.
  Memory's "Bring back" brings both back.
- **Suggest fix from a note's search.** In the note's card, a search whose
  sources refute the sentence offers Suggest fix (the sentence's fix). It set
  the sentence's step, which no card on screen showed, so it did nothing
  (owner: "the button suggest fix doesnt do anything"). Now the card becomes
  the sentence's, at its fix (`paintSources`, `stepKey !== hash`), and Back
  goes to the sentence's problem card.

No model call or search changes. Tests:
`server/test/ext-dismissed-notes.test.js`,
`server/test/ext-card-forgets-step.test.js`.

## Review all: never cut, easy to stop

Owner, 2026-10-16: "it clips randomly, please make it easier to stop the
auto run and for the accept vs reject tabs next to the fixes, they clip
randomly and off of the response … make it overall better and more
managable and less confusing". What was found, on a Docs stand-in with a
side panel open:
- **Margin cards were cut in two.** A card was kept on screen against the
  window's edge, while its layer clips to the document's box, which a side
  panel (comments, Gemini) narrows. The card for "Add the list" ran 103px
  past the box, and its ✕ Reject with it. Cards now stay inside the box
  (`placeFixCards`), short of the editor's own scrollbar (`docClip` uses
  `clientWidth`). Narrow margins put a card over the page's right edge
  instead.
- **Nothing is shown half.** A chip goes under its change; where that runs
  out of the box, over it; where neither fits, it waits out of view
  (`placeFixMarks`). A card that can't fit whole waits too. Both are
  counted, and the bar says "N out of view".
- **A run Docs reuses never places a mark.** Docs reuses its text runs when
  it redraws a line, so a run that was still there could be showing other
  words. Each strike's run now remembers its words (`raw`, `fixGeoStale`):
  a changed run means the change is found again, and its strikes re-fit
  when the line re-wraps (`fitStrikes`). If it can't be found, nothing of
  it is drawn.
- **The bar above the launcher is the run's one control** (`fixPingHtml`).
  While preparing, it reads "Preparing fixes · 2 of 7 ready" with Stop;
  Esc stops it too (`fixStopKey`). After, it reads "N fixes to review in
  your doc", plus "· N out of view", with See all (the panel's list, where
  every fix has Accept and Skip) and Reject all.
- **Stop stops the cursor at once** (`fixTour.instant`). Nothing more is
  prepared, and what is ready appears in its place without the glide and
  the typing.

Tests: `server/test/ext-fix-all.test.js`.

## A wrong source, and a named source not cited

Owner, 2026-10-15, with an answer key for a twenty-sentence test sheet
(`server/test/fixtures/citation-key.js`). Tracely got 11 of the 20 right:
every false sentence and three of the four overstated ones, and none of
the eight citation problems. The owner chose:
- **"Correct fact, wrong citation" is an amber "Wrong source cited" card.**
  Examples: Venus cited to the OECD, PISA cited to NASA. The fact check
  judges only the claim, and any citation counts as one. So the server
  asks a separate question after it: could the cited source be where this
  claim comes from? (`server/lib/citeFit.js`, its own pinned prompt.) It
  answers `wrong_source` only to a build that sends `citeFit: true`.
  Since 2026-12-23 a claim the check doubted only for who is cited ("The
  figure is broadly accurate, but the specific Orwell attribution cannot be
  verified") counts as true here too, so it can be "Wrong source cited".
  - **`FEATURES.citeFit` is on since 2.21.119,** and passed its bar the same
    day (36 of 46 wrong sources caught, 0 of 88 others marked). Owner,
    2026-12-23, of a true sentence on who watched Apollo 11, cited "(Wolfe)"
    over a Works Cited listing Tom Wolfe's "The Right Stuff": "Isnt this
    supposed to have yellow? Please fix it". The bar to keep it on is at the
    top of `eval/citefit/run.mjs`; below it, turn it off.
  - **MLA's name alone counts** when the paper's list has its entry, and the
    model reads that entry, so a work is judged by what it covers.
  - **`fit` on a verdict** is the entry it was asked with (`fitKey`). A cited
    sentence the check called fine is asked once more when that changes
    (`sourceUnasked`): a Doc read before 2.21.119, a Works Cited typed after
    the sentence, or an entry put right. The entry has to look the same on
    two reads first, so one being typed costs nothing.
  - **The card:** amber, under Citations, with Find a source. A source cited
    from it replaces the wrong citation (`replacedCitationOf`), and "Find the
    cited work" is not offered, because it is the wrong work. That goes for
    a bare "(Wolfe)" too (`bareCitationOf`): the new source used to land
    beside it.
- **"Correct fact, missing citation": named sources only.** A sentence that
  credits a named organisation with a finding, a recommendation or a
  publication, with no citation, gets "Source not cited". Examples: "The
  Centers for Disease Control and Prevention recommends …", "In 2023,
  UNESCO published …" (`orgCredited`).
  - An organisation is an acronym or a name with a body's word in it, never
    a person.
  - It applies only in writing that cites its sources, and not when the
    reference list names the body: that is MLA's signal phrase.
  - Across the 387 essays and papers in the test corpora it adds two notes,
    both right.
  - Basic facts and general claims (the key's 5 and 11) are still not asked
    for a source. That is the owner's choice, against underlining every
    sentence.
- **An acronym is a name.** UNESCO, NASA or COVID in a sentence means it is
  not a general statement, whose "Needs evidence" `flagShown` hides. "AI"
  and "US" are still words.

Tests: `server/test/ext-wrong-source.test.js`, `server/test/cite-fit.test.js`.

## When Docs is slow to select

Owner, 2026-10-15: "Couldn't apply (Tracely couldn't select that sentence
safely, so nothing was changed)", "says this sometimes". It was not
reproduced in real Docs, so the three likely causes were fixed in
docs-hook.js and content.js:
- **Docs settles a selection late.** Selecting a sentence Docs hasn't laid
  out yet (far off screen, from the panel), or copying it, can lag. A
  refusal now runs the read → select → check block again every 25 ms, for
  up to 600 ms (`settled`, `SELECT_SETTLE_MS`). Each block is still
  synchronous, and only one whose checks all pass pastes. Text that changed
  in the meantime is read again.
- **Without the text API, a click lands a character off.** The clicks come
  from the underline's measured edges, and the full stop at the end is
  about 2px wide. Docs' copy of the selection now guides the keys: the
  start moves with the caret, the end with Shift+Arrow, up to 6 characters
  (`mendSelection`). The selection must be the sentence with no space at
  either end, so a paste no longer swallows the space beside it.
- **The hint was measured before the Type preview.** The preview waits for
  Accept, and the page can scroll in the meantime. A step's `freshHint`
  measures the underline again when the step is sent.

A refusal names the check that failed (`check`: selection, text, copy or
plan) in the console line `[tracely] edit …`. Tests:
`server/test/ext-docs-edit.test.js`.

**Copy across a line break** (2.21.72). Owner, 2026-10-23: "Remove from list"
on a reference cited nowhere failed every time. His Copy diagnostics showed
`check: copy` four times out of four, with the selection, text and plan
checks passing. It is the one edit whose selection crosses a line break:
`deleteEditFor` keeps the line above and replaces it plus the entry with that
line alone. Docs' copy can write that break otherwise than `getText()`'s one
`\n`.
- **The copy check now compares with each run of line breaks as one**
  (`lineFold` in `docs-hook.js`). The words, in order, must still match
  exactly.
- **A copy that still differs reports its `shape`** (`copyShape`): lengths,
  break counts, and the kind of character each side has where they part. It
  holds no text, and it goes into Copy diagnostics (`noteDiag`), so the next
  report says exactly how.

How real Docs writes the break was not observed: the fix covers `\r\n` and
a blank line.

## Kinds of writing, and how each is cited

Since 2.21.35 (owner, 2026-10-09: "make it extremely good at type of
literature detection … if it is world history DBQ, no need for citations and
worked cited. If it is a poem, cite this way. If it is a research paper, cite
that way … resumes or emails") `detectGenre` tells 18 kinds apart from the
text alone (free, no model): dbq, research, lab, literary, poem, story,
script, speech, news, personal, email, coverletter, letter, resume, notes,
annotated, homework, prose. The most distinctive shapes are looked for first
(a salutation and a sign-off, numbered tasks, a script's speakers, a
resume's headings, a DBQ's document numbers …). What each kind means:
`GENRE_QUIET` (homework, poem, story, script) sends nothing to be checked;
`GENRE_OWN` (resume, letters, email, personal essay, notes, annotated
bibliography) shows a wrong public fact but never asks for a source; a DBQ
cites its documents, needs no source for outside evidence and has no Works
Cited (no page / "names no work" / unnamed-source notes either); a speech or
a news story names its source in the sentence ("According to … in 2021, …",
`attributeAloud`) and has no list; `genreWantsList` (prose, research,
literary, lab) keeps a Works Cited. A literary essay quotes a poem by line,
a play by act.scene.line, a novel by page (`literaryForm`). Tracely cites in
the style the doc already uses (`docCitationStyle`) unless Settings names
one (`prefs.citeStyle`, `citeStyleFor`, since 2.21.63); MLA when it says
nothing. The panel says what it
is reading and what that means (`genreLineHtml`). Measured on invented
documents (`server/test/fixtures/`): the 67 it was tuned on, all right (main:
20); 50 written blind by another author, 40 right before any tuning (main:
11), 49 after general fixes; and 40 more written blind after those, scored
once and left untuned: 38 right (main: 8) — keep that set untuned, it is the
honest number. Both blind sets must stay at 90% or better. Tests:
`server/test/ext-writing-types.test.js`. Since 2.21.57 these 18 are the
genres under 56 kinds (below).

## 56 kinds, named only when sure

Since 2.21.57 (owner, 2026-10-15: "Fix it for a plethora of writing, so it
is very unlikely that tracely will detect something wrong. Before
incorporating, list all things that could be labeled."). The owner approved
56 kinds in five groups by what they change. `WRITING_KINDS` (content.js)
holds each kind's header title, its genre (which decides the checks, so a
new kind is checked like its group's old kind), its "Reading this as …"
label, and the broader kind a near miss falls back to.
- **Checked, with a Works Cited:** argumentative, informative, compare and
  contrast, cause and effect, problem and solution, rhetorical analysis,
  summary or response, literary analysis, book report, research paper,
  literature review, proposal, lab report, case study, and "Essay" when it
  is none of them.
- **Checked, sources named in the sentence:** speech, debate case,
  presentation script, news article, op-ed or editorial, feature or
  interview, press release, blog post, discussion post.
- **Cites its own documents:** DBQ, synthesis essay ("(Source A)").
- **The writer's own account:** personal essay, college or scholarship
  essay, reflection, journal entry, review, bio, social media post, email,
  letter, cover letter, recommendation letter, memo, resume, notes, outline,
  study guide, meeting notes, peer review, instructions or recipe, lesson
  plan, annotated bibliography, and a reference list on its own.
- **Quiet:** homework, math work, survey, code, poem, song lyrics, story,
  script.

Three kinds moved group on the owner's yes. A blog post and an op-ed (a
letter to the editor included) name their sources in the sentence, with no
Works Cited. A reference list on its own (`workscited`, genre `annotated`)
is never asked where each entry is cited.

**How it decides** (`readKind` → `kindScores`). Every kind is scored and
the highest wins, so one stray cue no longer decides. Before, a "Source B"
made an AP Lang synthesis essay a DBQ.
- **9.5 and up:** a shape that is nothing else (code, "[Chorus]", "FOR
  IMMEDIATE RELEASE", "Resolved:"), or the document naming itself in its
  title block ("Rhetorical Analysis", "Peer Review for Kenji's Essay"). A
  title naming a kind of document (outline, peer review, reflection,
  proposal, study guide, lesson plan, summary) outranks one naming an essay
  kind, so "Argument essay outline" is an outline.
- **8 to 9:** strong forms: a letter's two ends or its signature block, a
  memo's head, minutes, a lesson plan, slide cues, a survey's choices, a
  reference list, an interview's questions.
- **6 to 8:** the old order's shapes as strengths, earlier ones stronger
  (homework, script, resume, DBQ, annotated bibliography, speech, lab, poem,
  notes).
- **4 to 6:** the essays' and the voices' cues (research, literary,
  rhetorical, summary, news, feature, story, personal, college essay,
  reflection).
- **1:** only an essay's own words (`essayKindOf`). A sub-kind is named only
  when its words clearly lead; two close together, or none leading, is
  "essay".

In a field the site counts too (`placeKind`). A mail client's box is an
email (a cover letter or a reference sent by mail stays one), a class
discussion board a discussion post, a social site a post, a review site a
review, an opinion page an op-ed, LinkedIn's About a bio. Docs passes no
place.

**The header names a kind only when very sure** (`KIND_SURE`, a score of 7
or more; `docShown`). The checks follow the kind's genre either way
(`docKind`), and a quiet kind still says why it is quiet. Owner, 2026-10-15,
chose this over a chip on every document. Measured on the first 625
documents, before the fresh set was written: from 7 up a kind was wrong 2%
of the time, from 4 to 7 one time in six, and read off an essay's words
alone (score 1) 43% of the time, often not an essay at all. So a plain
essay usually shows no chip.

**Measured** on invented documents, five or more of every kind in each set,
by 24 writers who never saw the detector (`server/test/fixtures/`):
- **Tuned on (313):** 86.9% the exact kind, 3.2% in a group that changes
  the checks; the header names 63% and is wrong on 0.3%.
- **Scored blind once, then learned from (312):** 75.0% exact and 13.1% in
  the wrong group blind (main: 37.2%); 80.1% and 8.7% after; the header
  names 63% and is wrong on 1.6%.
- **Fresh, scored once and untuned (312), the honest number:** 72.1% exact,
  13.5% in the wrong group (5 checked documents read as quiet). The header
  was wrong on 13.8% naming every document; naming only what it is sure of,
  it names 57% and is wrong on 3.2%. Main on the same: 37.5% in the wrong
  group, 12 read as quiet. Keep it untuned.
- **The 157 older documents:** as main, but for the moves above, and two of
  main's misses now right.
- **Cost:** about 1 ms a read, 18 ms for 8,500 words; an unchanged text is
  not read again (`kindRead`).

What it still misses on new writing is a long tail: a first-person story
read as a personal essay, an op-ed with no byline or masthead read as an
argument, a prose poem, a document in a shape no rule knows yet (a recall
notice, an R script with long comments).

**A paper that cites its works is never news** (2.21.90; owner, 2026-12-14,
from a tester). An argument paper ("This paper argues … should …") with APA
citations and a six-entry References list read as a news article, so it got
red notes and no amber ones: news is not checked for citations. Its sources
came in as "X explains …" and "X reports …". `journalism` counted those as a
reporter's quotes, so news (4.6) beat the paper's own kind (argumentative, 1).
The research rule reads only an informative or plain essay, so it never
fired. Now a list (`worksCitedBlock`) of 3 or more entries, with 3 or more
works cited (`WORK_CITE`) before it, means no press voice and no interview
shape (`citesList` in `kindScores`). Such a paper is never news or a feature,
and its own kind wins. The research rule is unchanged: opened to every essay
kind, it would rename every argument essay with a list a research paper.
- **Measured** on the repo's 1,278 invented documents: the kind and genre
  corpora, the other fixtures with a text, and eval's documents. 487 are in a
  genre that keeps a list, and 176 have a citation note. No kind, header or
  note changed. The corpora score as before: fresh 72.1% exact and 13.5% in
  the wrong group; the genre sets 67/67, 49/50 and 38/40. The fresh set was
  scored, not tuned on. Only 19 documents have such a list and citations, and
  none read as news or a feature.
- **On main**, the invented paper (`fixtures/cited-argument-paper.js`) was
  news. With "says" it was a feature, and with questions to the reader as
  headings the header named it "Feature or interview". Two citations still
  leave it news.

Tests: `server/test/ext-writing-kinds.test.js`.

**The model's kind** (owner, 2026-10-15: "model next"; `askKind`,
`kindWithModel`, server `/api/kind`). `FEATURES.modelKind` is on since
2.21.104, after the model was measured on the same corpora:
- **When it asks:** once per document, and again only when the opening or
  the size changes a lot (`kindPrint`), at most every 30 s. Never for under
  40 words, and never where the site already says (`placeKind`).
- **What it sends:** the first 3,600 and last 400 characters.
- **What it uses:** a kind the model names decides the checks and the
  header. "Unsure", a failure, a limit or an older server (404, never asked
  again) leaves the rules' answer.
- **Kept with the Doc** (2.21.101; owner, 2026-12-20: "can AI decide the
  first time it sees a google doc and remembers that that doc is that
  document type? Then if the document ever changes by more than 70% … it
  checks again"). The answer is saved under `tracely.widget.kind.<DOC_ID>`
  (`keepKind`) as its `kindPrint`, the opening and the kind, never the text,
  and read back when the Doc opens (`seedKind`, `kindSaved`), so a reopened
  Doc asks only once it changed a lot: a new opening, or a size about 40%
  off. "Unsure" is kept too. A Doc whose kind the writer chose in Settings →
  Documents is never asked. Clear saved checks removes it.
- **Measured** (2026-12-20, `eval/kinds/runs/2026-12-20-fresh.json`, the
  fresh set of 311 documents, paid, about $0.31): the model 97.4% the exact
  kind and 1.3% in a group that changes the checks (one checked document
  read as quiet), the header right on 97.4%. The rules alone on the same:
  72.0% and 13.5% (five read as quiet), the header naming 54% and wrong on
  3.2%. PRIVACY.md says what is sent ("What kind of writing it is") and that
  the answer and the Doc's first 200 characters are kept in its page storage.
  Re-measure: `TRACELY_BETA_TOKEN=… node eval/kinds/run.mjs --out eval/kinds/runs/<date>-fresh.json`,
  then `node eval/kinds/score.mjs eval/kinds/runs/<date>-fresh.json`.

**A lab report's numbers are the writer's own data** (2.21.101; owner,
2026-12-20, on a physics lab whose worked momentum and energy lines each read
"Statistic not found online": "Tracely shouldnt flag anything here").
`ownDataFlag` in `flagShown`: in a document read as a lab report (genre
`lab`), a "Needs evidence" or "Missing citation" sentence that states a
quantity (`WORTHY_QUANTITY`, after `WORTHY_NOT_A_QUANTITY`) is not drawn and
not looked up, and what an earlier lookup made of it ("Not found online",
"False claim") is not drawn either. The kind decides, not the sentence's
shape. What still shows: a sentence the check calls false or incoherent, and
a claim with no number. The trade-off, accepted: a statistic in a lab's
background ("40,000 people die in crashes each year") is not asked a source
either. Worksheets and math work were already quiet. Tests:
`server/test/ext-writing-types.test.js` ("what each kind is checked for").

Not checked in a browser: the harness page stands down while the browser
pane is hidden. Tests: `server/test/ext-writing-kinds.test.js`,
`server/test/ext-writing-kind.test.js`.

## A citation by name, one missing from the list, two styles

Since 2.21.87. Owner, 2026-12-14, from a tester: "he added a work cited at
the bottom … when he ended up adding a citation, nothing appeared on the
work cited part", "the yellow underline still appeared even after they cited
with MLA … The citation … was (CDC)", and "If there are two different types
of citations in one, that's not allowed. It'll know and then say, 'You're
using two types,' and then it'll recommend one type based on the type of
writing it detected."
- **A citation by name alone counts** (`namedCitations`, beside the
  reference list's helpers; `hasCitationMark` reads it). MLA cites an
  organisation or an author with no page as "(CDC)", "(Centers for Disease
  Control and Prevention)", "(Walker)", "(Lee and Park)", "(Smith et al.)".
  `CITATION_MARK` wants a year, a page or a quoted title, so the sentence
  the tester cited as (CDC) still counted as uncited, and its "Source not
  cited" stayed. Only where a citation goes: before a sentence's or a
  clause's punctuation, or at the end. Not one: an acronym the words before
  it spell out ("the World Health Organization (WHO)", "land surface
  temperature (LST)", `definesAcronym`), a name the acronym before it
  stands for ("the SAT (Scholastic Aptitude Test)"), or a label, a language,
  a day or a month (`NAMED_CITE_NOT`). `CITATION_MARK` itself is
  unchanged, so the website's copy is still current.
- **"Not in your Works Cited"** (`unlisted`, amber, `unlistedCitationTips`).
  Where the writing has a list (even an empty one) and cites by name, a
  citation that matches no entry (author and year, initials, title;
  `citeListed`, `acronymNames`) is underlined on its sentence: "(CDC) isn't
  in your Works Cited, so a reader can't find the work it cites. Add its
  entry to the list." One note a sentence, never over another note on it,
  eight at most, none in a DBQ.
  - **Its fix:** when Tracely put that citation in (the sentence's
    `citedUrl`, its marker in the sentence), **Add its entry** in the panel
    and the hover card (`unlistedCite`). It is Cite in doc again, which adds
    only the entry because the sentence already has its marker. Otherwise
    Find the cited work, whose match adds only the entry (`same`). Never on
    a citation in a shared parenthesis.
  - **Why the entry was missing** was not found: in real Docs the entry
    needs Docs' text API and a document end the hook knows, else it is
    copied for pasting. Those dry runs are not edits, so Copy diagnostics
    never heard of them. Now each refusal is an `edit: "cite-entry"` line
    with the hook's reason, `check` and `endShape` (`noteEntryRefused` in
    `citePlan`), never the entry. The cause, and its fix: the next section.
- **Two citation styles** (`mixedstyle`, amber, `mixedStyleTips`). Each
  parenthetical citation is read as the style its shape belongs to
  (`citeParts`): (Lee, 2021) APA, (Lee 2021, 4) Chicago author-date, (Lee
  45) and (Lee) or (CDC) MLA, a footnote mark Chicago notes. A quoted title
  decides nothing: every style has one. Two or more styles give one note, on
  the first sentence not in the recommended style: "You're using two
  citation styles: MLA, as in (CDC), and APA, as in (Lee, 2021). Use one
  style throughout. An argumentative essay is usually cited in MLA."
  - **The recommendation:** the style the writer chose (this Doc's, else
    Settings'; "Your Settings say APA"), else the kind's (`KIND_STYLE`: APA
    for a lab report, literature review, case study and proposal; MLA for
    the rest). Both modes pass `styleOpts()` (`docKind` and
    `chosenCiteStyle`), and Tracely's own citations follow it
    (`citeStyleFor`'s third argument).
  - **Its fix** is the sentence with its citation in that style, through
    Rewrite in doc, only when every part is known: a year from the citation
    or its entry (`citeInStyle`), never guessed.

Measured, free, against main on the repo's 1,174 documents (454 in a genre
that keeps citations): the two-styles note fires on one, the citations
eval's draft labelled "Styles mixed within one document", and on none of its
clean APA, MLA, institutional MLA, IEEE or Chicago essays. "Not in your
Works Cited" fires on none (no document there cites a work its list lacks).
One "Source not cited" was added and one "Needs evidence" dropped, both in
an eval report, not an essay. 56 sentences now count as cited, nearly all
MLA name-only citations ("(USDA)", "(Goffman)", "(Monterey Bay
Aquarium)"); the rest are cast lists and meeting notes in kinds that are
never asked for a source.

Checked on the Docs stand-in, with a page hook that refuses the entry when
asked to: Cite in doc put the citation in and handed the entry over, the
sentence then showed "Not in your Works Cited" with Add its entry, and with
the hook accepting, that press added only the entry and the note went. On an
essay citing (CDC) and (Dunster et al., 2018), the two-styles card recommended
MLA for an argumentative essay, and Rewrite in doc made it (Dunster et al.).
Not checked in real Docs. Tests: `server/test/ext-named-citations.test.js`.

## The entry goes in with its citation

Since 2.21.88. Owner, 2026-12-14: "when I click add its entry, it doesnt
work. Also, when tracely adds citation, the citation should automatically go
to entry if thats what tracely thinks should happen. It shouldnt be like the
first underline is add citation, second is add entry", and "after citing a
sentence, it only gives me the works cited section and just tells me to copy
paste it in, i want it to put it IN my works cited".

Cite in doc sends the citation and its entry as one group with one Undo
(`citePlan`). The hook had two ways to place the entry, and each depends on
how Docs' text looks: above the entry it sorts before (`insertLineBefore`,
which needs that entry to be a paragraph of its own) and at the end of the
document (`appendLine`, which needs the document's last characters to be
"\n\u0003\n", else "doc-end-unknown", measured on a real Doc 2026-10-03).
When both dry runs were refused, or the Doc shared no text API, the entry was
copied for pasting, and Add its entry re-ran the same plan, refused the same
way. Now (`citePlan`, "the entry's ways in"):
- **A third way: after a line of the list** (`entryAfterPlan`, beside
  `refInsertBefore`; the hook's `insertAfter` with `"\n" + entry`). It finds
  the line by its words like any sentence, so it needs neither the document's
  end nor a paragraph of its own. The line is the entry the new one sorts
  after, else the heading (it sorts first), else the list's last line. With
  no list, the heading and the entry go after the text's last sentence. A
  line the text has twice is taken as its last copy. It is tried when the end
  is refused, and is the in-order insert's fallback (`retry`) then.
- **No text API: by its place on the page** (way `mouse`). The list's line
  is brought into view (`revealLine`, like Show me where: the estimate, then
  either side, until `showWhereRects` finds it) and its rects go with the step
  (`freshHint`, now awaited). The hook selects the line, checks it by copy
  read-back, lets it go at its end and pastes only the new line
  (`mouseReplace`), so the line above keeps its formatting; the read-back
  folds line breaks (`lineFold`). The view stays there with the new entry.
- **A soft step.** That step is `soft`: if it fails, the citation stays and
  the entry is handed over (`softFailed`, `handOver`, `softMsg`), never
  rolled back with it. Nothing landed (Add its entry alone) is a failure, as
  before.
- **Handed over now means no way at all.** Copy diagnostics' `cite-entry`
  lines carry `way: "after"` for the third way's refusal, and "no-api" only
  when no way is left.
- **The preview** draws the entry as a line the list gains (`previewPlan`,
  the step's `lines`), never as an edit of the line it goes after.

Checked on the Docs stand-in, with its page hook refusing the end and the
in-order insert as the tester's Doc did: Replace citation on "(CDC)" put the
new citation in and its entry after the list's last line, with one press;
main said "paste its reference into Works Cited" and added nothing. With
the third way refused too, the branch hands the entry over as main did. Not
checked in real Docs: the stand-in fakes the hook, so the hook's part is
covered by its tests on the fake Docs (`ext-docs-edit.test.js`). Tests:
`server/test/ext-entry-in.test.js`, `server/test/ext-docs-edit.test.js`.

## Every way to head the list

Since 2.21.93: first in 2.21.90, taken out with it by #85 (owner, 2026-12-15:
"delete .90 and go all the way back to .89"), and put back when a tester's
"Work Cited" list got no entry again (owner, 2026-12-16: "how come tracely
still doesnt add to work cited when there is clearly a word cited section").
Owner, 2026-12-15, from a tester whose essay ended
"Work Cited:": Tracely read only three headings (Works Cited, References,
Bibliography), so it saw no list there, and Cite in doc would have started a
second "Works Cited" under the writer's own. Then: "theres definitely a lot
of ways to write works cited, add all of them".
- **One list of headings** (`REF_HEAD_WORDS`, `REF_HEAD_LINE`, beside the
  reference list's helpers). A line that is only one of them, in any case,
  with a colon, full stop or dash after it, or its style beside it ("Works
  Cited (MLA)", "APA References"). It reads:
  - MLA's: Works Cited, Work Cited, Work's Cited, WorksCited, Works Cite,
    Works Sited, Works Citied, each perhaps with Page, List or Section after
    it; Cited Works; Works Consulted; Works Referenced.
  - APA's: References and Reference, with Cited, List, Page, Section or
    Used; List of References.
  - Chicago's: Bibliography, Bibliographies, Selected Bibliography.
  - Any style's: Annotated Bibliography, Literature Cited, Sources and
    Source (with Cited, Used, Consulted, List or Page), List of Sources,
    Citations and Citation (with Used, List or Page), Sources and
    Citations, Resources.
  - Never: Notes, Endnotes, Footnotes, Further Reading, or a line over 60
    characters.
- **Who reads it:** `worksCitedBlock` (the last such line is the list, as
  before), the kinds of writing (`REF_LIST_HEAD` is the same regex), and
  the research-paper rule in `detectGenre` (a found list, not its three
  words).
- **The style a heading names** (`refHeadStyle`, the list's `style`):
  MLA's, APA's or Chicago's words, or the style written beside them; none
  for the any-style headings. `docCitationStyle` adds its 3 points from
  it, so "Work Cited" counts toward MLA as "Works Cited" did.
- **The list's name in a note** is the writer's own (`refListTitle`): "(CDC)
  isn't in your Work Cited". All-lowercase is capitalised word by word, "of"
  and "and" kept small. Tracely's own new heading is still `refHeadingFor`.

Measured in 2.21.90, free, against 2.21.89 on the repo's 1,174 documents: 12 more lists
found (Annotated Bibliography 5, Reference 2, Literature Cited 2, Sources,
Citation), each a real list; no kind of writing and no citation note changed.
Three documents' style changed: two headed "Reference" now read APA, and an
annotated bibliography whose only APA citations were in its own list now
names none. Before `refHeadStyle` left "Annotated Bibliography" out, it made
an APA document read as Chicago.

Checked on the Docs stand-in with its list headed "Work Cited:". Main said
"No Works Cited: You cite (Dunster et al., 2018), but there is no Works
Cited", though Dunster is listed, and its Add Works Cited would start a
second list. The branch found the list, and its (CDC) card read "Not in your
Work Cited". Not checked in real Docs. The tests cover the plan Cite in doc
sends: the entry goes under "Work Cited:", with no second heading.
Tests: `server/test/ext-ref-headings.test.js`.

**Is it the page?** The owner asked whether the list missed because it was
on the same page as the essay, and if so to flag that it belongs on a new
page. It is not the page: a page break before or after the heading was read
in 2.21.89 too. "Work Cited", "Work Cited:", "Sources:" and "Citations" were
not, and Cite in doc then put "Works Cited" and the entry after the essay's
last line, a second list. No new-page note was added.

## One work, one entry, in the list's style

Since 2.21.94. A practice run, 2026-12-16 (owner: "fix this without making
tracely more expensive or making it worse in other metrics"): on an essay
with planted errors, Tracely added "Woods, Barbara. “King, Coretta Scott.”
2013." for "(Woods and Scott, 2016)", the list had Carskadon twice, and APA
and MLA entries were mixed.
- **The wrong work was the server's** (`server/lib/evidence.js`
  `authorDateCitation`, deployed apart from any build): "Scott" in that
  title counted as the second author. Every installed build gets the fix
  from the deploy. The desktop's port is `src/shared/citedWork.ts`
  (`citedSurnames`, mirror-tested).
- **One work written two ways is listed once** (`sameWork`, beside the
  reference list's helpers). Two entries are one work when they lead with the
  same name, their years agree (when both give one), and each one's title is
  in the other (80% of its words; the title before a colon will do, for a
  subtitle one leaves out). `refTitle` reads the quoted title, else what
  follows APA's "(Year)." or Chicago's "Year.", else MLA's after "Author.".
  With no title of two words, never the same.
  - `referenceListIssues` calls the later copy `refdup` ("Listed twice",
    Delete this copy), as for a word-for-word copy.
  - Cite in doc (`citePlan`) treats the work as listed, so it adds only the
    citation. Not when it rewrites the writer's own entry (`oldEntry`).
- **Tracely's entry goes in the list's style** (`refEntryStyle`, counted in
  `docCitationStyle`, one point an entry). APA's "Author. (Year).", Chicago's
  "58, no. 3 (2011): 637" or "Author. 2011.", and MLA's ", vol. 58",
  ", pp. 637", "Accessed 3 Mar." or "Surname, Given. “Title.”". IEEE
  ("[1] H. Lindqvist, …") counts as none. Three APA citations under "Works
  Cited" used to tie with the heading's three points, read as no style, and
  so took MLA. Two styles in the text still follow the kind's style
  (`mixedStyleTips`, the owner's 2.21.87 rule).

**When the lookup finds nothing, the sentence is searched, automatically.**
Owner, 2026-12-16: "Keep it automatic". The server fix means "Find the
cited work" now finds nothing where it used to show the wrong work, mostly
for invented citations. The card then searches for a source for the
sentence (`findCitedWork` → `startClaimSources`), as it already did for any
citation it couldn't find. That search is paid and spends one of the
writer's searches: 22 more of 144 lookups on the fabrication set
(`eval/fabrication/FINDINGS.md`). He was asked whether to make it a button
instead, and chose to keep it automatic.

Measured, free, against main on the repo's 1,179 documents (65 with a
list): no list note changed, and the style changed on 8. Each of the 8 went
from none (so MLA) to the style its list is written in: six APA lists, an
MLA one, and a biology "Literature Cited" read as Chicago author-date. No
style that was already decided changed. Not checked in real Docs. Tests:
`server/test/ext-same-work.test.js`.

Not fixed here, from the same run: a blue light claim, a timing claim and an
unverified quote were never flagged, the National Sleep Foundation sentence
kept its survey claim after its figure went (Tracely's own fix is not checked
again), and 1987 became 1992 for the first smartphone (IBM Simon: shown in
1992, sold in 1994). Each is a model verdict or a model fix, so its fix is
the check prompt's and needs a paid re-measure. The Doc's saved verdicts say
which (memory, "read saved verdicts").

## Works Cited when the writing needs one

Since 2.21.35 (owner, 2026-10-09: "when it needs to its still not
automatically inserting works cited"): an essay or paper that cites works and
has no list gets a "No Works Cited" note (`noListTip`) with **Add Works
Cited** (`docAddWorksCited`): every cited work is looked up
(`lookupCitedWork`, `/api/compare-source`, no model, 10 a minute) and listed
only when a record is plainly that work (`citedMatchFor`: the cited author
and year, or most of a cited title; an author-only citation only when exactly
one of their works is about the claim); the heading and the entries go in at
the end as one group with one Undo, and the rest are named for their own
cards. It is one of "Let Tracely fix these" suggestions (act `list`, its card
at the foot of the margin). Replace citation now starts the list too where
the kind of writing keeps one. Tests: `server/test/ext-docs-edit.test.js`,
`server/test/ext-fix-all.test.js`, `server/test/ext-writing-types.test.js`.

## Settings (options.html)

Since 2.21.38 (owner, 2026-10-11: "fix this page on the extension to look
more like the rest of the app in terms of UI and UX, and also make this easy
to navigate to from the overlay widget extension") the options page is laid
out like the desktop's Settings, from the desktop's own rules (`.settings-*`,
`.btn*`; its tokens, light and dark): a sidebar of sections — Account,
Checking, Google Docs, Sites, Privacy — one panel at a time, the section in
the address (`#sites`, so a reload or bookmark comes back to it). Account is
a "Signed in as …" row (Sign in with Google / Sign out) and a plan card: the
plan's name in every state (`acctPlan`; a tester signed out reads Pro with a
Beta badge, `acctBeta`), what the plan includes from the SERVER's own limits
(`renderIncludes` — never a copy of the price page; nothing for a server that
meters nothing), the usage lines, and one link (See plans signed out, else the
account's own: Upgrade or the subscription). Google Docs is the desktop's
switch row; deleting the account is a danger row under Privacy, signed in
only. The sidebar's brand is the Tracely mark (`icons/mark.png`: the
desktop's `figma-logo.png` cut to 96px, the logo the launcher draws), not
the paper plane (owner, 2026-10-13). So are the toolbar icons
(`icon16/48/128.png`, owner, 2026-10-14): orange on transparent, 128 with
Chrome's 16px of padding (`server/test/ext-icons.test.js` reads their
pixels). The widget's gear opens Settings in the panel since 2.21.117 ("The
pill, Settings in the panel, and a look for each card"); its rows that need
this page come here through `openSettings` → background.js
`tracely-openSettings`: the worker opens Settings with `openOptionsPage`, which brings an open Settings tab forward, and a section,
when one is named, travels through storage (`settingsOpenAt`, honoured for a
minute, taken once). `SECTIONS` (options.js) and `SETTINGS_SECTIONS`
(background.js) must name the same sections as the page. The widget's own
switches (citation suggestions, auto-sources) are kept per site in the page's
localStorage, so the page cannot show them. Since 2.21.39 (owner, the same
day: "it looks like a big card and a lot of empty space, fix this to
actually fit in the entire frame") it fills the tab: no card, the sidebar
the window's height and sticky, the section a centred 680px column. Tests:
`server/test/ext-settings-page.test.js`.

Since 2.21.62 (owner, 2026-10-16: "revamp settings to include more that
typical settings has", then "yes to all, go ahead with phase 1") the
sections are **General, Checking, Account and billing, Privacy and data,
Help**, with General first. A bookmark to `#docs` or `#sites` opens
General (`SECTION_MOVED`).
- **General.**
  - **On, paused or off:** Pause for an hour, Pause for today (until
    midnight), Resume, and the on switch.
  - **Where Tracely checks:** the Google Docs switch and the auto-check
    sites.
  - **The Tracely button:** its corner (right or left), "Open the panel on
    a new Doc", and the keyboard shortcut. The shortcut is manifest
    `commands` `toggle-panel`, Alt+Shift+K by default. Chrome owns the key,
    so Change opens `chrome://extensions/shortcuts`. background.js relays
    the command to the active tab as `tracely-toggle-panel`.
- **Account and billing.** The plan card, what's been used as bars (the
  server's own source-search counts against the plan's limits,
  `renderUsage`, hidden when the server meters nothing), and a line on
  where receipts and cancelling live (`billingNote`).
- **Privacy and data.** What leaves the browser, in plain lines.
  - **Export my data:** a JSON file of the extension's storage, without the
    sign-in tokens (`EXPORT_LEAVE_OUT`).
  - **Clear saved checks** (below).
  - **Delete the account.**
- **Help.** What's new (`WHATS_NEW`, newest first: add a line with each
  bump that changes what a writer sees), the keys, Copy diagnostics and
  Email us. Diagnostics hold the version, browser, server, plan, settings,
  and what the last 20 in-doc edits answered (`noteDiag`: step, path, ok,
  the failed check). They never hold a word of the document. Since 2.21.74
  they also hold the last Docs page's cost counters (`diagCounts`), counts
  only:
  - sentences sent to be checked, and how many another Doc on this computer
    had already checked (`checkedElsewhere`, from this origin's saved
    checks: `elsewhereTag`);
  - how many were gone again within 10 s, a minute or five (`noteChurn`);
  - lookups started, and how many lost their sentence within a minute.

  Since 2.21.83 they also hold `marks` (`noteDiagMarks`; owner, 2026-12-11:
  on some computers the panel lists findings but nothing is underlined and
  some buttons do nothing). The panel reads the Doc by itself; underlines and
  in-doc edits both need `docs-hook.js` in the page before Docs starts. Read
  `marks` like this:
  - `hook: false`: the page hook never answered the ping, so it is not in
    that page. No underline can be placed and every in-doc edit fails. Until
    2.21.119 that was every new Doc before its first refresh.
  - `hook: true`, `layer: false`, `via: "canvas"`: Docs did not draw its
    annotation layer. `ledger: true` with `drawnMost: 0` means the canvas
    fallback found no place either.
  - `layer: true`, `wanted` above 0 and `drawnMost: 0`: the layer is there
    and Tracely's matching or drawing is the bug.
  - `drawn` follows the scroll (only lines on screen are placed);
    `drawnMost` is the most that page ever showed.

  Checked 2026-12-11 in Google's live `kix_core`: the layer's gate is still
  "the requester string is not empty" (`i0f`/`j0f` in that build), read once
  when the editor starts, with no list of approved extensions. Tests:
  `server/test/ext-cost-counters.test.js`.

**The widget reads one storage key, `prefs`**, as `{ pausedUntil,
launcherSide, panelOpen, clearedAt }` ("Settings → the widget" in
content.js). `PREF_DEFAULTS` there and in options.js must match, and a test
checks it. `pausedUntil` is 0 for running, a time for paused until then, or
-1 for off.
- **Paused or off,** neither mode reads, sends or draws anything. Docs
  makes no export read; a field sends no check. The underlines and the open
  card go at once.
- **The launcher's pill** says "Paused" or "Tracely is off". Opened, it is
  one card with Resume now (or Turn on) and Settings.
- **A pause ends by itself,** on a timer set to its end. Per-site off and
  the Docs switch work as before, underneath this.

**Clear saved checks** writes `clearedAt`. Each page compares it with its
own `tracely.clearedAt` and removes its `tracely.*` localStorage: the
verdict and review caches, saved sources, dismissals. It keeps the widget's
settings and its panel position (`clearTracelyStore`). A page that is open
clears at once, in either mode; any other clears when it next loads. Tests:
`server/test/ext-settings-page.test.js`,
`server/test/ext-settings-prefs.test.js`.

Since 2.21.63 (phase 1, PR 2) **Checking** has its own controls, and
**Citations** is a new section after it. Their settings live in the same
`prefs` key, and every default is the widget as it was before them.
- **What Tracely flags:** `showEvidence` and `showCitations`. A kind that is
  off loses its underlines, cards and counts (`kindShown` in `flagShown`,
  `tipKindShown` in `tipsOf`). An unnamed-source note goes with evidence,
  the citation notes with citations. A factual error is never switched off.
- **How strict:** `strictness`.
  - `clear` shows only a confidence of "high". The server says "medium"
    when the model gives none. The page says this can hide a real mistake.
  - `balanced` is as before.
  - `thorough` also asks for a source on a general statement, and on a
    figure a later citation in its paragraph might carry.
  - How much `clear` hides is not measured.
- **My writing is usually…:** `usualKind`, read only where the rules
  aren't sure and the site doesn't say (`kindWithUsual`). Its list is
  options.html's, 14 checked kinds, named as `WRITING_KINDS` names them; a
  test keeps the two the same.
- **Sources and fixes:**
  - `autoEvidence` gates `autoFindSources` in both modes.
  - `previewEdits` off makes Apply fix in Docs go in at once, with Undo
    (the gate in `runDocEdit`).
  - `reviewTyping` off starts Review all `instant`, the way Stop leaves it.
- **Citation style:** `citeStyle` ("match", or mla, apa, chicago) decides the
  style in both modes (`citeStyleFor`).
  - The widget's style picker writes it (`setPrefs`), so the page and the
    widget never disagree.
  - A pick saved with a site before 2.21.63 (`styleChosen`) moves in once
    (`adoptStylePick`).
- **Heading:** `listHeading`, for every list Tracely names or adds
  (`refHeadingFor`; never `REF_HEADINGS[style]` directly).
- **Links and access dates:** `citeLinks` and `citeAccessed`
  (`citeEntryEnd`). An access date goes only on a web page: MLA "Accessed
  …" at the end, APA "Retrieved …, from" with the link only, Chicago
  "Accessed …." before the link. It is off by default. Owner history: 2.19.4
  removed the old formatter's date stamped on every source, so the clock is
  read only behind this switch (`ext-citations.test.js`).
- **Sources:** `citableOnly` (the citable tiers of `credibilityOf`) and
  `avoidSites` (a site and every part of it).
  - Both filter in `backingSources` (`sourceAllowed`), as if never found.
  - Sources already found are filtered again (`refilterSources`).
  - A link the writer pasted is always kept.

Tests: `server/test/ext-settings-checking.test.js`,
`server/test/ext-settings-page.test.js`.

Since 2.21.64 (phase 1, PR 3) two more sections follow Citations:
**Documents** and **Memory**.
- **The document list.** Docs mode writes one line per Doc to extension
  storage (`noteDocIndex`).
  - It goes under its own key, `doc.<id>`, so two open Docs never write over
    each other.
  - The line holds the title, link, open counts, when it was checked, and the
    bytes it keeps in the page.
  - It is written only when the line changes, or every 10 minutes. Never on a
    test page, in a quiet Doc, or from a field.
  - The page lists the newest 50 and keeps 100. Only a
    `https://docs.google.com/document/` address becomes a link.
- **Each Doc's own settings** are in `docPrefs[id]`, read through `docPref`:
  - `style` comes before Settings' (`citeStyleFor(text, own)`);
  - `kind` replaces the kind read, sure or not (`kindForDoc`);
  - `never` makes the Doc quiet (`docQuiet`: nothing read, sent or drawn).
    The paused card then says "Off for this document" with "Check this
    document" (`quietCopy`, `pausedWire`'s `resume`).
- **Marks.** The Settings page can't reach a Doc's own storage, so a reset
  (`resetAt`), dismissed notes brought back (`undismissAt`) and Memory's
  "Bring back" in every document (`prefs.undismissedAt`) are marks.
  - Each page takes a mark once per new time (`newMark`, its time kept in
    `tracely.resetAt.<id>` and the like).
  - Clear saved checks keeps the marks (`MARK_KEEP`). Otherwise a reset
    already done would run again over newer checks.
- **Never flag this.** The struck-through eye beside Dismiss is on every
  claim card in both modes, and on a note with words of its own
  (`neverBtnHtml`). It adds the sentence, as written, to `ignoreList`
  (`neverFlag`, 500 at most).
  - The sentence is compared whatever its case, spacing, quote marks or end
    stop (`ignoreKey`), and only as a whole sentence (`neverFlagged`, in
    `flagShown` and `tipKindShown`).
  - Not in the Docs hover card yet; its buttons are full.
- **Memory** shows and clears each part: saved checks (Clear saved checks),
  dismissed notes, the document list with each Doc's settings, diagnostics,
  and settings back to defaults (which keeps marks the pages are still to
  take). It also lists the never-flag sentences, each with Remove.
  PRIVACY.md's on-device paragraph names all of it.

Tests: `server/test/ext-settings-documents.test.js`,
`server/test/ext-settings-page.test.js`.

Since 2.21.66 **Appearance** (General, "The Tracely button") sets
`prefs.appearance`: `light` (the default), `dark` or `system` (the
browser's choice, followed as it changes; `themeDark`). This Settings page
follows the browser on its own.
- **The panel.** `applyTheme` puts `.tracely-dark` on the shadow host (and
  `makeWidget` does for a widget made later). WIDGET_CSS's
  `:host(.tracely-dark)` redefines the app's tokens and the widget's own
  neutrals (`--w-*`), with `color-scheme: dark`.
  - Every neutral in WIDGET_CSS is a token. Only these are written as
    colours: the finding colours, the brand orange, the "still checking"
    grey, white on a mark, and the launcher (`--w-launcher`, dark in both:
    it sits on the page). A test fails on any other hex.
- **The cards in the page** (the Docs hover card, Review all's chips and
  margin cards) read Docs mode's `DM` when they are drawn.
  - A theme change swaps it between `DM_LIGHT` and `DM_DARK`
    (`themeListeners`) and closes an open card.
  - `ink` is text and the primary fill; `onInk` sits on it; `surface` and
    `frame` are a card's fill and edge.
  - The `const DM = {` line is a test anchor and keeps the light values.
- **The document's own text keeps the page's ink** (`DOC_INK`): the Tracely
  cursor, the Type preview's card and canvas. The page stays light whatever
  the theme.

Checked in the browser pane on a page that runs the real WIDGET_CSS (from
content.js) on a sample panel, and the real `DM` palette and `dm*` helpers
on a sample hover card, in both themes. Not checked in real Docs. Tests:
`server/test/ext-dark-theme.test.js`.

## Motion

Since 2.21.92. Owner, 2026-12-15: "make tracely more interactive and
animated … the animations shouldnt make tracely less efficient … they should
know it was just added somehow". He approved the 13 animations in the Figma
file "Tracely motion" (`ZExfm8GwAw8QFMLilkcb9s`, in Herrick's drafts), each
with a step-by-step row of stills, then: "Please build all of it into the
extension". The code is the "── motion" block in the widget chrome and
"── motion in the page" in Docs mode.
- **Rules.** Only transform, opacity and clip-path move, never layout, so
  nothing lays the page out again. Nothing loops while the page is idle:
  the launcher's ring, a checking line's light and the waiting dots run
  only while they wait. Reduced motion, or `FEATURES.motion` off, and
  things simply appear (`motionOn`).
- **Shots.** Every render rewrites the widget, so a CSS animation would
  start over on each. A motion is a shot (`motionShot`): its start is
  kept, and each render inside its length draws it again set back by its
  age (`motionDelay`, or WAAPI's `currentTime` in `motionPlay`).
  `motionBefore` (each mode, before the rewrite) notes what was on screen;
  `motionAfter` (`wireChrome`) compares and plays. `motionPlay` finishes
  anything a page that is not painting left mid-way, so the worst case is a
  thing that simply appears.
- **WAAPI easing goes on each keyframe**, with `easing: "linear"` on the
  whole: an easing in the options runs over the whole animation and bends
  every keyframe's timing (the glow's hold was cut short that way).
- **What there is:**
  - **The cursor** (`glidePose`, `TP_GLIDE_MS` 500): it curves to the
    sentence, overshoots a little and settles, leans the way it moves, its
    name trailing. After the click it eases on (`easeInOut`, 220 ms).
  - **"Just added"** (`justAdded`, `justGlow`): words Tracely put in glow
    in `MOTION_GLOW` for about 2.6 s: the green "Sentence fixed" is
    written in (`DM.green`, #16a34a; owner, 2026-12-16: "Make it green"),
    since red, blue, amber and grey each mean a finding. The Figma file
    shows the brand orange it was designed in. It comes with an "Added" tag
    (a shade darker, `MOTION_GLOW_INK`, so its white words read) after the
    line's last word, never over the words that
    follow. Undo's words glow, without the tag. An entry added out of view
    gets a note by the launcher, "Added to your Works Cited", with Show me
    (`justNoteHtml`, `smoothScrollBy`).
  - **The launcher** (`launcherMotion`): a ring while checking, a nod when
    done, the badge pops in, a new count rolls, and the last fix rolls the
    number out into a check and three sparks. Hovered, the mark tilts.
  - **The panel:** it opens from the launcher and its cards come in one
    after another, the first time only. The tab highlight slides. A
    dismissed card slides right and fades; a fixed one shrinks in place;
    either way the gap then closes. Buttons: a light crosses the primary
    button once per hover (`.glint`), icons lean the way their button
    goes, "Copied ✓" slides in with a check, and waiting dots pulse. The
    citations switch's knob stretches as it slides. All clear draws its
    check.
  - **The tabs** (owner, 2026-12-16: "it flicekrs and isnt smooth, and the
    overlay aspect ratio changes"): a switch holds the list at least as tall
    as it was (`moListMin`, motion or not) until the panel closes or
    empties, so the header and the tab just pressed never move. The old list
    dissolves off the new one (`moGhost`, 140 ms), which is whole from the
    first frame and rises 4px; a redraw inside the switch carries both on.
  - **The page:** new underlines draw in left to right, once per sentence
    and colour (`strokeIn`, `docsDrawnOnce`); a field's grey checking line
    has a light running along it and the answer wipes over it. Show me where
    scrolls smoothly and the sentence's wash brightens once. Hovering a card
    in the panel washes its sentence (`docsPanelHash`). The hover card fades
    in (no movement, as decided 2026-10-09) with the mark in its corner,
    which nods once (`popMark`).

Checked on the Docs stand-in with the real content.js: the cursor's path,
lean and click, the glow's timing and its tag, Undo's glow, the panel's
opening, the tab slide and dissolve with a redraw in the middle, the panel's
height across tabs (607px on every tab; the lists alone 279, 336 and 388),
the launcher's ring, nod and roll, the dismiss and the gap, the glint, the
knob, Show me where's pulse, the hover card's rows and nod, and the
underlines drawing in. The browser pane was hidden for most of it, so timing
was read by stepping each animation, not by watching frames. Not checked:
real Docs, a field page, dark mode in the page, and reduced motion in a
browser (the tests cover it). Tests: `server/test/ext-motion.test.js`,
`ext-type-preview.test.js`, `ext-hover-card.test.js`.

## The security review (2026-12-20)

Owner, 2026-12-20: "audit everything … Make sure everything is secure …
Nothing can be hacked." A site can't reach the content script's own world,
but it shares the DOM with it. Since 2.21.100:
- **A page can't press the widget's buttons.** The shadow root stays open
  (the try-out page and the tests reach into it), so `trustedOnly` (widget
  chrome, beside `pressGuard`) stops every click, key, pointer and form event
  the page made itself (`isTrusted` false) in the capture phase, on the
  widget and on the Docs hover card. Tracely's own presses (the sign-in
  replay, Enter on the launcher) go through `selfPress`; never call
  `.click()` on Tracely's own UI directly (`ext-security-review.test.js`
  fails on one).
- **Only in the real extension** (`REAL_EXTENSION`, top of content.js): a
  content script's `chrome.runtime.id` is 32 letters a to p, which no page
  can set. The try-out page's stand-in id is "tracely-demo", so /try keeps
  pressing the widget from script.
- **No harness mode in the extension.** `window.__tracelyHarness` is read
  only outside it: in the extension's world it could only be an element named
  that (DOM clobbering).
- **A site's own localStorage can't turn automatic checking on.** The
  `tracely.site.enabled` flag is written to follow `enabledSites`, read only
  on a page without extension storage, and never migrated in.
- **Source links are http(s) only**, in both panels and the hover card.
- **The worker:** only an unpacked build (`installType` "development") asks
  `localhost:4477`; a store build talks to the hosted server alone, so a
  program listening on that port can't receive the writer's documents and
  token. Sign-out and account deletion answer extension pages only, and a
  content script's `tracely-entitlement` answer has no email
  (`fromExtensionPage`).

Not changed: the sign-in tokens stay in `chrome.storage.local` (reaching
them needs the extension itself compromised). Tests:
`server/test/ext-security-review.test.js`, `extension-beta.test.js`,
`ext-reconnect.test.js`.

## The work you cited, checked before it is offered (2.21.103)

Owner, 2026-12-20, after Who Was Who's entry about Henry Newton Dickson went
into a WWII essay as (“Dickson, Henry Newton, (24”): "how do we make sure
false citations like this never happen again", then "do the full ai call
thing". #104 stopped that kind of record on the server. Since 2.21.103 every
record "Find the cited work" finds passes two checks before the card offers
it (`citableWorks`, after `lookupCitedWork` and `lookupAuthorWorks`):
- **The date check, free** (`workTooEarly`): a work can't be the source of
  events that came after it. The years a sentence names as dates ("in 1943",
  "June 6, 1944,"), its citations taken out, already past, in a sentence
  that doesn't look ahead ("will", "projected", "by 2030"). A quantity
  ("in 2000 schools") and a decade are not years. The gap must be 2 years
  for a record with a DOI and 10 for a book without one (its year is the
  first edition's).
- **The server's check** (`citedFits`, POST `/api/cited-check`, server
  `lib/citedCheck.js`), behind `FEATURES.citedCheck`: could the record be the
  work the citation means (`fit`), and what does its own text say of the
  sentence (`read`, since 2.21.122)? It sends the sentence, its citation and
  at most three records' catalogue fields.

**Tracely is the filter (2.21.122).** Owner, 2026-12-23, of "(Kiger)" on
"About 500 people were working there that afternoon", answered with a review
of "Buried Structures" and one of "To Advance Knowledge": "make it so tracely
will never suggest a source that doesnt work with it. Tracely is the filter,
Whatever the person chooses should technically be correct; it's just up to
personal preference." Both had matched the essay's word "York" by their
publisher's city, an author's other works were never sent to the model, and
the card said only that no title mentioned the claim. `citedWhyNot` decides:

| The record | Offered |
|---|---|
| Read, and a quote from it backs the sentence | yes, first, with the quote |
| Not readable (most books), and the model is sure it is the work cited | yes: "Check it's the one you read" |
| The same, but its subject is plainly something else (*1984* for a fact about the brain; the server, 2026-12-24) | no |
| The same, for a name with no year ("(Kiger)") | no: it is nobody's work in particular |
| Read, and it doesn't say the sentence, or says otherwise | no |
| The model says not, or can't tell; retracted; the check had no answer | no |

A work whose year the citation gives ("(Weatherford, 2004)") counts as named;
the same author's works of other years need a quote. A reference entry has no
sentence, so it is checked against itself and never read. When nothing is
left, the card says why in one line and searches for sources that back the
sentence (`findCitedWork` → `startClaimSources`). A source that search finds by the person the citation
names goes first and the card says so (`backingSources`' `text`,
`citedNoteFor`): "(Kiger)" turned out to be Patrick J. Kiger's History.com
article, under a note saying nobody could tell. What was left out beside a
work that is offered is not mentioned. Every work shows its site's icon.

Measured 2026-12-23 on the saved run of 2026-12-20 and the live reader (the
same code, `/api/verify-sources`): of the 29 real citations whose work was
found, 26 still offer it, and the authors' other works offered fell from 29 to
11 (written here as 9 at first; the exam below counts 11). The 3 lost have an abstract
that doesn't state the claim (the gorilla study's says nothing of a gorilla),
and their cards search instead. `eval/models/FINDINGS.md` has the table.

**Beside the work itself, not the same people's others (2.21.123).** The
owner's test essay, 2026-12-23: "(Mueller & Oppenheimer, 2014)" also listed
their 2012 conference talk, "(Roediger & Karpicke, 2006)" two more.
`besideTheWork` runs after the filter. When one kept work has as many authors
as the citation names (`citedAuthorCount`; 0, no opinion, for a title, an
organisation, or two citations in one), the ones Tracely could not read with
another number go. When that one also has the cited year and a quote, an
unread one stays only if it has both too and is a publication. A book may have
more authors than cited: a library lists its illustrators. Only beside such a
work, because citations leave authors out ("(Hopcroft and Ullman, 1979)"):
asked of every work, it lost 4 of the 26. Others offered: 11 to 9; the cited
work: 26 before and after.

**A name and a year finds that year's work (2.21.123).** "(Milgram, 1963)"
found nothing: `authorWorks` asked the indexes for the essay's repeated words,
which a famous title rarely has. With a year it now asks for what that person
published that year and ranks it by how often it is cited or reprinted, by one
author, and by the sentence's own words (`words`, new in the request), which
rank on our server and go to no index. When none of that year's works fits,
the card names the one with as many authors as the citation (`citedMissNote`,
2.21.124: "“1984” matches your citation, but it doesn't back this sentence."),
in its own words because the model's change every time; it used to say the citation names too little. The
right work is among the three checked for 49 of the 52 it was tuned on, against 1 before, and for 14 of 20
picked afterwards on the first try (16 after a last change to how books count).

**"Et al." says so (2.21.125).** "(Felitti et al., 1998)" was asked for as
one person's work, and the ranking puts a paper by one author first, so the
team's paper came last. The request now carries `several: true`. On 60
citations nobody had looked at, the right work was among the three checked for
51, from 43; for "et al." 17 of 20, from 10.

**The citation exam.** Owner, 2026-12-23: "how come more and more problems
keep coming up?" Each fix had been tried on the example that prompted it. Now
`server/test/citation-exam.test.js` scores the real lookup and filter on every
saved citation in every `npm test`, and `node eval/citedwork/names.mjs` (free,
two to three minutes, and again with `--cites`) scores the name-and-year search. Before changing
anything about citations, run both; add the new example to them, and never
lower a number without the owner's yes.

**Never a broken citation in the text.** `runDocEdit` refuses a job with a
step that breaks text that wasn't broken (`brokenStep` → `breaksText`:
a bracket or a quote mark left open or closed out of turn, or "undefined",
"NaN" or "[object …]" typed in), before it is previewed, sent or collected
for Review all, and says so on the button (`BROKEN_EDIT_NOTE`). Text the
writer had already left open is theirs. Text boxes: `replaceInField` refuses
the same, and nothing broken is copied in its place. `’` is also the
apostrophe, so single quotes are not counted. Tests:
`server/test/ext-cited-checks.test.js`, `server/test/cited-check.test.js`.

## Measuring

Prompt and model changes go through `eval/models/harness` and get a dated
section in `eval/models/FINDINGS.md`; the extension's own live proofs are in
`dev/fix-in-doc/` (Playwright; the public test Doc belongs to a student —
never let an edit reach it).
