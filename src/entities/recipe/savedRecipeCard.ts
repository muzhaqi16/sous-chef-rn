import type { RecipeCard } from './domain/recipe';
import type { RecipeFields } from './recipeRows.generated';
import type { SavedRecipeFields } from './savedRecipeRows.generated';

/** What a save's row copies of its recipe. */
export type SavedRecipeCopy = NonNullable<SavedRecipeFields['recipe']>;

/** What a card shows of a saved recipe (the meal plan's add sheet lists them). */
export type SavedRecipeCard = RecipeCard;

/** A recipe's card, as a save copies it. */
export const savedCardOf = (recipe: RecipeFields): SavedRecipeCopy => ({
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
