/** What one pantry covers of a recipe, by amount, at the servings judged. */
export interface PantryMatch {
  readonly servings: number;
  /**
   * How many of its ingredients are in the pantry and not to buy, a basic with
   * no record aside; null where the device does not hold the recipe's lines.
   */
  readonly held: number | null;
  /** Too little of it held, or nothing known to be it. */
  readonly toBuy: readonly string[];
  /** Held, with nothing to say whether it is enough. */
  readonly unsure: readonly string[];
  /** Covered only by stock past its date. */
  readonly pastDate: readonly string[];
  /** It breaks a diet the person keeps, or one shared in the pantry's home. */
  readonly breaksDiet: boolean;
}

/**
 * What is known of a listed recipe: its match, null when it could not be
 * judged, or that the server's whole answer left it out, as one it has yet to
 * hear of.
 */
export type MatchVerdict = PantryMatch | null | 'leftOut';

/** How Saved Recipes is narrowed by the pantry. */
export type SavedMatchMode = 'canMake' | 'missingFew';

/** The most ingredients left to buy that still count as a few. */
export const FEW_TO_BUY = 2;

/**
 * Whether a recipe belongs to a mode. `unsure` is one that might, once the
 * person has looked: it is never shown as fitting, nor counted as short.
 */
export function standingIn(
  mode: SavedMatchMode,
  match: MatchVerdict,
): 'fits' | 'unsure' | 'out' {
  if (!match || match === 'leftOut') return 'unsure';
  const missing = match.toBuy.length;
  if (match.breaksDiet || missing > (mode === 'canMake' ? 0 : FEW_TO_BUY)) {
    return 'out';
  }
  if (match.unsure.length > 0 || match.pastDate.length > 0) return 'unsure';
  return mode === 'canMake' || missing > 0 ? 'fits' : 'out';
}
