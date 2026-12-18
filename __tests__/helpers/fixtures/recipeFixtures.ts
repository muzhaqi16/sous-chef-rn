import {
  Difficulty,
  RecipeCategory,
  RecipeStatus,
  SyncScopeKind,
} from '#graphql/generated/schemaTypes';
import {
  RECIPE_REVIEW_TABLE,
  type RecipeIngredientRow,
  type RecipeReviewRow,
  type RecipeRow,
} from '#entities/recipe/recipeRows.generated';
import {
  REVIEW_HELPFUL_TABLE,
  SAVED_RECIPE_TABLE,
  type SavedRecipeRow,
} from '#entities/recipe/savedRecipeRows.generated';
import type { MockDataFor } from '../apolloMockProvider';
import type { GetRecipeDocument } from '#features/recipes/graphql/recipe.generated';
import { holdScopes, landListRows } from '../listRowSeed';

const ANA = {
  __typename: 'User',
  id: 'author-1',
  displayName: 'Ana',
  profile: null,
} as const;

/**
 * A recipe row as its scope's feed lands it: Ana's draft, in the app, with no
 * optional field set, unless stated.
 */
export const recipeRow = (overrides: Partial<RecipeRow> = {}): RecipeRow => ({
  id: 'recipe-1',
  version: 1,
  name: 'Recipe',
  description: null,
  imageUrl: null,
  status: RecipeStatus.Draft,
  publishedAt: null,
  statedCategory: RecipeCategory.MainCourse,
  catalogScore: null,
  likes: null,
  cuisines: [],
  diets: [],
  difficulty: Difficulty.Easy,
  freeOf: [],
  healthGoals: [],
  healthScore: null,
  intolerances: [],
  isExternal: false,
  servings: 4,
  prepTimeMinutes: null,
  cookTimeMinutes: null,
  totalTimeMinutes: null,
  caloriesPerServing: null,
  nutritionPerServing: null,
  instructions: [],
  notes: null,
  tips: null,
  tags: [],
  videoUrl: null,
  sourceName: null,
  sourceUrl: null,
  originalAuthor: null,
  dataAttributions: [],
  sourceMapping: null,
  forkedFromId: null,
  forkedFrom: null,
  createdBy: ANA,
  createdById: ANA.id,
  averageRating: null,
  totalReviews: 0,
  rating1Count: 0,
  rating2Count: 0,
  rating3Count: 0,
  rating4Count: 0,
  rating5Count: 0,
  reviewNote: null,
  latestRevision: null,
  pendingRevision: null,
  ...overrides,
});

/** A recipe's line as its scope lands it: unlinked and unitless unless stated. */
export const recipeLineRow = (
  overrides: Pick<RecipeIngredientRow, 'id' | 'name'> &
    Partial<RecipeIngredientRow>,
): RecipeIngredientRow => ({
  recipeId: 'recipe-1',
  quantity: null,
  originalText: null,
  imageUrl: null,
  item: null,
  preparation: null,
  section: null,
  notes: null,
  isOptional: false,
  sortOrder: 0,
  ...overrides,
});

/**
 * Recipes and their lines land in the replica the suite opened, and the feed
 * has read every recipe the person reaches: these are the whole of them.
 */
export function landRecipes(
  recipes: readonly RecipeRow[],
  lines: readonly RecipeIngredientRow[] = [],
): void {
  landListRows([
    ...recipes.map(row => ({ table: 'recipe', row: { ...row } })),
    ...lines.map(row => ({ table: 'recipe_ingredient', row: { ...row } })),
  ]);
  holdScopes(
    SyncScopeKind.Recipe,
    recipes.map(recipe => recipe.id),
  );
}

/**
 * A review of recipe-1 as its scope lands it: Ana's four stars, unvoted, with
 * no comment, unless stated.
 */
export const recipeReviewRow = (
  overrides: Pick<RecipeReviewRow, 'id'> & Partial<RecipeReviewRow>,
): RecipeReviewRow => ({
  recipeId: 'recipe-1',
  version: 1,
  userId: ANA.id,
  user: ANA,
  rating: 4,
  comment: null,
  helpful: 0,
  isVerifiedCook: false,
  createdAt: '2026-11-01T10:00:00.000Z',
  updatedAt: '2026-11-01T10:00:00.000Z',
  ...overrides,
});

/**
 * Reviews land in the replica the suite opened, beside their recipes, and the
 * person's helpful votes on the ones `voted` names.
 */
export function landReviews(
  reviews: readonly RecipeReviewRow[],
  voted: readonly string[] = [],
): void {
  landListRows([
    ...reviews.map(row => ({
      table: RECIPE_REVIEW_TABLE.name,
      row: { ...row },
    })),
    ...voted.map(reviewId => ({
      table: REVIEW_HELPFUL_TABLE.name,
      row: { id: `user:user-1:${reviewId}`, reviewId, isHelpful: true },
    })),
  ]);
}

/**
 * The person's save of a recipe as the account's feed lands it: filed in
 * Favorites, never cooked, carrying a card of the recipe, unless stated.
 */
export const savedRow = (
  overrides: Partial<SavedRecipeRow> = {},
): SavedRecipeRow => {
  const recipeId = overrides.recipeId ?? 'recipe-1';
  return {
    id: `saved-${recipeId}`,
    recipeId,
    folder: 'Favorites',
    tags: [],
    notes: null,
    personalRating: null,
    cookedCount: 0,
    lastCookedAt: null,
    createdAt: '2026-11-01T10:00:00.000Z',
    updatedAt: '2026-11-01T10:00:00.000Z',
    recipe: {
      __typename: 'Recipe',
      id: recipeId,
      version: 1,
      name: 'Recipe',
      description: null,
      imageUrl: null,
      servings: 4,
      prepTimeMinutes: null,
      cookTimeMinutes: null,
      totalTimeMinutes: null,
    },
    ...overrides,
  };
};

/**
 * The person's saves land in the replica the suite opened, and the feed has
 * read the account: these are all of them.
 */
export function landSaves(saves: readonly SavedRecipeRow[]): void {
  landListRows(
    saves.map(row => ({ table: SAVED_RECIPE_TABLE.name, row: { ...row } })),
  );
  holdScopes(SyncScopeKind.User, ['user-1']);
}

type RecipeRead = NonNullable<MockDataFor<typeof GetRecipeDocument>['recipe']>;
type RecipeReadIngredient = NonNullable<
  NonNullable<
    NonNullable<
      NonNullable<RecipeRead['ingredientsConnection']>['edges']
    >[number]
  >['node']
>;

/** A line of a recipe as its detail screen reads it: plain, unless stated. */
export const recipeIngredientRead = (
  id: string,
  name: string,
  overrides: RecipeReadIngredient = {},
): RecipeReadIngredient => ({
  __typename: 'RecipeIngredient',
  id,
  name,
  quantity: {
    __typename: 'Quantity',
    value: 1,
    unit: { __typename: 'Unit', id: 'unit-pc' },
  },
  originalText: name,
  estimatedTotal: null,
  item: null,
  convertedQuantity: null,
  imageUrl: null,
  isOptional: false,
  notes: null,
  preparation: null,
  sortOrder: 0,
  section: null,
  ...overrides,
});

/**
 * A recipe as its detail screen reads it (`GetRecipe`): Ana's, complete, in
 * the app and unrated, unless stated. Every flag is stated, since
 * completion would fill one with `true`.
 */
export const recipeRead = ({
  ingredients = [],
  ...overrides
}: Omit<RecipeRead, 'ingredientsConnection'> & {
  ingredients?: RecipeReadIngredient[];
} = {}): RecipeRead => ({
  __typename: 'Recipe',
  id: 'recipe-1',
  version: 1,
  name: 'Lasagna',
  description: null,
  imageUrl: null,
  servings: 4,
  totalTimeMinutes: 45,
  caloriesPerServing: null,
  nutritionPerServing: null,
  status: RecipeStatus.Published,
  publishedAt: null,
  reviewNote: null,
  pendingRevision: null,
  latestRevision: null,
  forkedFromId: null,
  forkedFrom: null,
  originalAuthor: null,
  tips: null,
  videoUrl: null,
  tags: [],
  sourceName: null,
  sourceUrl: null,
  dataAttributions: [],
  instructions: [],
  isExternal: false,
  sourceMapping: null,
  healthScore: null,
  diets: [],
  freeOf: [],
  averageRating: null,
  totalReviews: 0,
  rating1Count: 0,
  rating2Count: 0,
  rating3Count: 0,
  rating4Count: 0,
  rating5Count: 0,
  createdBy: ANA,
  ingredientsConnection: {
    __typename: 'RecipeIngredientConnection',
    edges: ingredients.map(node => ({
      __typename: 'RecipeIngredientEdge',
      node,
    })),
    pageInfo: { __typename: 'PageInfo', hasNextPage: false, endCursor: null },
    totalCount: ingredients.length,
  },
  ...overrides,
});
