/** What was found when the records were looked at. */
export type Grounding =
  /** The answer is made of figures read from the records. */
  | 'grounded'
  /** The question was understood, but something it needs was missing, and the answer asks for it. */
  | 'needs_detail'
  /** The records hold nothing for it: the answer says so. */
  | 'empty'
  /** No records are involved: fixed instructions or a greeting. */
  | 'static';

const FACTOR: Record<Grounding, number> = {
  grounded: 1,
  static: 1,
  empty: 0.95,
  needs_detail: 0.9,
};

/**
 * How sure the assistant is of an answer, 0 to 1: how well the wording matched
 * a kind of question, lowered when the records could not fully answer it.
 * Deterministic, so the same question over the same records scores the same.
 */
export function scoreConfidence(patternScore: number, grounding: Grounding): number {
  const value = Math.min(Math.max(patternScore, 0), 1) * FACTOR[grounding];
  return Math.round(value * 100) / 100;
}
