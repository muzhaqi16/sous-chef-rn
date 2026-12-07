import { logger } from '#utils/environment';
import { useEffect, useState } from 'react';
import { useLazyQuery } from '@apollo/client/react';
import type {
  AutocompleteItemsQuery,
  SearchItemsSemanticQuery,
} from '#operations/item/item.generated';
import {
  AutocompleteItemsDocument,
  SearchItemsSemanticDocument,
} from '#operations/item/item.generated';
import type {
  ItemSuggestion,
  SuggestedUnit,
} from '#domain/items/itemSuggestion';
import { useAutocompleteSearch } from '#features/catalog/hooks/useAutocompleteSearch';
import {
  useAddCachedItemSuggestions,
  useCachedItemSuggestions,
} from '#store/useAppStore';
import { filterByName } from '#features/catalog/utils/arrayUtils';
import { onFailedRead } from '#utils/onFailedRead';

type FoundItem =
  AutocompleteItemsQuery['autocompleteItems']['suggestions'][number];
type SemanticItem = SearchItemsSemanticQuery['searchItemsSemantic'][number];

// The app's fields alone: the seen-items cache persists what it is given.
const suggestedUnit = ({
  id,
  name,
  symbol,
  localizedSymbol,
  localizedSymbolForms: { one, other },
}: SuggestedUnit): SuggestedUnit => ({
  id,
  name,
  symbol,
  localizedSymbol,
  localizedSymbolForms: { one, other },
});

const foundItemToSuggestion = (item: FoundItem): ItemSuggestion => ({
  id: item.id,
  name: item.name,
  imageUrl: item.imageUrl,
  defaultUnit: item.defaultUnit ? suggestedUnit(item.defaultUnit) : null,
  brands: item.brands.map(({ id, name }) => ({ id, name })),
  category: item.category
    ? { id: item.category.id, name: item.category.name }
    : null,
});

function semanticItemToSuggestion(node: SemanticItem): ItemSuggestion {
  const primaryCategory =
    node.categories.find(c => c.isPrimary) ?? node.categories[0];

  return {
    id: node.id,
    name: node.name,
    imageUrl: node.imageUrl,
    defaultUnit: suggestedUnit(node.quickAddUnit),
    brands: node.brands.map(({ brand }) => ({
      id: brand.id,
      name: brand.name,
    })),
    category: primaryCategory
      ? {
          id: primaryCategory.category.id,
          name: primaryCategory.category.name,
        }
      : null,
  };
}

// The API allows 10 semantic searches a minute per user, and a phone typist's
// keystrokes are further apart than the 250 ms search debounce, so semantic
// search waits for the typing to pause rather than following every keystroke.
const SEMANTIC_QUIET_MS = 600;

export function useItemAutocomplete(options?: { debounceMs?: number }) {
  const [fetchItems, { data, loading, variables }] = useLazyQuery(
    AutocompleteItemsDocument,
    { refetchOn: false },
  );
  const [
    fetchSemantic,
    {
      data: semanticData,
      loading: semanticLoading,
      variables: semanticVariables,
    },
  ] = useLazyQuery(SearchItemsSemanticDocument, { refetchOn: false });

  const [activeTerm, setActiveTerm] = useState('');

  const search = (term: string) => {
    setActiveTerm(term);
    onFailedRead(
      fetchItems({ variables: { input: { query: term, limit: 10 } } }),
      error => logger.warn('Item autocomplete failed', error),
    );
  };

  // Semantic search catches typos, OCR noise and natural language the tsvector
  // autocomplete misses; it is auth-gated and embedding-priced, so it fires only
  // once autocomplete has finished empty.
  const autocompleteSuggestions = data?.autocompleteItems.suggestions ?? [];
  const hasAutocompleteResults = autocompleteSuggestions.length > 0;
  const autocompleteFoundNothing =
    activeTerm !== '' &&
    !loading &&
    !!data &&
    !hasAutocompleteResults &&
    variables.input.query === activeTerm;
  const semanticPending =
    autocompleteFoundNothing && semanticVariables.prompt !== activeTerm;
  useEffect(() => {
    if (!semanticPending) return;
    const timer = setTimeout(() => {
      onFailedRead(
        fetchSemantic({ variables: { prompt: activeTerm, first: 10 } }),
        error => logger.warn('Semantic item search failed', error),
      );
    }, SEMANTIC_QUIET_MS);
    return () => clearTimeout(timer);
  }, [semanticPending, activeTerm, fetchSemantic]);

  // Until the quiet window ends, the semantic answer in hand is an earlier
  // term's: it stands for this term only once asked with it.
  const semanticSuggestions =
    semanticVariables.prompt === activeTerm
      ? (semanticData?.searchItemsSemantic ?? []).map(semanticItemToSuggestion)
      : [];

  const items: ItemSuggestion[] = hasAutocompleteResults
    ? autocompleteSuggestions.map(foundItemToSuggestion)
    : semanticSuggestions;

  // Never `useDeferredValue(items)`: this is a FlashList `data` in
  // BottomSheetAutocompleteInput, and an interruptible render is the `not enough
  // layouts` window (docs/flashlist-layout-index-race.md).
  const getResults = (): ItemSuggestion[] => items;

  // The catalog is far too large to cache, so we keep the items the user has
  // actually seen via search in a bounded LRU. Online we still hit the API for
  // fresh, full-catalog results; offline we serve those cached items.
  const cachedItemSuggestions = useCachedItemSuggestions();
  const addCachedItemSuggestions = useAddCachedItemSuggestions();

  useEffect(() => {
    if (items.length > 0) {
      addCachedItemSuggestions(items);
    }
  }, [items, addCachedItemSuggestions]);

  const autocomplete = useAutocompleteSearch<ItemSuggestion>({
    search,
    getResults,
    // The quiet window counts as loading, or the empty state flashes before
    // the semantic answer arrives.
    loading: loading || semanticLoading || semanticPending,
    keyExtractor: item => item.id,
    minChars: 2,
    debounceMs: options?.debounceMs ?? 250,
    requiresNetwork: true,
    fallbackItems: cachedItemSuggestions,
    // The LRU holds whatever any earlier search returned, so an empty field
    // listing it shows another search's results.
    fallbackBeforeSearch: false,
    filterFallback: filterByName,
    maxResults: 10,
  });

  return autocomplete;
}
