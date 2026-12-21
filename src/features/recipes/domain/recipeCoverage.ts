/**
 * What is known of a recipe against the pantries: which ingredients they hold,
 * never whether they hold enough. Pantry basics and optional ingredients count
 * on neither side.
 */
export interface MatchEvidence {
  /** Whether it uses anything held. */
  readonly usesHeld: boolean;
  /** How many ingredients are left to buy; null when nothing says. */
  readonly missingIngredientCount: number | null;
  /**
   * How many it needs besides the held ones it was looked up by, where nothing
   * says whether those are held too.
   */
  readonly otherIngredientCount?: number;
}

/** Where a recipe stands for the pantries, no further than its evidence goes. */
export type PantryMatch =
  /** Uses nothing held: an idea, whatever is left to buy. */
  | { readonly kind: 'idea'; readonly missing: number | null }
  | { readonly kind: 'shortfall'; readonly missing: number }
  /** Needs others besides the ones it was looked up by, held or not. */
  | { readonly kind: 'needsOthers'; readonly others: number }
  /** Every counted ingredient is held, in amounts nobody has compared. */
  | { readonly kind: 'trackedOnHand' }
  /** What is left to buy is not known. */
  | { readonly kind: 'needsChecking' };

export function pantryMatch({
  usesHeld,
  missingIngredientCount: missing,
  otherIngredientCount: others,
}: MatchEvidence): PantryMatch {
  if (!usesHeld) return { kind: 'idea', missing };
  if (others) return { kind: 'needsOthers', others };
  if (others === 0) return { kind: 'trackedOnHand' };
  if (missing === null) return { kind: 'needsChecking' };
  return missing > 0
    ? { kind: 'shortfall', missing }
    : { kind: 'trackedOnHand' };
}
