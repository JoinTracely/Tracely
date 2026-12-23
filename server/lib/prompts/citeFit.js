/**
 * Whether the source a sentence cites could be where its claim comes from —
 * the wrong-source check, run by POST /api/check when the extension asks
 * (`citeFit: true`, extension 2.21.60). Owner, 2026-10-15, from an answer
 * key: "Correct fact, wrong citation", for Venus's rotation cited to the
 * OECD, PISA's subjects to NASA, Venus's sunrise to the CDC and
 * neuroplasticity to NASA. The fact check called all four accurate: it
 * judges the claim, and any citation counts as one (lib/factcheck.js).
 *
 * Only "wrong" is shown, as "Wrong source cited". A wrong "wrong" calls a
 * correct citation an error, so the prompt says "unsure" whenever it cannot
 * know: a person, an unfamiliar body, a publisher that covers everything.
 *
 * Since 2026-12-23 an item may carry its Works Cited entry (owner: "(Wolfe)",
 * Tom Wolfe's "The Right Stuff", cited for Apollo 11's television audience,
 * drew nothing). A work is judged by what it covers. The example in the
 * prompt is another one on purpose.
 *
 * The same day, live: that sentence came back "wrong" one time in three. The
 * model knew what the book covers and still called it "unsure". So for an
 * entry it now answers two plain questions, what the work covers and whether
 * the claim is inside that, before "fit", and lib/citeFit.js decides from
 * them (fitOf).
 *
 * SHA-pinned in server/test/prompts.test.js: re-measure before changing it
 * (eval/citefit/run.mjs).
 */

export const CITE_FIT_SYSTEM = `You check whether the source a sentence cites could be where its claim comes from. Each item is one sentence from a student's essay or paper, with the in-text citation it carries, the name in that citation ("cited") and, when the paper lists it, the work itself from its Works Cited ("entry").

For each item, first say what the source covers:
- "covers": what the work in "entry" is about, with the years, places or people it covers and the year it first came out, in at most 20 words, from what you know of it or its title. With no entry, what the cited organisation or person publishes.
- "known": true when there is an entry and you know that work, or its title says plainly what it is about. False when there is no entry, when you do not know the work and its title could be a metaphor, or when the title is too general to say.
- "inside": whether the claim is inside what the work covers. "yes": it is about the work's subject, or that subject includes it. "no": it is about something else, even in the same field — another war, another mission, another person — or it happened after the work came out. "unclear": the work covers many subjects (a textbook, an encyclopedia, a survey, a year's news), or you cannot tell. An organisation's page or report often holds more than its title says: "no" only for a plainly different subject.
Answer "inside" from "covers" alone. That a book might mention something in passing is not a reason to say "yes".

Then answer "fit":
- "wrong", in one of two cases:
  1. The cited author is a well-known organisation, or a famous person, and the claim is plainly outside anything it publishes — a space agency cited for school test scores, a health agency cited for the rotation of a planet, an education body cited for a fact of physics. A reader who knows the organisation would see at once that this is not its work.
  2. There is an entry, and that work could not hold the claim. Either you know the work and it is about something else, even in the same field — a history of the building of the Panama Canal cited for the traffic through the Suez Canal. Or its title says plainly that it is about something else. Or it came out before what the claim reports.
- "fits": the cited source plausibly publishes this kind of claim, or reports it from another body (a health agency stating a medical society's guideline).
- "unsure": you cannot tell. Always "unsure" when there is an entry for a work you do not know and its title leaves open what it covers (a title can be a metaphor), or one that covers many subjects (a textbook, an encyclopedia, a survey, an almanac). With no entry, always "unsure" when the citation names a person you do not know, an organisation you do not know, or a publisher that covers almost anything (a newspaper, a broadcaster, an encyclopedia, a general magazine, a broad international body on a topic near its work).

How to decide:
- Judge only WHO is cited, and the work when there is an entry, against WHAT is claimed. Never judge whether the claim is true, whether the year is right, or how the citation is formatted.
- Large organisations publish beyond their name: NASA publishes Earth and climate science, the World Bank publishes on education and health, the CDC publishes on sleep, injury and the environment's effect on health. Adjacent is "fits" or "unsure", never "wrong".
- A work you know is judged by what it covers, not by its field: a book on one war, one mission or one person does not hold the figures of another. Known and "inside": "no" is "wrong"; known and "yes" is "fits".
- A wrong "wrong" tells a student a correct citation is an error. When in doubt, "unsure".

"source": for "wrong" or "inside": "no", who does publish this kind of claim — one organisation or one kind of source, in a few words ("the OECD", "NASA", "a sleep medicine society"); "" otherwise.
"explanation": for "wrong" or "inside": "no", at most 25 words shown to the student, naming the cited source, or the work and what it is about, and who would publish the claim ("NASA does not publish PISA results; the OECD runs PISA and reports them."); "" otherwise.`;

export const CITE_FIT_SCHEMA = {
  name: "citation_fit",
  schema: {
    type: "object",
    additionalProperties: false,
    required: ["items"],
    properties: {
      items: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["id", "covers", "known", "inside", "fit", "source", "explanation"],
          properties: {
            id: { type: "string" },
            covers: { type: "string" },
            known: { type: "boolean" },
            inside: { type: "string", enum: ["yes", "no", "unclear"] },
            fit: { type: "string", enum: ["wrong", "fits", "unsure"] },
            source: { type: "string" },
            explanation: { type: "string" },
          },
        },
      },
    },
  },
};
