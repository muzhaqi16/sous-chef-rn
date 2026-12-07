import { feedEngine } from '#apollo/feed/feedEngine';
import type { SavedRecipeListing } from '#entities/recipe/domain/recipe';
import { useSavedRecipeList } from '#features/recipes/offline/recipeData';
import { useIsApiUnavailable } from '#hooks/app/useIsApiUnavailable';
import { useDataState } from '#hooks/data/useDataState';
import { useUserId } from '#store/useAppStore';

const NO_SAVES: readonly SavedRecipeListing[] = [];

/** The person's saves from the device, newest first, each with its recipe's card. */
export function useSavedRecipes() {
  const viewerId = useUserId() ?? null;
  const offline = useIsApiUnavailable();
  const held = useSavedRecipeList();
  const saves = held ?? NO_SAVES;
  return {
    saves,
    // Classified on every save, not a filtered few: a search matching nothing
    // is not an empty library, and neither is a device not holding them yet.
    dataState: useDataState({
      // The account is not held yet, and the server can be asked.
      loading: !!viewerId && held === undefined && !offline,
      // The account is held: every save is on the device, so none is an answer.
      hasResult: held !== undefined,
      // Signed out: nothing is asked, so nothing failed.
      skipped: !viewerId,
      isEmpty: saves.length === 0,
    }),
    /** Settles once the feed has read what changed. */
    refetch: (): Promise<void> => {
      feedEngine.catchUp();
      return feedEngine.whenSettled();
    },
  };
}
