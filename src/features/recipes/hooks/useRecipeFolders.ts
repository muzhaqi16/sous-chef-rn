import { feedEngine } from '#apollo/feed/feedEngine';
import { useSavedRecipeList } from '#features/recipes/offline/recipeData';
import { useDataState } from '#hooks/app/useDataState';
import { useIsApiUnavailable } from '#store/useAppStore';
import { sortedLabels } from '#features/recipes/utils/folders';
import { useFeedStalled } from '#hooks/data/feedState';

/** The folders the person's saves sit in, read from the saves the device holds. */
export function useRecipeFolders() {
  const saves = useSavedRecipeList();
  const offline = useIsApiUnavailable();
  const stalled = useFeedStalled();
  const folders = sortedLabels(
    (saves ?? []).flatMap(save => (save.folder ? [save.folder] : [])),
  );
  const state = useDataState({
    loading: saves === undefined && !offline && !stalled,
    hasResult: saves !== undefined,
    isEmpty: folders.length === 0,
  });

  return {
    folders,
    /** Set while there may be folders the device does not hold. */
    unavailable:
      state === 'offline' || state === 'error'
        ? {
            state,
            onRetry: () => {
              feedEngine.retry();
            },
          }
        : undefined,
  };
}
