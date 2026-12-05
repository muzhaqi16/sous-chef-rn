import type { RecipeFields } from './recipeRows.generated';
import type { SavedRecipeFields } from './savedRecipeRows.generated';

/** What a save shows of its recipe, as the save's row carries a copy of it. */
export type SavedRecipeCard = NonNullable<SavedRecipeFields['recipe']>;

/** A recipe's card, as a save copies it. */
export const savedCardOf = (recipe: RecipeFields): SavedRecipeCard => ({
  __typename: 'Recipe',
  id: recipe.id,
  version: recipe.version,
  name: recipe.name,
  description: recipe.description,
  imageUrl: recipe.imageUrl,
  servings: recipe.servings,
  prepTimeMinutes: recipe.prepTimeMinutes,
  cookTimeMinutes: recipe.cookTimeMinutes,
  totalTimeMinutes: recipe.totalTimeMinutes,
});
