import {
  leftOut,
  NOTHING_SENT,
  sendOf,
  sentInside,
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
  UpdateFavoriteRecipeDocument,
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
    kindKey: 'recipe',
    leavesOut: {
      averageRating: 'The server works it out',
      catalogScore: 'The server works it out',
      healthScore: 'The server works it out',
      likes: 'The server works it out',
      nutritionPerServing:
        'Its calories are sent, and the server works out the rest',
      rating1Count: 'The server works it out',
      rating2Count: 'The server works it out',
      rating3Count: 'The server works it out',
      rating4Count: 'The server works it out',
      rating5Count: 'The server works it out',
      totalReviews: 'The server works it out',
      createdBy: 'It is the account’s',
      dataAttributions: 'The server credits its sources',
      isExternal: 'The phone makes none',
      sourceMapping: 'The phone makes none',
      forkedFrom: 'No create states it',
      forkedFromId: 'No create states it',
      imageUrl: 'A photo needs an account',
      'instructions.number': 'Their order states it',
      latestRevision: 'A review needs an account',
      pendingRevision: 'A review needs an account',
      publishedAt: 'A review needs an account',
      reviewNote: 'A review needs an account',
    },
    after: [],
    sends: (recipe, { rowsOf }) => ({
      create: sendOf(CreateRecipeDocument, {
        input: recipeInputOf(recipe, rowsOf(RECIPE_INGREDIENT_TABLE)),
      }),
      details: [],
    }),
    label: recipe => recipe.name,
  }),
  recipe_ingredient: sentInside(RECIPE_INGREDIENT_TABLE, 'recipe', {
    id: 'The server names it',
    imageUrl: 'A photo needs an account',
    item: 'The line’s name states it: the phone’s item ids are its own',
  }),
  saved_recipe: uploadOf(SAVED_RECIPE_TABLE, {
    kindKey: 'saved_recipe',
    leavesOut: {
      cookedCount: 'No input states it',
      lastCookedAt: 'No input states it',
      recipe: 'recipeId states it',
    },
    after: ['recipe'],
    sends: (saved, { rowsOf }) => {
      // The save of a recipe the person deleted shows nowhere on the phone.
      if (!rowsOf(RECIPE_TABLE).some(({ id }) => id === saved.recipeId)) {
        return NOTHING_SENT;
      }
      return {
        create: sendOf(AddRecipeToFavoritesDocument, {
          input: {
            id: saved.id,
            recipeId: saved.recipeId,
            folder: saved.folder,
            notes: saved.notes,
            tags: saved.tags,
          },
        }),
        details:
          saved.personalRating === null
            ? []
            : [
                sendOf(UpdateFavoriteRecipeDocument, {
                  input: {
                    recipeId: saved.recipeId,
                    personalRating: saved.personalRating,
                  },
                }),
              ],
      };
    },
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
