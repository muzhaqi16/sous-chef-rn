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

/** One half of a new account's activation, seen now. */
export type ActivationStep = 'recipeOpened' | 'datedFood';

/** How soon after sign-up both first steps count as activation. */
const ACTIVATION_WINDOW_MS = 3 * 24 * 60 * 60 * 1000;

/**
 * The keys a first step adds: that a recipe was opened, and that activation is
 * reached, for an account with dated food in its pantry and a recipe opened
 * within three days of sign-up. Each is added once.
 */
export const activationKeys = ({
  step,
  keys,
  signedUpAt,
  now,
  holdsDatedFood,
}: {
  step: ActivationStep;
  keys: ReadonlySet<string>;
  signedUpAt: string | null | undefined;
  now: number;
  /** Asked only where the answer decides. */
  holdsDatedFood: () => boolean;
}): string[] => {
  const add =
    step === 'recipeOpened' && !keys.has(RECIPE_OPENED) ? [RECIPE_OPENED] : [];
  const reached =
    !keys.has(ACTIVATION_REACHED) &&
    (step === 'recipeOpened' || keys.has(RECIPE_OPENED)) &&
    (step === 'datedFood' || holdsDatedFood()) &&
    now - (signedUpAt ? Date.parse(signedUpAt) : NaN) <= ACTIVATION_WINDOW_MS;
  return reached ? [...add, ACTIVATION_REACHED] : add;
};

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
