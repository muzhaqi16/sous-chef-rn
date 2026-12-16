import { logger } from '#utils/environment';
import { useLazyQuery } from '@apollo/client/react';
import { SearchBrandsDocument } from '#operations/item/item.generated';
import { useAutocompleteSearch } from '#features/catalog/hooks/useAutocompleteSearch';
import { useHeldBrandLists } from '#entities/account/accountData';
import { filterByName } from '#features/catalog/utils/arrayUtils';
import { dedupeById } from '#utils/dedupeById';
import { onFailedRead } from '#utils/onFailedRead';
import { useHeldItems } from './useHeldItems';

interface SuggestedBrand {
  id: string;
  name: string;
}

export type BrandItem = {
  id: string;
  name: string;
  isSuggested?: boolean;
};

interface UseBrandAutocompleteOptions {
  suggestedBrands?: SuggestedBrand[];
}

export function useBrandAutocomplete(
  options: UseBrandAutocompleteOptions = {},
) {
  const { suggestedBrands = [] } = options;
  const [searchBrands, { data: brandsData, loading }] = useLazyQuery(
    SearchBrandsDocument,
    { refetchOn: false },
  );

  // Offline: the caller's suggestions, then the brands the held stacks, list
  // lines and brand lists name.
  const heldBrands = useHeldItems().flatMap(({ brand }) =>
    brand ? [brand] : [],
  );
  const listedBrands = useHeldBrandLists().lists.flatMap(list =>
    list.brands.map(({ brandId, name }) => ({ id: brandId, name })),
  );
  const fallbackItems: BrandItem[] = dedupeById([
    ...suggestedBrands,
    ...heldBrands,
    ...listedBrands,
  ]).map(brand => ({ id: brand.id, name: brand.name, isSuggested: true }));

  const search = (term: string) => {
    onFailedRead(
      searchBrands({ variables: { search: term, first: 20 } }),
      error => logger.warn('Brand autocomplete failed', error),
    );
  };

  const getResults = (): BrandItem[] => {
    const searchedBrands =
      brandsData?.brandsConnection.edges.map(e => e.node) ?? [];
    return searchedBrands.map(brand => ({
      id: brand.id,
      name: brand.name,
      isSuggested: false,
    }));
  };

  // The held brands answer typing only offline. Online the full-catalog search
  // runs, so a brand no row names is not hidden behind a held one of the same
  // name. The held brands still list before the 2-character minimum.
  return useAutocompleteSearch<BrandItem>({
    search,
    getResults,
    loading,
    keyExtractor: item => item.id,
    minChars: 2,
    debounceMs: 300,
    requiresNetwork: true,
    fallbackItems,
    filterFallback: filterByName,
    maxResults: 10,
  });
}
