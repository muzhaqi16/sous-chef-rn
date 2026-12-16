/**
 * The person's progress through the app's tours and tips, on every device
 * signed in: keys this client chooses, which the server stores and never reads.
 */
export interface TutorialProgress {
  readonly keys: ReadonlySet<string>;
  /** When a tip last showed unasked, in ms; null until one has. */
  readonly lastUnpromptedAt: number | null;
}

/** Keys to add and remove, and when a tip last showed unasked (null clears it). */
export interface TutorialProgressChange {
  readonly add?: readonly string[];
  readonly remove?: readonly string[];
  readonly lastUnpromptedAt?: number | null;
}

// Prefixed with this client's name, as the API asks: each key at most 64 of
// `[A-Za-z0-9._:-]`, at most 100 held.
const HINT = 'mobile:hint:';

/** A tour step or tip, once shown. */
export const hintKey = (featureId: string): string => `${HINT}${featureId}`;

/** A Getting started item, once done. */
export const stepKey = (item: string): string => `mobile:step:${item}`;

export const GETTING_STARTED_HIDDEN = 'mobile:getting-started:hidden';
export const GETTING_STARTED_RETIRED = 'mobile:getting-started:retired';
export const RECIPE_OPENED = 'mobile:fact:recipe-opened';
export const ACTIVATION_REACHED = 'mobile:fact:activation-reached';

/**
 * Replay tips: every hint held shows again, a hidden Getting started card comes
 * back unless every item is done, and the unasked tip may show this session.
 */
export const replayChange = (
  keys: ReadonlySet<string>,
): TutorialProgressChange => ({
  remove: [...keys].filter(
    key =>
      key.startsWith(HINT) ||
      (key === GETTING_STARTED_HIDDEN && !keys.has(GETTING_STARTED_RETIRED)),
  ),
  lastUnpromptedAt: null,
});
