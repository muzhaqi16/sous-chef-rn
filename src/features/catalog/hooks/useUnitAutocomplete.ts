import { logger } from '#utils/environment';
import { useEffect, useRef, useState } from 'react';
import { skipToken, useApolloClient, useQuery } from '@apollo/client/react';
import {
  SearchUnitsDocument,
  GetCommonUnitsDocument,
} from '#operations/item/unit.generated';
import { useCachedUnits, useUnitsFetchedAt } from '#store/useAppStore';
import { keepCachedUnits } from '#store/unitCacheAccessors';
import { useApolloErrorLogger } from '#hooks/apollo/useApolloErrorLogger';
import { fromServer } from '#apollo/utils/fromServer';
import { useAutocompleteSearch } from '#features/catalog/hooks/useAutocompleteSearch';
import { filterByTerm, type Accessor } from '#hooks/search/useLocalSearch';
import type { CachedUnit } from '#store/slices/appSlice';
import { scheduleIdle } from '#utils/scheduleIdle';

export type UnitItem = CachedUnit;

// The app's language as well as the canonical English, so "tbsp" still finds
// tablespoon under Italian.
const UNIT_SEARCH_KEYS: ReadonlyArray<Accessor<UnitItem>> = [
  'symbol',
  'name',
  unit => unit.localizedSymbolForms?.one,
  unit => unit.localizedSymbolForms?.other,
  unit => unit.localizedNameForms?.one,
  unit => unit.localizedNameForms?.other,
];

/** 24 hours in milliseconds — matches backend refresh cadence for common units */
const UNITS_CACHE_TTL = 24 * 60 * 60 * 1000;

export function useUnitAutocomplete() {
  const [debouncedSearchTerm, setDebouncedSearchTerm] = useState('');
  const cachedUnits = useCachedUnits();
  const lastUnitsFetchedAt = useUnitsFetchedAt();

  // Lazy preload: fetch common units on first mount (when AddItemSheet opens)
  // and keep them on the device for local-first autocomplete on later uses
  const hasPreloadedRef = useRef(false);
  const client = useApolloClient();

  useEffect(() => {
    if (hasPreloadedRef.current) return;
    hasPreloadedRef.current = true;

    const isCacheFresh =
      cachedUnits.length > 0 &&
      lastUnitsFetchedAt !== null &&
      Date.now() - lastUnitsFetchedAt < UNITS_CACHE_TTL;

    if (isCacheFresh) return;

    scheduleIdle(() => {
      void fromServer(() =>
        client.query({
          query: GetCommonUnitsDocument,
          fetchPolicy: 'network-only',
        }),
      )
        .then(data => {
          if (data && data.units.length > 0) keepCachedUnits(data.units);
        })
        .catch(error => logger.warn('Common units preload failed', error));
    });
  }, [cachedUnits.length, lastUnitsFetchedAt, client]);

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
      return searchData?.searchUnits ?? [];
    }
    return [];
  };

  // The common units only, and the server matches plurals and alternate names
  // ("sticks", "ounces"): it answers when it can.
  const fallbackItems: UnitItem[] = cachedUnits;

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
