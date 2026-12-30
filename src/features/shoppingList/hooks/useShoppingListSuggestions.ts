import { useEffect } from 'react';
import { skipToken, useQuery } from '@apollo/client/react';
import {
  GetShoppingListSuggestionsDocument,
  type GetShoppingListSuggestionsQuery,
} from '#features/shoppingList/graphql/shoppingList.generated';
import type { ListSuggestion } from '#features/shoppingList/domain/suggestion';
import { resolveImageUrl } from '#utils/imageUtils';
import { requirePlatform } from '#platform/install';
import { useApolloErrorLogger } from '#hooks/apollo/useApolloErrorLogger';
import { useDataState } from '#hooks/app/useDataState';
import { useCatalogName } from '#hooks/data/useCatalogName';
import { errorService } from '#services/errorService';
import { useNotSuggested } from '#entities/dismissedSuggestion/dismissedSuggestionData';
import { useSuggestionVisit } from '#features/catalog/hooks/useSuggestionVisit';
import type {
  SuggestionActions,
  SuggestionsHookResult,
} from '#features/catalog/types';
import { visibleInCatalog } from '#domain/visibleSuggestions';
import { SuggestionSurface } from '#graphql/generated/schemaTypes';

/**
 * Per-section limit. The sheet shows a small preview of each section that drills
 * into the full list, so this backs the drill-down without a second round-trip.
 */
export const SHOPPING_SUGGESTIONS_LIMIT = 20;

interface UseShoppingListSuggestionsOptions {
  shoppingListId: string | undefined;
  limit?: number;
  skip?: boolean;
}

type Sections = NonNullable<
  GetShoppingListSuggestionsQuery['shoppingList']
>['suggestions'];
/** A row under its own name: a removed line's is the household's. */
type SuggestionRow = Sections['recentlyDeleted'][number];

const listSuggestionOf = ({
  id,
  itemId,
  name,
  categoryName,
  imageUrl,
  defaultUnitId,
}: SuggestionRow): ListSuggestion => ({
  id,
  itemId,
  name,
  categoryName,
  imageUrl,
  defaultUnitId,
});

/**
 * Shopping list suggestions by section, each with its own quota. The server
 * places an item in only the first section that offers it.
 */
export function useShoppingListSuggestions({
  shoppingListId,
  limit = SHOPPING_SUGGESTIONS_LIMIT,
  skip = false,
}: UseShoppingListSuggestionsOptions): SuggestionsHookResult<ListSuggestion> &
  SuggestionActions {
  const skipped = skip || !shoppingListId;

  // Not skipped offline: `offlineReadLink` serves a cached read and answers a
  // miss with an error, which `useDataState` classifies as offline.
  const { data, loading, error, refetch } = useQuery(
    GetShoppingListSuggestionsDocument,
    skipped ? skipToken : { variables: { id: shoppingListId, first: limit } },
  );

  useApolloErrorLogger(GetShoppingListSuggestionsDocument, error);

  const { actedOn, takeOut, putBack, settle } = useSuggestionVisit(loading);
  const leftOut = {
    notSuggested: useNotSuggested(SuggestionSurface.Shopping, shoppingListId),
    actedOn,
  };

  const nameOf = useCatalogName();
  const catalogSuggestionOf = (row: Sections['popular'][number]) =>
    listSuggestionOf({ ...row, name: nameOf(row) });

  const sections = data?.shoppingList?.suggestions;

  const grouped = {
    recentlyDeleted: visibleInCatalog(
      sections?.recentlyDeleted ?? [],
      leftOut,
    ).map(listSuggestionOf),
    frequentlyAdded: visibleInCatalog(
      sections?.frequentlyAdded ?? [],
      leftOut,
    ).map(catalogSuggestionOf),
    popular: visibleInCatalog(sections?.popular ?? [], leftOut).map(
      catalogSuggestionOf,
    ),
  };

  // Preload suggestion images into disk cache for instant display. Keyed on the
  // Apollo result, which only changes when the data does — the derived arrays
  // above are rebuilt on every render.
  useEffect(() => {
    if (!sections) return;
    const urls = [
      ...sections.recentlyDeleted,
      ...sections.frequentlyAdded,
      ...sections.popular,
    ]
      .map(s => resolveImageUrl(s))
      .filter((url): url is string => !!url);
    if (urls.length > 0) {
      requirePlatform('imagePrefetch').prefetch(urls);
    }
  }, [sections]);

  const state = useDataState({
    loading,
    error,
    hasResult: data !== undefined,
    isEmpty: Object.values(grouped).every(items => items.length === 0),
    skipped,
  });

  return {
    grouped,
    state,
    takeOut,
    putBack,
    settle,
    refetch: () => {
      void refetch().catch(refetchError =>
        errorService.reportError(refetchError, {
          operation: 'useShoppingListSuggestions.refetch',
        }),
      );
    },
  };
}
