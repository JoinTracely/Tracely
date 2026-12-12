# The Web Store listing

What to type into each field of the Chrome Web Store Developer Dashboard for
Tracely's listing, `pkaihmliboboiafoodfaoflflcpipcnd`, on Merrick's
developer account. It has been live since 2026-10-30
(`STATUS.md` says which version). Written 2026-10-21 for the first submission. When a field
changes in the dashboard, change it here too, so the next person submitting
starts from what is live.

Every claim here has to stay true of the code and of `PRIVACY.md`. A listing
that promises more than the extension does is a rejection, and the data
answers are a policy commitment.

## Store listing

**Name** comes from `manifest.json` `name`:
Tracely — live fact-check while you write

**Summary** comes from `manifest.json` `description` (132 characters at most):
Live AI fact-checking as you write. Underlines false or shaky sentences in any text field and suggests fixes with sources.

**Description** (rewritten 2026-12-11; paste it with the first upload of 2.21.82 or later, because it says fixing and citing ask for a sign-in, which 2.21.81 doesn't):

```
Tracely checks the facts and citations in what you're writing, while you write it.

Turn it on for Google Docs, or for any site where you write. A few seconds after you finish a sentence, Tracely reads it. If something is wrong, it underlines it and offers a fix: one sentence for one sentence, which you accept or skip, with Undo.

Tracely looks it up before it flags it
When a claim needs evidence, Tracely searches for it first instead of asking you to. If a source backs it, nothing is flagged. If a source says otherwise, Tracely shows you what that source says. If nothing backs it, Tracely says so plainly and suggests deleting it.

What the underlines mean
Red: the sentence is wrong, doesn't make sense, or nothing Tracely found backs it.
Amber: a source isn't cited, the citation names the wrong source, or a listed work is never cited.
Blue: it needs evidence (only when automatic look-ups are off in Settings).
Every underline also has an icon in the margin, so colour is never the only signal.

Sources you can check yourself
Find a source shows the exact words a source says about your sentence, and whether it's peer-reviewed, official or a news source. In Google Docs, Cite in doc adds the in-text citation and the Works Cited entry in your style (MLA, APA or Chicago), and Add Works Cited builds the list when you have none. When a sentence is wrong, Delete claim takes it out.

Fix everything in one go
Review all prepares every fix at once and shows each one in place in your document. You accept or reject them one at a time.

Made for the kind of writing you're doing
Tracely recognises over 50 kinds of writing, from argumentative essays and lab reports to DBQs, speeches and emails, and checks each the way it should be checked. A DBQ cites its documents, a speech names its sources aloud, and a research paper needs a Works Cited. It stays quiet on poems, stories and homework, which have no facts to check.

Plans
Starter is free: every flag with its fix and its sources. Student and Pro also suggest evidence that would make your writing stronger, replace a wrong claim with what a source actually says (quoted and cited), and include more source searches each day.

Privacy
Nothing is read until you turn Tracely on for Docs or for a site. The text you check goes to Tracely's server and on to OpenAI to be judged. Tracely doesn't store it, and OpenAI never trains on it, though it may keep requests for up to 30 days to check for abuse. When Tracely looks for sources, only the sentence is sent as a search to OpenAlex and Brave Search. You can see what Tracely flags without an account. Fixing, citing or finding a source asks you to sign in with Google, which is free.
Full policy: https://github.com/JoinTracely/Tracely/blob/main/PRIVACY.md
```

When Show me where (JoinTracely/Tracely#77, 2.21.84) is live, add to "Fix everything in one go": "Show me where on any card scrolls your document to its sentence."

**Category:** Education.
**Language:** English.

**Graphics**, from `Desktop/Tracely store images` (built per the
store-listing-images note):
- Icon: `extension/icons/icon128.png`.
- Screenshots: the five 1280×800 PNGs.
- Small promo tile: 440×280.
- Marquee: 1400×560.

**Official URL:** https://jointracely.com
**Support:** the support email shown on jointracely.com.

## Privacy practices

**Single purpose:**
Tracely checks the facts and citations in what the user is writing, in Google Docs and in text boxes on sites the user turns it on for, and suggests one-sentence fixes and sources for them.

**Permission justifications:**

| Permission | Justification |
|---|---|
| `storage` | Keeps the user's settings, the checks already made for each document (so a sentence isn't sent twice), the optional sign-in session, and the plan's usage shown in Settings. |
| `identity` | Signs the user in with Google (`chrome.identity.launchWebAuthFlow`), which is optional and only needed for the Student and Pro plans. |
| Host `https://api.jointracely.com/*` | Tracely's own server, which checks the text the user is writing and finds sources for it. |
| Host `https://sxifbtelrtbsgnnwnmdf.supabase.co/*` | Tracely's sign-in and account service, which holds the account's email address and plan. |
| Content scripts on all sites | To check the text a user is writing in a text box on any site. Nothing is read from a page until the user turns Tracely on for that site, and Google Docs only after the user turns Tracely on for Docs. |
| Content script in the page on Google Docs | Google Docs draws text onto a canvas, so this script reads where the words are, to place underlines, and makes the edits the user accepts. It never sends anything. |

**Remote code:** No. All of the extension's code ships in the package. The
server answers with data (JSON), never code.

**Data usage.** Tick these, matching `PRIVACY.md`:
- **Personally identifiable information:** the email address, if the user signs in with Google.
- **Authentication information:** the sign-in session.
- **Website content:** the text the user is checking.
- **Personal communications:** tick it too. A user who turns Tracely on for a mail or chat site sends the message they are writing to be checked.

Leave the rest unticked: health, financial and payment information (payment
happens on jointracely.com through Stripe, never in the extension), location,
web history, and user activity (no keystroke or click logging).

**Certify all three:** not sold to third parties; not used for purposes
unrelated to the single purpose; not used for creditworthiness or lending.

**Privacy policy URL:** https://github.com/JoinTracely/Tracely/blob/main/PRIVACY.md

## Distribution

Public, all regions.

## Notes for the reviewer (Test instructions)

```
This listing replaces dffmoeebkkghhgcklkbmaibfhgiegmdm, which was published from a former co-developer's account. It is the same product, moved to its owner's own developer account; the old listing is no longer updated.

Open any Google Doc, click the Tracely button at the bottom right of the page and turn Tracely on for Docs, then type "The Eiffel Tower is in Berlin." Within a few seconds it is underlined in red, with no account needed. Hover over the underline and press Suggest fix: Tracely asks you to sign in with Google first, and any Google account works, on the free plan. It then shows the fix. In a text box on any other site, turn Tracely on for that site from the same button.
```
