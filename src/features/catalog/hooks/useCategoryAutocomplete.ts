import { logger } from '#utils/environment';
import { useLazyQuery } from '@apollo/client/react';
import { AutocompleteCategoriesDocument } from '#operations/item/item.generated';
import type { Category, CategoryKind } from '#domain/category';
import { useAutocompleteSearch } from '#features/catalog/hooks/useAutocompleteSearch';
import { useCachedCategories } from '#store/useAppStore';
import { filterByName } from '#features/catalog/utils/arrayUtils';
import { onFailedRead } from '#utils/onFailedRead';

interface UseCategoryAutocompleteOptions {
  categoryType: CategoryKind;
}

export function useCategoryAutocomplete({
  categoryType,
}: UseCategoryAutocompleteOptions) {
  const [searchCategories, { data, loading }] = useLazyQuery(
    AutocompleteCategoriesDocument,
    { refetchOn: false },
  );

  // Reference data warmed while online (useDataPreloading), narrowed to the
  // requested category type so offline matches stay type-correct.
  const cachedCategories = useCachedCategories();
  const fallbackItems = cachedCategories.filter(c => c.type === categoryType);

  const search = (term: string) => {
    onFailedRead(
      searchCategories({
        variables: { input: { query: term, limit: 5, type: categoryType } },
      }),
      error => logger.warn('Category autocomplete failed', error),
    );
  };

  const getResults = (): Category[] =>
    data?.autocompleteCategories.suggestions.map(
      ({ id, name, type, icon }) => ({ id, name, type, icon }),
    ) ?? [];

  // The warmed cache is the first ~100 categories (GetCategories), so online the
  // server search runs rather than capping results to the cached slice.
  const autocomplete = useAutocompleteSearch<Category>({
    search,
    getResults,
    loading,
    keyExtractor: item => item.id,
    minChars: 2,
    debounceMs: 300,
    requiresNetwork: true,
    fallbackItems,
    filterFallback: filterByName,
    maxResults: 5,
  });

  return autocomplete;
}
