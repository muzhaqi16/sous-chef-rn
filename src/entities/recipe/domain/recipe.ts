import type { RecipeNutritionFacts } from '#domain/nutrition';
import type { Money } from '#domain/money';
import type { Unit } from '#entities/unit/domain/unit';
import type { DataAttributionValue } from '#types/attribution';

/** Who can see a recipe: its author alone, a moderator too, or everyone. */
export type RecipeStatus = 'DRAFT' | 'PENDING_REVIEW' | 'PUBLISHED';

/** Where the author's last edit to a published recipe stands. */
export type RevisionStatus = 'APPROVED' | 'PENDING' | 'REJECTED' | 'WITHDRAWN';

/**
 * How far the API has fetched a catalog recipe from its provider: a stub
 * carries only its name and image until it is fetched.
 */
export type CatalogFetchStatus =
  | 'SYNCED'
  | 'CLIENT_SUPPLIED'
  | 'PENDING'
  | 'NOT_FOUND';

/** One step of a recipe's method, as its author numbered it. */
export interface RecipeStep {
  readonly number: number;
  readonly text: string;
}

/** A unit an ingredient's amount is in, with what its label reads. */
export type IngredientUnit = Pick<
  Unit,
  'id' | 'name' | 'symbol' | 'localizedSymbolForms'
>;

/** A recipe as its screens read it. */
export interface Recipe {
  readonly id: string;
  readonly name: string;
  readonly description: string | null;
  readonly imageUrl: string | null;
  readonly servings: number;
  readonly totalTimeMinutes: number | null;
  readonly healthScore: number | null;
  readonly caloriesPerServing: number | null;
  readonly nutritionPerServing: RecipeNutritionFacts | null;
  readonly instructions: readonly RecipeStep[];
  readonly tips: string | null;
  readonly tags: readonly string[];
  readonly videoUrl: string | null;
  /** The provider's diet tags this app shows. */
  readonly isVegetarian: boolean;
  readonly isVegan: boolean;
  readonly isGlutenFree: boolean;
  readonly isDairyFree: boolean;
  /** Where it was published, and the author the provider credits. */
  readonly source: string | null;
  readonly sourceUrl: string | null;
  readonly originalAuthor: string | null;
  readonly dataAttributions: readonly DataAttributionValue[];
  /** A recipe from a provider's catalog, not written in the app. */
  readonly isCatalog: boolean;
  /** A catalog recipe's fetch; null for one written in the app. */
  readonly catalogFetch: CatalogFetchStatus | null;
  /** The person who wrote it; null for a catalog recipe. */
  readonly createdBy: { readonly id: string } | null;
  readonly forkedFromName: string | null;
  readonly status: RecipeStatus;
  /** A moderator's note on the last decision; the author's own recipes only. */
  readonly reviewNote: string | null;
  /** The author's edit to a published recipe is waiting for review. */
  readonly hasPendingRevision: boolean;
  readonly latestRevision: {
    readonly status: RevisionStatus;
    readonly reviewNote: string | null;
  } | null;
  readonly averageRating: number | null;
  readonly totalReviews: number;
  readonly rating1Count: number;
  readonly rating2Count: number;
  readonly rating3Count: number;
  readonly rating4Count: number;
  readonly rating5Count: number;
}

/** What a list shows of a recipe. */
export type RecipeListing = Pick<Recipe, 'name' | 'imageUrl'>;

/** One of a recipe's lines, with what only the server works out for it. */
export interface RecipeIngredient {
  readonly id: string;
  readonly name: string;
  /** Null when the recipe states no amount ("salt, to taste"). */
  readonly quantity: number | null;
  readonly unit: IngredientUnit | null;
  readonly isOptional: boolean;
  /** The line as the recipe was written or captured. */
  readonly originalText: string | null;
  /** The catalog item it names; null for a line matched to none. */
  readonly item: { readonly id: string } | null;
  /** Its photo, a catalog item's first. */
  readonly imageUrl: string | null;
  /** Null until the server prices it. */
  readonly estimatedPrice: Money | null;
  /**
   * The amount in the reader's own system; null when the line names no unit,
   * or no unit of that system shares its dimension.
   */
  readonly convertedQuantity: {
    readonly value: number;
    readonly unit: Pick<
      IngredientUnit,
      'id' | 'symbol' | 'localizedSymbolForms'
    >;
  } | null;
}

/** The person's save of a recipe, and what they filed with it. */
export interface SavedRecipe {
  readonly folder: string | null;
  readonly tags: readonly string[];
  readonly notes: string | null;
  readonly personalRating: number | null;
  readonly cookedCount: number;
  readonly lastCookedAt: string | null;
}

/** How the pantry covers one of a recipe's lines, as the server matched it. */
export interface IngredientMatch {
  readonly ingredientId: string;
  /** The stack matched holds all the cook needs. */
  readonly isAvailable: boolean;
  /** Null when the recipe states no amount. */
  readonly suggestedQuantity: number | null;
  readonly suggestedUnit: IngredientUnit | null;
  /** The stack the server picked; null when the pantry holds none. */
  readonly matchedStackId: string | null;
  /** Other stacks that could serve the line. */
  readonly alternativeStackIds: readonly string[];
}
