import { useState } from 'react';
import { skipToken, useQuery } from '@apollo/client/react';
import { SearchUnitsDocument } from '#operations/item/unit.generated';
import type { Unit } from '#domain/reference';
import { useUnitIndex, useUnits } from '#entities/unit/unitData';
import { useApolloErrorLogger } from '#hooks/apollo/useApolloErrorLogger';
import { useAutocompleteSearch } from '#features/catalog/hooks/useAutocompleteSearch';
import { filterByTerm, type Accessor } from '#hooks/search/useLocalSearch';

/** A unit as a picker lists it, from the device's units or the server's search. */
export type UnitItem = Pick<
  Unit,
  | 'id'
  | 'name'
  | 'symbol'
  | 'localizedSymbolForms'
  | 'localizedNameForms'
  | 'type'
>;

// The app's language as well as the canonical English, so "tbsp" still finds
// tablespoon under Italian.
const UNIT_SEARCH_KEYS: ReadonlyArray<Accessor<UnitItem>> = [
  'symbol',
  'name',
  unit => unit.localizedSymbolForms.one,
  unit => unit.localizedSymbolForms.other,
  unit => unit.localizedNameForms.one,
  unit => unit.localizedNameForms.other,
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
          variables: { query: debouncedSearchTerm, limit: 10 },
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
      return (searchData?.searchUnits ?? []).flatMap(
        ({ id }) => unitIndex.get(id) ?? [],
      );
    }
    return [];
  };

  // Every unit the device holds; the server also matches alternate names
  // ("sticks", "ounces"), so it answers when it can.
  const fallbackItems: UnitItem[] = units ? [...units] : [];

  const filterFallback = (term: string, items: UnitItem[]): UnitItem[] => {
    return [...filterByTerm(items, term, UNIT_SEARCH_KEYS)];
  };

  const autocomplete = useAutocompleteSearch<UnitItem>({
    search,
    getResults,
    loading,
    keyExtractor: item => item.id,
    minChars: 2,
    debounceMs: 300,
    requiresNetwork: true,
    fallbackItems,
    filterFallback,
    maxResults: 10,
  });

  return autocomplete;
}
