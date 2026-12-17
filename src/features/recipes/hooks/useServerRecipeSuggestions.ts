import type { StandDownOptions } from '#hooks/apollo/standDownOptions';
import type { RecipeResult } from '#features/recipes/domain/discovery';
import { useSuggestionsRead } from '#features/recipes/offline/discoveryData';

/**
 * The server's suggestions from what the selected home holds (every pantry the
 * user may view when none is selected), in its order. Not `enabled`, it asks
 * for nothing.
 */
export function useServerRecipeSuggestions(
  enabled: boolean,
  { fetchPolicy }: Pick<StandDownOptions, 'fetchPolicy'> = {},
) {
  const read = useSuggestionsRead(enabled, { fetchPolicy });

  return {
    rows: read.suggestions.map(
      (suggestion): RecipeResult => ({ source: 'suggestion', suggestion }),
    ),
    loading: read.loading,
    /** Some suggestion uses what the pantry holds; else they are only ideas. */
    fromPantry: read.fromPantry,
    /** It answered with nothing, or could not answer: someone else may fill in. */
    unanswered: read.unanswered,
    refresh: async () => {
      if (enabled) await read.refetch();
    },
  };
}
