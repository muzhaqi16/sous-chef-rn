/** A person's current answer to a consent request, for every device of the account. */
export interface ConsentAnswer {
  /** The record's id: the next answer names it as the one it replaces. */
  readonly id: string;
  readonly isGranted: boolean;
}

/** Where the person was asked: going to use what it covers, or in Settings. */
export type ConsentAskedIn = 'prompt' | 'settings';

/**
 * How recording an answer ended. `conflict`: another answer was recorded
 * since the one shown, so the latest is read and the person asked again.
 */
export type ConsentOutcome = 'recorded' | 'conflict' | 'failed';
