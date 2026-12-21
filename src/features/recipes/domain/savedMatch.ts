/** What one pantry covers of a saved recipe, by amount, at the servings judged. */
export interface SavedMatch {
  readonly servings: number;
  /** Too little of it held, or none. */
  readonly toBuy: readonly string[];
  /** Nothing says whether enough of it is held. */
  readonly unsure: readonly string[];
  /** Covered only by stock past its date. */
  readonly pastDate: readonly string[];
  /** Salt, oil and the like the pantry has no record of. */
  readonly unrecordedBasics: readonly string[];
  /** It breaks a diet the person keeps, or one shared in the pantry's home. */
  readonly breaksDiet: boolean;
}

/** How Saved Recipes is narrowed by the pantry. */
export type SavedMatchMode = 'canMake' | 'missingFew';

/** The most ingredients left to buy that still count as a few. */
const FEW = 2;

/**
 * Whether a recipe belongs to a mode. `unsure` is one that might, once the
 * person has looked: it is never shown as fitting, nor counted as short. A
 * recipe nobody could judge is null.
 */
export function standingIn(
  mode: SavedMatchMode,
  match: SavedMatch | null,
): 'fits' | 'unsure' | 'out' {
  if (!match) return 'unsure';
  const missing = match.toBuy.length;
  if (match.breaksDiet || missing > (mode === 'canMake' ? 0 : FEW)) {
    return 'out';
  }
  if (match.unsure.length > 0 || match.pastDate.length > 0) return 'unsure';
  return mode === 'canMake' || missing > 0 ? 'fits' : 'out';
}
