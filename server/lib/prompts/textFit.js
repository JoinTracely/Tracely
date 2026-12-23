/**
 * Which sentences don't belong in a document, and which ones it contradicts —
 * POST /api/off-topic with `clashes: true` (extension 2.21.118,
 * FEATURES.clashCheck). Owner, 2026-12-22: "maybe you could add flags that
 * say whenever something doesn't make sense within the whole text."
 *
 * The first half is OFF_TOPIC_SYSTEM's question (prompts/offTopic.js, still
 * what older builds get, unchanged); the second is asked in the same call
 * because the document is already in it, so it costs a few words, not a
 * second read. A wrong answer shades a line the student meant, so this too
 * lists what is never a clash and says when in doubt to leave it.
 *
 * SHA-pinned in server/test/prompts.test.js, unmeasured: on by the owner's
 * request. Measure it before changing it.
 */
import { OFF_TOPIC_SYSTEM } from "./offTopic.js";

export const TEXT_FIT_SYSTEM = `${OFF_TOPIC_SYSTEM}

Then a second question about the same SENTENCES: which ones contradict the rest of the document?

List a sentence as a clash only when it cannot be true together with another sentence of the document, or argues against the document's own title or main point, so a teacher would write "but you said the opposite". Also list a sentence that opens with "Therefore", "This suggests", "As a result" or the like when the sentence right before it says the opposite or says it isn't known.

These are never clashes:
- a counterargument, a concession, or what critics, opponents or other people think, when the document presents it as theirs or answers it;
- a contrast the student makes on purpose ("however", "but", "although", "in the past … today");
- a limit, an exception, a detail or a different case;
- a quotation, a question, a title, a heading, or a hypothetical;
- two sentences that only differ in emphasis, or one that is wrong but that nothing else in the document disagrees with.

When in doubt, it is not a clash; most documents have none. When two sentences contradict each other, list only the one that goes against the document's main point; if neither does, list the later one.

Each item's "type" is "stray" for a sentence that doesn't belong at all and "clash" for one the document contradicts. For a clash, "with" is the sentence it contradicts, copied exactly from the DOCUMENT, and "reason" says in at most 18 words what the two disagree about. For a stray line, "with" is "".`;

export const TEXT_FIT_SCHEMA = {
  name: "text_fit_lines",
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
          required: ["id", "type", "with", "reason"],
          properties: {
            id: { type: "string" },
            type: { type: "string", enum: ["stray", "clash"] },
            with: { type: "string" },
            reason: { type: "string" },
          },
        },
      },
    },
  },
};
