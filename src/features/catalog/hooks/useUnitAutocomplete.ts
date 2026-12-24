import { useState } from 'react';
import { skipToken, useQuery } from '@apollo/client/react';
import { SearchUnitsDocument } from '#operations/item/unit.generated';
import type { Unit } from '#domain/reference';
import { useUnitIndex, useUnits } from '#entities/unit/unitData';
import { useApolloErrorLogger } from '#hooks/apollo/useApolloErrorLogger';
import { useAutocompleteSearch } from '#features/catalog/hooks/useAutocompleteSearch';
import { filterByTerm, type Accessor } from '#hooks/search/useLocalSearch';
import { unitWords } from '#utils/formatQuantity';
import { rankUnits } from '#features/catalog/utils/unitSpelling';

/** A unit as a picker lists it, from the device's units or the server's search. */
export type UnitItem = Pick<Unit, 'id' | 'name' | 'symbol' | 'type'>;

// The app's language as well as the canonical English, so "tbsp" still finds
// tablespoon under Italian.
const UNIT_SEARCH_KEYS: ReadonlyArray<Accessor<UnitItem>> = [
  unit => unitWords(unit).join(' '),
];

export function useUnitAutocomplete() {
  const [debouncedSearchTerm, setDebouncedSearchTerm] = useState('');
  const units = useUnits();
  const unitIndex = useUnitIndex();

  // Gated by `skipToken` (not lazy)
  const {
    data: searchData,
    loading,
    error,
  } = useQuery(
    SearchUnitsDocument,
    debouncedSearchTerm.length >= 2
      ? {
          variables: { query: debouncedSearchTerm, first: 10 },
          fetchPolicy: 'cache-first',
          refetchOn: false,
        }
      : skipToken,
  );
  useApolloErrorLogger(SearchUnitsDocument, error);

  const search = (term: string) => {
    setDebouncedSearchTerm(term);
  };

  const getResults = (): UnitItem[] => {
    if (debouncedSearchTerm && debouncedSearchTerm.length >= 2) {
      const found = (searchData?.searchUnits ?? []).flatMap(
        ({ id }) => unitIndex.get(id) ?? [],
      );
      return rankUnits(found, debouncedSearchTerm);
    }
    return [];
  };

  // Every unit the device holds; the server also matches alternate names
  // ("sticks", "ounces"), so it answers when it can.
  const fallbackItems: UnitItem[] = units ? [...units] : [];

  const filterFallback = (term: string, items: UnitItem[]): UnitItem[] => {
    return rankUnits(filterByTerm(items, term, UNIT_SEARCH_KEYS), term);
  };

  const autocomplete = useAutocompleteSearch<UnitItem>({
    search,
    getResults,
    loading,
    keyExtractor: item => item.id,
    minChars: 2,
    requiresNetwork: true,
    fallbackItems,
    filterFallback,
    maxResults: 10,
  });

  return autocomplete;
}
