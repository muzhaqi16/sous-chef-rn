import type { CatalogSource } from '#domain/catalogRecipes';
import type { Diet, Intolerance } from '#domain/diet';
import type { RecipeSummary } from '#entities/recipe/domain/recipe';
import {
  dietFlags,
  type CatalogMatch,
  type CatalogRecipe,
  type FoundCatalogRecipe,
  type FoundRecipe,
} from '#features/recipes/domain/discovery';
import type {
  Diet as ApiDiet,
  ExternalSource,
  Intolerance as ApiIntolerance,
} from '#graphql/generated/schemaTypes';

/**
 * Each source as the app names it. Every source either side names is listed,
 * so one the API adds or drops, or the app's union misses, fails typecheck.
 */
const APP_SOURCES = {
  ALDI: 'ALDI',
  ALLRECIPES: 'ALLRECIPES',
  BARCODE_LOOKUP: 'BARCODE_LOOKUP',
  EDAMAM: 'EDAMAM',
  GIANT_EAGLE: 'GIANT_EAGLE',
  KROGER: 'KROGER',
  OPENFOODFACTS: 'OPENFOODFACTS',
  OPENSTREETMAP: 'OPENSTREETMAP',
  RECEIPT: 'RECEIPT',
  SPOONACULAR: 'SPOONACULAR',
  TASTY: 'TASTY',
  TRADER_JOES: 'TRADER_JOES',
  USDA: 'USDA',
  USER_CREATED: 'USER_CREATED',
  WEBSITE: 'WEBSITE',
  WHOLE_FOODS: 'WHOLE_FOODS',
} satisfies Record<ExternalSource, CatalogSource> &
  Record<CatalogSource, ExternalSource>;

// The API's diets come in through `dietFlags`, which takes the app's: a diet
// the API adds fails there, and one it drops fails these.
export const apiDiets = (diets: readonly Diet[]): ApiDiet[] => [...diets];

export const apiIntolerances = (
  intolerances: readonly Intolerance[],
): ApiIntolerance[] => [...intolerances];

interface CatalogHitAnswer {
  provider: ExternalSource;
  providerRecipeId: string;
  name: string;
  imageUrl: string | null;
  servings: number;
  totalTimeMinutes: number | null;
  likes: number | null;
}

interface DietsAnswer {
  diets: readonly ApiDiet[];
  freeOf: readonly ApiIntolerance[];
}

export const toCatalogRecipe = (hit: CatalogHitAnswer): CatalogRecipe => ({
  provider: APP_SOURCES[hit.provider],
  providerRecipeId: hit.providerRecipeId,
  name: hit.name,
  imageUrl: hit.imageUrl,
  servings: hit.servings,
  totalTimeMinutes: hit.totalTimeMinutes,
  likes: hit.likes,
});

export const toFoundCatalogRecipe = (
  hit: CatalogHitAnswer & DietsAnswer,
): FoundCatalogRecipe => ({
  ...toCatalogRecipe(hit),
  ...dietFlags(hit.diets, hit.freeOf),
});

export const toCatalogMatch = (match: {
  usedIngredientCount: number;
  missedIngredientCount: number;
  recipe: CatalogHitAnswer;
}): CatalogMatch => ({
  recipe: toCatalogRecipe(match.recipe),
  usedIngredientCount: match.usedIngredientCount,
  missedIngredientCount: match.missedIngredientCount,
});

/** A recipe's summary alone, from its row or an answer that states more. */
export const toRecipeSummary = ({
  id,
  name,
  imageUrl,
  servings,
  totalTimeMinutes,
}: RecipeSummary): RecipeSummary => ({
  id,
  name,
  imageUrl,
  servings,
  totalTimeMinutes,
});

/** A recipe the API holds, from its row or an answer. */
export const toFoundRecipe = (
  recipe: RecipeSummary & DietsAnswer,
): FoundRecipe => ({
  ...toRecipeSummary(recipe),
  ...dietFlags(recipe.diets, recipe.freeOf),
});
