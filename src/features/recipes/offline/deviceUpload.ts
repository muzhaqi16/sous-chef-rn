import {
  leftOut,
  sendOf,
  uploadOf,
  type DeviceUploads,
} from '#apollo/deviceUpload/deviceUploads';
import {
  RECIPE_INGREDIENT_TABLE,
  RECIPE_TABLE,
  type RecipeFields,
  type RecipeIngredientFields,
} from '#entities/recipe/recipeRows.generated';
import { SAVED_RECIPE_TABLE } from '#entities/recipe/savedRecipeRows.generated';
import {
  AddRecipeToFavoritesDocument,
  CreateRecipeDocument,
} from '#features/recipes/graphql/recipe.generated';
import {
  RecipeStatus,
  type CreateRecipeInput,
  type RecipeIngredientInput,
} from '#graphql/generated/schemaTypes';

// The item is named by the line's name: the phone's item ids are its own.
const ingredientInputOf = (
  line: RecipeIngredientFields,
): RecipeIngredientInput => ({
  name: line.name,
  quantity: line.quantity && {
    value: line.quantity.value,
    unit: { id: line.quantity.unit.id },
  },
  isOptional: line.isOptional,
  notes: line.notes,
  originalText: line.originalText,
  preparation: line.preparation,
  section: line.section,
  sortOrder: line.sortOrder,
});

function recipeInputOf(
  recipe: RecipeFields,
  lines: readonly RecipeIngredientFields[],
): CreateRecipeInput {
  return {
    id: recipe.id,
    name: recipe.name,
    description: recipe.description,
    notes: recipe.notes,
    tips: recipe.tips,
    tags: recipe.tags,
    // One sent to publish waits for review again, as on the phone.
    status:
      recipe.status === RecipeStatus.Draft
        ? RecipeStatus.Draft
        : RecipeStatus.Published,
    ingredients: lines
      .filter(line => line.recipeId === recipe.id)
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map(ingredientInputOf),
    instructions: [...recipe.instructions]
      .sort((a, b) => a.number - b.number)
      .map(step => ({ text: step.text, section: step.section })),
    timing: {
      prepTimeMinutes: recipe.prepTimeMinutes,
      cookTimeMinutes: recipe.cookTimeMinutes,
      totalTimeMinutes: recipe.totalTimeMinutes,
    },
    metadata: {
      servings: recipe.servings,
      difficulty: recipe.difficulty,
      cuisines: recipe.cuisines,
      recipeCategory: recipe.statedCategory,
    },
    dietary: {
      diets: recipe.diets,
      intolerances: recipe.intolerances,
      healthGoals: recipe.healthGoals,
    },
    nutrition: { caloriesPerServing: recipe.caloriesPerServing },
    attribution: {
      originalAuthor: recipe.originalAuthor,
      sourceName: recipe.sourceName,
      sourceUrl: recipe.sourceUrl,
    },
    media: { videoUrl: recipe.videoUrl },
  };
}

/** Recipes with their ingredients and steps, then the ones saved. */
export const RECIPE_DEVICE_UPLOADS = {
  recipe: uploadOf(RECIPE_TABLE, {
    after: [],
    sends: (recipe, { rowsOf }) => [
      sendOf(CreateRecipeDocument, {
        input: recipeInputOf(recipe, rowsOf(RECIPE_INGREDIENT_TABLE)),
      }),
    ],
    label: recipe => recipe.name,
  }),
  recipe_ingredient: leftOut('Sent inside its recipe’s create'),
  saved_recipe: uploadOf(SAVED_RECIPE_TABLE, {
    after: ['recipe'],
    sends: saved => [
      sendOf(AddRecipeToFavoritesDocument, {
        input: {
          id: saved.id,
          recipeId: saved.recipeId,
          folder: saved.folder,
          notes: saved.notes,
          tags: saved.tags,
        },
      }),
    ],
    needs: saved => [{ table: 'recipe', id: saved.recipeId }],
    label: saved => saved.recipe?.name ?? '',
  }),
  recipe_review: leftOut(
    'Reviews are written on other people’s recipes, which need an account',
  ),
  review_helpful: leftOut(
    'Marks another person’s review, which needs an account',
  ),
  dismissed_recipe: leftOut(
    'Hides a recipe the server suggested, and none is suggested without an account',
  ),
} satisfies DeviceUploads;
