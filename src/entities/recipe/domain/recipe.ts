import type { Diet, Intolerance } from '#domain/diet';
import type { RecipeNutritionFacts } from '#domain/nutrition';
import type { Money } from '#domain/money';
import type { Unit } from '#entities/unit/domain/unit';
import type { DataAttributionValue } from '#domain/attribution';
import type { RecipeCategory } from './recipeCategories';

/**
 * Who can see a recipe: until it is published, its author, a moderator and the
 * members of a home whose meal plan or template names it; then everyone.
 */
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
  /** The heading it falls under ("Sauce"); null for none. */
  readonly section: string | null;
}

/** A unit an ingredient's amount is in, with what its label reads. */
export type IngredientUnit = Pick<Unit, 'id' | 'name' | 'symbol'>;

/** A recipe as its screens read it. */
export interface Recipe {
  readonly id: string;
  readonly name: string;
  readonly description: string | null;
  readonly imageUrl: string | null;
  readonly servings: number;
  readonly prepTimeMinutes: number | null;
  readonly cookTimeMinutes: number | null;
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
  readonly sourceName: string | null;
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

/** A recipe by its name, photo, servings and time: what names it where it is planned or suggested. */
export type RecipeSummary = Pick<
  Recipe,
  'id' | 'name' | 'imageUrl' | 'servings' | 'totalTimeMinutes'
>;

/** A recipe where it is planned, as the device can name it now. */
export interface RecipeSummaryReading {
  /** Its held row, else the copy a pick or an online read left; null with neither. */
  readonly recipe: RecipeSummary | null;
  /** The device removed it: it names nothing. */
  readonly gone: boolean;
}

/** What a recipe's card shows, and a search over cards matches. */
export type RecipeCard = Pick<
  Recipe,
  | 'id'
  | 'name'
  | 'description'
  | 'imageUrl'
  | 'servings'
  | 'prepTimeMinutes'
  | 'cookTimeMinutes'
  | 'totalTimeMinutes'
>;

/** One of a recipe's lines, with what only the server works out for it. */
export interface RecipeIngredient {
  readonly id: string;
  readonly name: string;
  /** Null when the recipe states no amount ("salt, to taste"). */
  readonly quantity: number | null;
  readonly unit: IngredientUnit | null;
  readonly isOptional: boolean;
  /** Salt, oil and the like, which a cook is taken to have. */
  readonly isBasic: boolean;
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
    readonly unit: Pick<IngredientUnit, 'id' | 'symbol'>;
  } | null;
}

/** The unit an ingredient's amount shows in: the reader's own, else as written. */
export const shownUnitOf = ({
  convertedQuantity,
  unit,
}: Pick<RecipeIngredient, 'convertedQuantity' | 'unit'>) =>
  convertedQuantity ? convertedQuantity.unit : unit;

/** A recipe's lines, as a list made from a plan adds them. */
export type RecipeLines = Pick<Recipe, 'id' | 'name' | 'servings'> & {
  readonly lines: readonly Pick<
    RecipeIngredient,
    'id' | 'name' | 'quantity' | 'unit' | 'isOptional' | 'isBasic' | 'item'
  >[];
};

/** The person's save of a recipe, and what they filed with it. */
export interface SavedRecipe {
  readonly id: string;
  readonly recipeId: string;
  readonly folder: string | null;
  readonly tags: readonly string[];
  readonly notes: string | null;
  readonly personalRating: number | null;
  readonly cookedCount: number;
  readonly lastCookedAt: string | null;
}

/**
 * A save as the Saved list shows it, with its recipe's card: the held
 * recipe's, else the copy the save carries; null once it is unpublished.
 */
export interface SavedRecipeListing extends SavedRecipe {
  readonly recipe: RecipeCard | null;
}

/** A recipe's line, as choosing what to cook reads it. */
export interface DishLine {
  readonly isOptional: boolean;
  /** The catalog item it names; null for a line matched to none. */
  readonly item: {
    readonly id: string;
    /** The foods it is a kind of, nearest first: chicken for a chicken thigh. */
    readonly broaderFoodIds: readonly string[];
    readonly isMeatOrFish: boolean;
  } | null;
}

/** A saved recipe's line, which the device matches to the pantry itself. */
export type SavedDishLine = DishLine & Pick<RecipeIngredient, 'isBasic'>;

/** A saved recipe with what choosing one to cook weighs. */
export interface SavedDish
  extends Pick<SavedRecipe, 'personalRating' | 'cookedCount' | 'lastCookedAt'> {
  readonly recipe: RecipeSummary;
  /** Null when nobody stated what kind of dish it is. */
  readonly category: RecipeCategory | null;
  /** The diets it states it keeps, and what it is flagged for. */
  readonly diets: readonly Diet[];
  readonly intolerances: readonly Intolerance[];
  /** The catalog's score, 0 to 100, and its likes; null where it states none. */
  readonly catalogScore: number | null;
  readonly likes: number | null;
  readonly averageRating: number | null;
  readonly totalReviews: number;
  /** The stars the person gave it in their review. */
  readonly ownReviewRating: number | null;
  /** In the recipe's order. */
  readonly lines: readonly SavedDishLine[];
}

/** Who wrote a review. */
export interface ReviewAuthor {
  readonly id: string;
  /** Null when they share no name with the reader. */
  readonly name: string | null;
  readonly avatarUrl: string | null;
}

/** A review of a recipe. */
export interface RecipeReview {
  readonly id: string;
  /** 1 to 5 stars. */
  readonly rating: number;
  readonly comment: string | null;
  /** How many people voted it helpful. */
  readonly helpfulCount: number;
  /** Its author logged cooking the recipe. */
  readonly isVerified: boolean;
  readonly createdAt: string;
  /** Null once its author deleted their account: it still counts toward the rating. */
  readonly author: ReviewAuthor | null;
}

/** What an edit changes of the person's own review. */
export interface ReviewChanges {
  readonly rating?: number;
  /** Null removes the comment. */
  readonly comment?: string | null;
}
