import { errorCopy } from '#services/errorService';
import { useTranslation } from '#i18n';
import type {
  CatalogFetchStatus,
  Recipe,
  RecipeIngredient,
  RecipeStatus,
  RecipeStep,
  SavedRecipe,
} from '#entities/recipe/domain/recipe';
import { useRecipeRead } from '#features/recipes/offline/recipeData';
import { useIsApiUnavailable } from '#store/useAppStore';
import { knownEntry } from '#utils/closedEnum';
import { shownTags } from '#features/recipes/domain/recipeTags';
import type { RecipeRowHint } from '#features/recipes/domain/recipeTarget';
import { nameKey } from '#domain/nameKey';
import type { RecipeNutritionFacts } from '#domain/nutrition';
import type { DataAttributionValue } from '#types/attribution';
import type { RefreshOutcome } from '#utils/refreshOutcome';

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

const DETAILS_BY_FETCH: Record<CatalogFetchStatus, RecipeDetails> = {
  SYNCED: 'complete',
  CLIENT_SUPPLIED: 'complete',
  PENDING: 'pending',
  NOT_FOUND: 'unavailable',
};

export interface RecipeDisplayData {
  title: string;
  image?: string;
  servings?: number;
  readyInMinutes?: number;
  healthScore?: number;
  summary?: string;
  ingredients: RecipeIngredient[];
  instructions?: readonly RecipeStep[];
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
  forkedFromName?: string;
  originalAuthor?: string;
  tips?: string;
  videoUrl?: string;
  tags?: readonly string[];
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
  backendRecipe: Recipe | undefined;
  /** Its lines, as `displayData` shows them. */
  lines: RecipeIngredient[];
  /** The device has part of the list: a recipe over the ingredient limit. */
  linesUnread: boolean;
  /** The person's save, from the device. */
  savedDetails: SavedRecipe | null;
  /** Settles when the recipe has been read again, so a pull can wait on it. */
  refetch: () => Promise<RefreshOutcome | null>;
}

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
  recipe: Recipe,
  ingredients: RecipeIngredient[],
): RecipeDisplayData {
  return {
    title: recipe.name,
    image: recipe.imageUrl ?? undefined,
    servings: recipe.servings,
    readyInMinutes: recipe.totalTimeMinutes ?? undefined,
    healthScore: recipe.healthScore ?? undefined,
    summary: recipe.description ?? undefined,
    ingredients,
    instructions: recipe.instructions,
    vegetarian: recipe.isVegetarian,
    vegan: recipe.isVegan,
    glutenFree: recipe.isGlutenFree,
    dairyFree: recipe.isDairyFree,
    sourceName: recipe.sourceName ?? undefined,
    sourceUrl: recipe.sourceUrl ?? undefined,
    dataAttributions: recipe.dataAttributions,
    caloriesPerServing: recipe.caloriesPerServing ?? undefined,
    nutrition: recipe.nutritionPerServing,
    status: recipe.status,
    reviewNote: recipe.reviewNote ?? undefined,
    hasPendingRevision: recipe.hasPendingRevision,
    revisionRejectionNote:
      recipe.latestRevision?.status === 'REJECTED'
        ? recipe.latestRevision.reviewNote ?? undefined
        : undefined,
    forkedFromName: recipe.forkedFromName ?? undefined,
    originalAuthor: authorBesidesSource(
      recipe.originalAuthor,
      recipe.sourceName,
    ),
    tips: recipe.tips ?? undefined,
    videoUrl: recipe.videoUrl ?? undefined,
    tags: shownTags(recipe.tags, recipe.sourceUrl),
    // A status newer than this build shows what the recipe carries.
    details: recipe.catalogFetch
      ? knownEntry(DETAILS_BY_FETCH, recipe.catalogFetch) ?? 'complete'
      : 'complete',
  };
}

/**
 * The recipe the screen shows, row first (`useRecipeRead`). A catalog recipe
 * still being opened shows the row's name and image until its id arrives.
 */
export function useRecipeData({
  recipeId,
  hint,
  openFailure,
}: UseRecipeDataParams): UseRecipeDataResult {
  const { t } = useTranslation('recipes');
  const {
    recipe,
    listed,
    lines,
    linesUnread,
    saved: savedDetails,
    loading,
    error,
    refetch,
  } = useRecipeRead(recipeId);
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
