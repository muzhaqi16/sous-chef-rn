import { catalogKey, type CatalogSource } from '#domain/catalogRecipes';
import type { Diet, Intolerance } from '#domain/diet';
import type { Recipe, RecipeSummary } from '#entities/recipe/domain/recipe';

/** The diets a recipe's card tags it with. */
export type RecipeDiets = Pick<
  Recipe,
  'isVegetarian' | 'isVegan' | 'isGlutenFree' | 'isDairyFree'
>;

/** The tags of a recipe that keeps `diets` and leaves out `freeOf`. */
export const dietFlags = (
  diets: readonly Diet[],
  freeOf: readonly Intolerance[],
): RecipeDiets => ({
  isVegetarian: diets.includes('VEGETARIAN'),
  isVegan: diets.includes('VEGAN'),
  isGlutenFree: diets.includes('GLUTEN_FREE'),
  isDairyFree: freeOf.includes('DAIRY'),
});

/** A recipe the API holds, as a search lists it. */
export type FoundRecipe = RecipeSummary & RecipeDiets;

/** A catalog recipe the API does not hold yet, opened by its provider's id. */
export interface CatalogRecipe {
  readonly provider: CatalogSource;
  readonly providerRecipeId: string;
  readonly name: string;
  readonly imageUrl: string | null;
  readonly servings: number;
  readonly totalTimeMinutes: number | null;
  /** How many people liked it where it comes from. */
  readonly likes: number | null;
}

/** A catalog recipe a search found, with the diets it keeps. */
export type FoundCatalogRecipe = CatalogRecipe & RecipeDiets;

/** A catalog recipe that uses some of the ingredients asked about. */
export interface CatalogMatch {
  readonly recipe: CatalogRecipe;
  readonly usedIngredientCount: number;
  readonly missedIngredientCount: number;
}

/** The server's suggestion from what the household holds. */
export interface RecipeSuggestion {
  readonly recipe: RecipeSummary;
  /** The share of its ingredients the pantries hold, 0–100. */
  readonly coverage: number;
  /** What is left to buy, pantry basics aside. */
  readonly missingIngredientCount: number;
  /** How many of its ingredients the pantries hold. */
  readonly usedIngredientCount: number;
  /** The item the first of them names; null when it names none. */
  readonly firstUsedItemName: string | null;
  /** The stock about to expire that it uses, as the pantry's rows name it. */
  readonly expiringItemNames: readonly string[];
  /** The mean of its reviews, 1 to 5; null with none. */
  readonly averageRating: number | null;
  /** How many liked it in the catalog it comes from; null where it states none. */
  readonly likes: number | null;
}

/**
 * A search result or suggestion as it is kept, with no copy written: the list
 * writes its copy when it renders, in the language it is shown in.
 */
export type RecipeResult =
  | { readonly source: 'recipe'; readonly recipe: FoundRecipe }
  | { readonly source: 'catalog'; readonly hit: FoundCatalogRecipe }
  /** What the pantry, or the ingredients picked, can make. */
  | { readonly source: 'pantry'; readonly match: CatalogMatch }
  /** An idea for an empty pantry. */
  | { readonly source: 'random'; readonly hit: CatalogRecipe }
  | { readonly source: 'suggestion'; readonly suggestion: RecipeSuggestion };

/** What a text search lists: a recipe the API holds, or a catalog one. */
export type FoundResult = Extract<
  RecipeResult,
  { source: 'recipe' | 'catalog' }
>;

/** A result's list key: one per recipe, whichever source listed it. */
export function resultKey(result: RecipeResult): string {
  switch (result.source) {
    case 'recipe':
      return `recipe-${result.recipe.id}`;
    case 'suggestion':
      return `recipe-${result.suggestion.recipe.id}`;
    case 'catalog':
    case 'random':
      return catalogKey(result.hit);
    case 'pantry':
      return catalogKey(result.match.recipe);
  }
}

/** The person's diets and intolerances, which discovery screens ideas by. */
export interface DiscoveryDiet {
  readonly diets: readonly Diet[];
  readonly intolerances: readonly Intolerance[];
}

/** A recipe a notification recommends, as it was recommended. */
export interface Recommendation {
  readonly recipeId: string;
  readonly name: string;
  /** Its coverage when it was recommended, 0–100. */
  readonly matchPercentage: number;
}

/** A recommended recipe as it is now. */
export interface RecommendedRecipeReading {
  /** Undefined until read, or when the read failed. */
  readonly recipe: RecipeSummary | undefined;
  /** Deleted or unpublished since, or removed on this device. */
  readonly gone: boolean;
}
