import type { CatalogSource } from '#domain/catalogRecipes';

/** What a row shows of a recipe, which the detail shows until it has the rest. */
export interface RecipeRowHint {
  name?: string;
  imageUrl?: string;
}

/** A catalog recipe as a search row shows it, before the API has it. */
export interface CatalogRecipeHint extends RecipeRowHint {
  provider: CatalogSource;
  externalId: string;
}

/** What a recipe's page is opened with. */
export type OpenedRecipe = {
  recipeId?: string;
  /** What the row showed, for a recipe the device does not hold. */
  row?: RecipeRowHint;
  /** A catalog recipe the page opens itself, shown as the row was. */
  catalog?: CatalogRecipeHint;
};

/** What pressing a card opens: a recipe the API holds, or a catalog one. */
export type RecipeTarget =
  | { recipeId: string; row?: RecipeRowHint }
  | { catalog: CatalogRecipeHint };
