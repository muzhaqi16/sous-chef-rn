import { useRoute } from '@react-navigation/native';
import { useNavigationIntents } from '#platform/screen';
import { usePullToRefresh } from '#hooks/app/usePullToRefresh';
import { toastService } from '#services/toastService';
import { sleep } from '#utils/backoff';
import { useRecipeData } from '../../hooks/useRecipeData';
import { useRecipeFavoriteState } from '../../hooks/useRecipeFavoriteState';
import { useRecipeSavedMetadata } from '../../hooks/useRecipeSavedMetadata';
import { useRecipeShoppingList } from '../../hooks/useRecipeShoppingList';
import { useRecipeTarget } from '../../hooks/useRecipeTarget';

// A local read settles in tens of milliseconds, too fast for the spinner to
// register as the pull having done anything.
const MIN_REFRESH_MS = 500;

/**
 * Orchestrator that composes the recipe-detail sub-hooks. Each sub-hook owns
 * a narrow concern; this hook just wires them together for the screen.
 */
export function useRecipeDetail() {
  const {
    recipeId: routeRecipeId,
    row,
    catalog,
  } = useRoute('RecipeDetail').params;
  const { goBack } = useNavigationIntents();

  const catalogOpen = useRecipeTarget({ recipeId: routeRecipeId, catalog });
  const { recipeId, catalogHint } = catalogOpen;

  const data = useRecipeData({
    recipeId,
    hint: catalog ?? row,
    // Once a recipe is known, a failed open (a pull's included) leaves it shown.
    openFailure: recipeId ? null : catalogOpen.failure,
  });

  const refetchRecipe = data.refetch;
  // A save of a catalog recipe makes the API fetch what it lacks; the feed
  // brings the recipe once it lands.
  const favorites = useRecipeFavoriteState({
    recipe: data.backendRecipe,
    savedDetails: data.savedDetails,
  });

  // Only an open makes the API fetch a catalog recipe it lacks; a read returns
  // the same stub. So a pull opens again until the recipe is complete.
  const details = data.displayData?.details;
  const awaitsFetch = details === 'pending' || details === 'unavailable';
  const openAgain = async () => {
    const failure = await catalogOpen.reopen();
    // With no recipe to show, the screen itself says why.
    if (failure && recipeId) toastService.error(failure);
    return null;
  };
  const { refreshing, onRefresh: handleRefresh } = usePullToRefresh(
    async () => {
      const [outcome] = await Promise.all([
        !recipeId || (catalogHint && awaitsFetch)
          ? openAgain()
          : refetchRecipe(),
        sleep(MIN_REFRESH_MS),
      ]);
      return outcome;
    },
  );

  const shoppingList = useRecipeShoppingList({
    recipeId,
    lines: data.lines,
    linesUnread: data.linesUnread,
  });

  const savedMetadata = useRecipeSavedMetadata({ recipeId });

  return {
    // Navigation
    goBack,
    recipeId,
    /** Keys the hero's shared transition from the row that opened it. */
    catalogExternalId: catalog?.externalId,

    // Loading/error states
    loading: data.loading,
    error: data.error,
    refreshing,
    handleRefresh,

    // Recipe data
    displayData: data.displayData,
    backendRecipe: data.backendRecipe,

    // Save state
    saving: favorites.saving,
    isSaved: favorites.isSaved,
    handleSaveRecipe: favorites.handleSaveRecipe,

    // Shopping list (state + handlers + sheet refs)
    ...shoppingList,

    // Folder/tag editing
    updatingFolderTags: savedMetadata.updatingFolderTags,
    handleUpdateFolder: savedMetadata.handleUpdateFolder,
    handleUpdateTags: savedMetadata.handleUpdateTags,
    handleUpdateNotes: savedMetadata.handleUpdateNotes,
    handleUpdateRating: savedMetadata.handleUpdateRating,
    savedFolder: data.savedDetails?.folder ?? null,
    savedTags: data.savedDetails?.tags ?? [],
    savedNotes: data.savedDetails?.notes ?? null,
    savedRating: data.savedDetails?.personalRating ?? null,
    cookedCount: data.savedDetails?.cookedCount ?? 0,
    lastCookedAt: data.savedDetails?.lastCookedAt ?? null,

    // Unfavorite
    handleUnfavoriteRecipe: savedMetadata.handleUnfavoriteRecipe,
  };
}

export type RecipeDetailState = ReturnType<typeof useRecipeDetail>;
