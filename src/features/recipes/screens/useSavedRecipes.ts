import { feedEngine } from '#apollo/feed/feedEngine';
import { useHeldSaves } from '#entities/recipe/heldRecipes';
import type { SavedRecipeRow } from '#entities/recipe/savedRecipeRows.generated';
import { useIsApiUnavailable } from '#hooks/app/useIsApiUnavailable';
import { useUserId } from '#store/useAppStore';

const NO_SAVES: SavedRecipeRow[] = [];

/** The person's saves from the device, newest first, each with its recipe's card. */
export function useSavedRecipes() {
  const viewerId = useUserId() ?? null;
  const offline = useIsApiUnavailable();
  const held = useHeldSaves();
  return {
    saves: held ?? NO_SAVES,
    /** The account is not held yet, and the server can be asked. */
    loading: !!viewerId && held === undefined && !offline,
    /** The account is held: every save is on the device, so none is an answer. */
    hasResult: held !== undefined,
    /** Signed out: nothing is asked, so nothing failed. */
    skipped: !viewerId,
    /** Settles once the feed has read what changed. */
    refetch: (): Promise<void> => {
      feedEngine.catchUp();
      return feedEngine.whenSettled();
    },
  };
}
