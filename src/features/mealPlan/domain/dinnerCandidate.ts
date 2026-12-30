import type { DislikedFood } from '#entities/dislikedFood/domain/dislikedFood';
import type { RecipeSummary } from '#entities/recipe/domain/recipe';
import type { RecipeCategory } from '#entities/recipe/domain/recipeCategories';

/** A recipe that could be a dinner, with what choosing it weighs. */
export interface DinnerCandidate {
  readonly recipe: RecipeSummary;
  /** Null when nobody stated what kind of dish it is. */
  readonly category: RecipeCategory | null;
  /** The catalog's own score, 0 to 100, and how many liked it there. */
  readonly catalogScore: number | null;
  readonly likes: number | null;
  /** The app's reviews: their mean, 1 to 5, and how many. */
  readonly averageRating: number | null;
  readonly totalReviews: number;
  /** The person's own stars, kept on their save and given in their review. */
  readonly personalRating: number | null;
  readonly ownReviewRating: number | null;
  readonly isSaved: boolean;
  readonly cookedCount: number;
  /** The last day it was cooked and planned for, as `LocalDate` keys. */
  readonly lastCookedOn: string | null;
  readonly lastPlannedOn: string | null;
  /** The held food it uses that is about to expire. */
  readonly expiringItemNames: readonly string[];
  /** The foods it needs that the person doesn't like, each once. */
  readonly dislikedFoods: readonly DislikedFood[];
  /** The share of its required ingredients the pantry holds, 0 to 1. */
  readonly coverage: number;
  /** The kind of its meat or fish, as `mainKindIdOf` reads it; null with none. */
  readonly mainKindId: string | null;
}
