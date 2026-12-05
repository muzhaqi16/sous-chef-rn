import { errorCopy } from '#services/errorService';
import { useTranslation } from '#i18n';
import type { ApolloClient } from '@apollo/client';
import { GetRecipeDocument } from '#features/recipes/graphql/recipe.generated';
import { heldRecipe } from '#entities/recipe/heldRecipes';
import type { RecipeFields } from '#entities/recipe/recipeRows.generated';
import { useIsApiUnavailable } from '#hooks/app/useIsApiUnavailable';
import { RECIPE_INGREDIENTS_PAGE_SIZE } from '#domain/recipeIngredientsPaging';
import { knownEntry } from '#utils/closedEnum';
import {
  Diet,
  ExternalSyncStatus,
  Intolerance,
  RecipeRevisionStatus,
  type RecipeStatus,
} from '#graphql/generated/schemaTypes';
import type { RecipeRowHint } from './useOpenCatalogRecipe';
import {
  useRecipeRows,
  type DisplayIngredient,
  type RecipeSavedDetails,
} from './useRecipeRows';
import type { RecipeNutritionFacts } from '#domain/nutrition';
import type { DataAttributionValue } from '#types/attribution';

/** A recipe as its screens read it: the held row, else the online answer's. */
export type MaterializedRecipe = RecipeFields;

/**
 * How much of a recipe there is to show. A catalog recipe the API has not
 * fetched carries only its name and image: `pending` until a save brings the
 * rest in, `unavailable` when its provider does not have it. Offline, one never
 * opened on this device is `held`: what the row showed.
 */
export type RecipeDetails =
  | 'complete'
  | 'opening'
  | 'pending'
  | 'unavailable'
  | 'held';

const DETAILS_BY_SYNC_STATUS: Record<ExternalSyncStatus, RecipeDetails> = {
  [ExternalSyncStatus.Synced]: 'complete',
  [ExternalSyncStatus.ClientSupplied]: 'complete',
  [ExternalSyncStatus.Pending]: 'pending',
  [ExternalSyncStatus.NotFound]: 'unavailable',
};

export interface RecipeDisplayData {
  title: string;
  image?: string;
  servings?: number;
  readyInMinutes?: number;
  healthScore?: number;
  summary?: string;
  ingredients: DisplayIngredient[];
  instructions?: MaterializedRecipe['instructions'];
  vegetarian?: boolean;
  vegan?: boolean;
  glutenFree?: boolean;
  dairyFree?: boolean;
  sourceName?: string;
  sourceUrl?: string;
  /** The provider's notices, shown beside the recipe; empty for an in-app one. */
  dataAttributions: readonly DataAttributionValue[];
  caloriesPerServing?: number;
  nutrition?: RecipeNutritionFacts | null;
  status?: RecipeStatus;
  /** A moderator's note on the last decision; the author's own recipes only. */
  reviewNote?: string;
  /** The author's edit to a published recipe is waiting for review. */
  hasPendingRevision: boolean;
  /** Why the author's last edit to a published recipe was rejected. */
  revisionRejectionNote?: string;
  publishedAt?: string;
  forkedFromId?: string;
  forkedFromName?: string;
  originalAuthor?: string;
  tips?: string;
  videoUrl?: string;
  tags?: string[];
  details: RecipeDetails;
}

export interface UseRecipeDataParams {
  recipeId: string | undefined;
  /** What the list row showed, shown while a catalog recipe is being opened. */
  hint: RecipeRowHint | undefined;
  /** Localized: why a catalog recipe could not be opened. */
  openFailure: string | null;
}

export interface UseRecipeDataResult {
  displayData: RecipeDisplayData | null;
  loading: boolean;
  /** Localized: why there is no recipe to show. */
  error: string | null;
  backendRecipe: MaterializedRecipe | undefined;
  /** Its lines, as `displayData` shows them. */
  lines: DisplayIngredient[];
  /** The device has part of the list: a recipe over the ingredient limit. */
  linesUnread: boolean;
  /** The person's save, from the device. */
  savedDetails: RecipeSavedDetails;
  /** Settles when the recipe has been read again, so a pull can wait on it. */
  refetch: () => Promise<unknown>;
}

const nameKey = (name: string) =>
  name.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

/**
 * The author, unless it only names the recipe's source: a catalog recipe's
 * credit is usually its publisher, which the source line credits with a link.
 */
function authorBesidesSource(author: string | null, source: string | null) {
  if (!author) return undefined;
  const authorKey = nameKey(author);
  const sourceKey = nameKey(source ?? '');
  const repeatsSource =
    !!authorKey &&
    !!sourceKey &&
    (authorKey.includes(sourceKey) || sourceKey.includes(authorKey));
  return repeatsSource ? undefined : author;
}

function buildDisplayData(
  recipe: MaterializedRecipe,
  ingredients: DisplayIngredient[],
): RecipeDisplayData {
  const syncStatus = recipe.sourceMapping?.syncStatus;
  return {
    title: recipe.name,
    image: recipe.imageUrl ?? undefined,
    servings: recipe.servings,
    readyInMinutes: recipe.totalTimeMinutes ?? undefined,
    healthScore: recipe.healthScore ?? undefined,
    summary: recipe.description ?? undefined,
    ingredients,
    instructions: recipe.instructions,
    vegetarian: recipe.diets.includes(Diet.Vegetarian),
    vegan: recipe.diets.includes(Diet.Vegan),
    glutenFree: recipe.diets.includes(Diet.GlutenFree),
    dairyFree: recipe.freeOf.includes(Intolerance.Dairy),
    sourceName: recipe.source ?? undefined,
    sourceUrl: recipe.sourceUrl ?? undefined,
    dataAttributions: recipe.dataAttributions,
    caloriesPerServing: recipe.caloriesPerServing ?? undefined,
    nutrition: recipe.nutritionPerServing ?? null,
    status: recipe.status,
    reviewNote: recipe.reviewNote ?? undefined,
    hasPendingRevision: !!recipe.pendingRevision,
    revisionRejectionNote:
      recipe.latestRevision?.status === RecipeRevisionStatus.Rejected
        ? recipe.latestRevision.reviewNote ?? undefined
        : undefined,
    publishedAt: recipe.publishedAt ?? undefined,
    forkedFromId: recipe.forkedFromId ?? undefined,
    forkedFromName: recipe.forkedFrom?.name ?? undefined,
    originalAuthor: authorBesidesSource(recipe.originalAuthor, recipe.source),
    tips: recipe.tips ?? undefined,
    videoUrl: recipe.videoUrl ?? undefined,
    tags: recipe.tags,
    // A status newer than this build shows what the recipe carries.
    details: syncStatus
      ? knownEntry(DETAILS_BY_SYNC_STATUS, syncStatus) ?? 'complete'
      : 'complete',
  };
}

/**
 * Holds a recipe no held scope reaches as this hook reads it online, for a
 * screen opened offline; a held one is on the device already.
 */
export const warmRecipe = async (
  client: ApolloClient,
  id: string,
): Promise<void> => {
  if (heldRecipe(id)) return;
  await client.query({
    query: GetRecipeDocument,
    variables: { id, ingredientsFirst: RECIPE_INGREDIENTS_PAGE_SIZE },
    fetchPolicy: 'cache-first',
    errorPolicy: 'none',
  });
};

/**
 * The recipe the screen shows, row first (`useRecipeRows`). A catalog recipe
 * still being opened shows the row's name and image until its id arrives.
 */
export function useRecipeData({
  recipeId,
  hint,
  openFailure,
}: UseRecipeDataParams): UseRecipeDataResult {
  const { t } = useTranslation();
  const {
    recipe,
    listed,
    lines,
    linesUnread,
    savedDetails,
    loading,
    error,
    refetch,
  } = useRecipeRows(recipeId);
  const backendRecipe = recipe ?? undefined;

  const opening = !recipeId && !!hint && !openFailure;

  const row = listed
    ? { name: listed.name, image: listed.imageUrl }
    : { name: hint?.name, image: hint?.imageUrl };
  // Offline, one the device does not hold shows what its row showed.
  const offlineRowName =
    useIsApiUnavailable() && recipe === undefined && !opening
      ? row.name
      : undefined;

  const displayData: RecipeDisplayData | null = backendRecipe
    ? buildDisplayData(backendRecipe, lines)
    : opening && hint.name
    ? {
        title: hint.name,
        image: hint.imageUrl,
        ingredients: [],
        dataAttributions: [],
        hasPendingRevision: false,
        details: 'opening',
      }
    : offlineRowName
    ? {
        title: offlineRowName,
        image: row.image ?? undefined,
        ingredients: [],
        dataAttributions: [],
        hasPendingRevision: false,
        details: 'held',
      }
    : null;

  const resolveError = () => {
    if (backendRecipe || offlineRowName) return null;
    if (openFailure) return openFailure;
    // Deleted here or by the server: its scope is held, and the row gone.
    if (recipe === null) return t('recipes.recipeNotFound');
    if (error) return errorCopy(error, t, t('recipes.loadFailed'));
    if (!recipeId && !hint) return t('recipes.recipeNotFound');
    return null;
  };

  return {
    displayData,
    loading: opening || loading,
    error: resolveError(),
    backendRecipe,
    lines,
    linesUnread,
    savedDetails,
    refetch,
  };
}
