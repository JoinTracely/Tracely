import { strictEqual } from 'node:assert/strict'
import { describe, it } from 'node:test'
import { computeClaimSpans, computeSentenceSpans } from './claimSpans.ts'
import { findCitationInsertPoint } from './citationInsertPoint.ts'
import type { Claim } from './types.ts'

const claim = (text: string): Claim => ({ id: 'c1', text, claimType: 'statement' }) as Claim

describe('computeSentenceSpans — a mark covers whole sentences', () => {
  // The reported draft, verbatim. The relay returned a span that begins inside
  // a block quotation and stops at “because it highlights the”.
  const doc =
    'Carter continues on page 25, “Another former influencer stated, ‘I found myself drowning in the illusion…. Social media isn’t real. It’s purely contrived images and edited clips ranked against each other…” This quote shows that some data may not be real because it highlights the artificial nature of social media, suggesting that what people see on social media is not an accurate reflection but rather a manipulated version of it.'
  const ragged = claim(
    'It’s purely contrived images and edited clips ranked against each other…” This quote shows that some data may not be real because it highlights the'
  )

  it('is the raw relay string today, which is the bug', () => {
    const [span] = computeClaimSpans(doc, [ragged])
    strictEqual(doc.slice(span.start, span.end).endsWith('it highlights the'), true)
  })

  it('widens a mid-sentence end out to the sentence’s own full stop', () => {
    const [span] = computeSentenceSpans(doc, [ragged])
    strictEqual(doc.slice(span.start, span.end).endsWith('a manipulated version of it.'), true)
  })

  it('puts the citation inside the sentence rather than inside a clause', () => {
    // findCitationInsertPoint only ever moves BACK over terminal punctuation,
    // so the ragged span wrote “…it highlights the (Carter 25) artificial…”.
    const [raw] = computeClaimSpans(doc, [ragged])
    const [snapped] = computeSentenceSpans(doc, [ragged])
    strictEqual(doc.slice(findCitationInsertPoint(doc, raw.end).offset, raw.end + 12).startsWith(' artificial'), true)
    strictEqual(
      doc.slice(findCitationInsertPoint(doc, snapped.end).offset).startsWith('.'),
      true
    )
  })

  it('never starts or ends on whitespace', () => {
    const [span] = computeSentenceSpans(doc, [ragged])
    strictEqual(/^\s|\s$/.test(doc.slice(span.start, span.end)), false)
  })

  it('leaves a span that is already a whole sentence alone', () => {
    const whole = 'Renewables passed 30% of generation.'
    const text = `Energy is changing. ${whole} Policy lags.`
    const [span] = computeSentenceSpans(text, [claim(whole)])
    strictEqual(text.slice(span.start, span.end), whole)
  })

  it('keeps two claims in one sentence, rather than dropping the second', () => {
    // The reason this is not folded into computeClaimSpans: its `usedRanges`
    // bookkeeping runs on the raw spans, so widening cannot swallow a claim.
    const text = 'Rates rose by 40% last year, and enrolment fell by a fifth.'
    const spans = computeSentenceSpans(text, [claim('Rates rose by 40% last year'), claim('enrolment fell by a fifth')])
    strictEqual(spans.length, 2)
    strictEqual(spans[0].start, spans[1].start)
  })

  it('drops a claim it cannot locate, as computeClaimSpans does', () => {
    strictEqual(computeSentenceSpans('Nothing here.', [claim('absent text')]).length, 0)
  })
})
