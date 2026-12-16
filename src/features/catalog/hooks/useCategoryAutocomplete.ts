import { logger } from '#utils/environment';
import { useLazyQuery } from '@apollo/client/react';
import { CategorySuggestionsDocument } from '#operations/item/item.generated';
import type {
  Category,
  CategoryKind,
} from '#entities/category/domain/category';
import { useAutocompleteSearch } from '#features/catalog/hooks/useAutocompleteSearch';
import { useCategories } from '#entities/category/categoryData';
import { filterByName } from '#features/catalog/utils/arrayUtils';
import { onFailedRead } from '#utils/onFailedRead';

interface UseCategoryAutocompleteOptions {
  categoryType: CategoryKind;
}

export function useCategoryAutocomplete({
  categoryType,
}: UseCategoryAutocompleteOptions) {
  const [searchCategories, { data, loading }] = useLazyQuery(
    CategorySuggestionsDocument,
    { refetchOn: false },
  );

  // Every category of the requested type the device holds.
  const fallbackItems =
    useCategories()?.filter(category => category.type === categoryType) ?? [];

  const search = (term: string) => {
    onFailedRead(
      searchCategories({
        variables: { input: { query: term, first: 5, type: categoryType } },
      }),
      error => logger.warn('Category autocomplete failed', error),
    );
  };

  const getResults = (): Category[] =>
    data?.categorySuggestions.map(({ id, name, type, icon }) => ({
      id,
      name,
      type,
      icon,
    })) ?? [];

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
