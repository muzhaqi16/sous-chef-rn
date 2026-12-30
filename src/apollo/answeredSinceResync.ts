import { canonicalStringify } from '@apollo/client/utilities';

/**
 * Answers since the last resync, by name and variables, counting the erred
 * ones in a row. A map per resync, so an answer tells which one it was asked in.
 */
let answered: Map<string, number> | null = null;

// Each search term and page is its own key. Past the cap the stalest go, and a
// dropped one costs only a catch-up re-asking it.
const MAX_ANSWERED = 500;

// An answer with errors is asked again by the next catch-ups, this many times
// in all: a query that errs every time is otherwise re-asked after every
// navigation for the rest of the session.
const MAX_ERRED_ANSWERS = 3;

const keyOf = (operationName: string, variables: unknown): string =>
  `${operationName}:${canonicalStringify(variables ?? {})}`;

export const startAnswersSinceResync = (): void => {
  answered = new Map();
};

/**
 * Forgets every answer at a session end: the keys carry the account's search
 * terms and ids, and the cache they describe is cleared with it. The catch-up
 * a resync started goes on, so the next session's answers are still noted.
 */
export const forgetAnswersSinceResync = (): void => {
  if (answered) answered = new Map();
};

/**
 * Takes a query as it is asked, and returns what notes its answer: one asked
 * before a resync or a session end may miss what changed, so it does not count.
 */
export const noteAsked = (
  operationName: string,
  variables: unknown,
): ((answer?: { erred?: boolean }) => void) => {
  const askedIn = answered;
  return ({ erred = false } = {}) => {
    if (!askedIn || askedIn !== answered) return;
    const key = keyOf(operationName, variables);
    const before = askedIn.get(key);
    // One answered whole stays answered: its later errors change nothing held.
    const erredInARow = erred && before !== 0 ? (before ?? 0) + 1 : 0;
    // Re-added, so the order runs from the longest unanswered.
    askedIn.delete(key);
    askedIn.set(key, erredInARow);
    if (askedIn.size <= MAX_ANSWERED) return;
    const [oldest] = askedIn.keys();
    if (oldest !== undefined) askedIn.delete(oldest);
  };
};

export const wasAnsweredSinceResync = (
  operationName: string,
  variables: unknown,
): boolean => {
  const erredInARow = answered?.get(keyOf(operationName, variables));
  return (
    erredInARow !== undefined &&
    (erredInARow === 0 || erredInARow >= MAX_ERRED_ANSWERS)
  );
};

/** Its last answer since the resync had data and no errors. */
export const wasAnsweredWholeSinceResync = (
  operationName: string,
  variables: unknown,
): boolean => answered?.get(keyOf(operationName, variables)) === 0;
