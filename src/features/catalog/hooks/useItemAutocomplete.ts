import { logger } from '#utils/environment';
import { useEffect, useState } from 'react';
import { useLazyQuery } from '@apollo/client/react';
import {
  ItemSuggestionsDocument,
  SearchItemsSemanticDocument,
} from '#operations/item/item.generated';
import type {
  HeldItem,
  ItemSuggestion,
  SuggestedUnit,
} from '#domain/items/itemSuggestion';
import { useAutocompleteSearch } from '#features/catalog/hooks/useAutocompleteSearch';
import {
  useNoteSeenItems,
  useSeenItems,
} from '#features/catalog/store/seenItemsStore';
import { filterByName } from '#features/catalog/utils/arrayUtils';
import { useFragmentList } from '#hooks/apollo/useFragmentList';
import { type CatalogNameOf, useCatalogName } from '#hooks/data/useCatalogName';
import { onFailedRead } from '#utils/onFailedRead';
import {
  type CategoryIndex,
  useCategoryIndex,
} from '#entities/category/categoryData';
import { type UnitIndex, useUnitIndex } from '#entities/unit/unitData';
import { foodNameKey } from '#domain/sameFood';
import { useUsesWithoutAccount } from '#store/useAppStore';
import { dedupeBy } from '#utils/dedupeBy';
import { heldEntry } from '#utils/heldEntry';
import { useHeldItems } from './useHeldItems';
import {
  ItemAutocomplete_ItemFragmentDoc,
  ItemAutocomplete_ItemSuggestionFragmentDoc,
  type ItemAutocomplete_ItemFragment,
  type ItemAutocomplete_ItemSuggestionFragment,
} from './useItemAutocomplete.generated';

// The app's fields alone, without what the unit carrying them adds.
const suggestedUnit = ({ id, name, symbol }: SuggestedUnit): SuggestedUnit => ({
  id,
  name,
  symbol,
});

function foundItemToSuggestion(
  item: ItemAutocomplete_ItemSuggestionFragment,
  units: UnitIndex,
  nameOf: CatalogNameOf,
): ItemSuggestion {
  const stated = item.defaultUnit;
  const unit = heldEntry(units, stated);
  return {
    id: item.id,
    name: nameOf(item),
    imageUrl: item.imageUrl,
    // The held unit, labelled as the answer reads it to this person.
    defaultUnit: stated && unit ? suggestedUnit({ ...unit, ...stated }) : null,
    brands: item.brands.map(({ id, name }) => ({ id, name })),
    category: item.category
      ? { id: item.category.id, name: item.category.name }
      : null,
  };
}

function semanticItemToSuggestion(
  node: ItemAutocomplete_ItemFragment,
  units: UnitIndex,
  categories: CategoryIndex,
  nameOf: CatalogNameOf,
): ItemSuggestion {
  const [first] = node.categories;
  const primaryCategory = node.categories.find(c => c.isPrimary) ?? first;
  const category = heldEntry(categories, primaryCategory?.category);
  const unit = heldEntry(units, node.quickAddUnit);

  return {
    id: node.id,
    name: nameOf(node),
    imageUrl: node.imageUrl,
    defaultUnit: unit ? suggestedUnit(unit) : null,
    brands: node.brands.map(({ brand }) => ({
      id: brand.id,
      name: brand.name,
    })),
    category: category && { id: category.id, name: category.name },
  };
}

const heldItemToSuggestion = ({
  unit,
  brand,
  ...item
}: HeldItem): ItemSuggestion => ({
  ...item,
  defaultUnit: unit ? suggestedUnit(unit) : null,
  brands: brand ? [brand] : [],
});

const complete = <T>(entries: ReadonlyArray<T | null>): T[] =>
  entries.flatMap(entry => (entry ? [entry] : []));

const ref =
  <T extends 'ItemSuggestion' | 'Item'>(__typename: T) =>
  (id: string): { __typename: T; id: string } => ({
    __typename,
    id,
  });

// The API allows 10 semantic searches a minute per user, and a phone typist's
// keystrokes are further apart than the 250 ms search debounce, so semantic
// search waits for the typing to pause rather than following every keystroke.
const SEMANTIC_QUIET_MS = 600;

/** The longest text the API looks a food up by; longer text is cut to it. */
const MAX_LOOKUP_LENGTH = 100;

/**
 * Finds by any name held of a food, and offers each once, as its first row has
 * it: a food typed two ways is found by either.
 */
const namedOnce =
  (foodOf: (item: ItemSuggestion) => string) =>
  (term: string, items: ItemSuggestion[]): ItemSuggestion[] => {
    const found = new Set(filterByName(term, items).map(foodOf));
    return dedupeBy(items, foodOf).filter(item => found.has(foodOf(item)));
  };
const itemsNamed = namedOnce(({ id }) => id);
// Without an account each row of a typed food has an item id of its own, so
// the name tells one food from another.
const foodsNamed = namedOnce(({ name }) => foodNameKey(name));

export function useItemAutocomplete(options?: { debounceMs?: number }) {
  const [fetchItems, { data, loading, variables }] = useLazyQuery(
    ItemSuggestionsDocument,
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
  const units = useUnitIndex();
  const categories = useCategoryIndex();
  const nameOf = useCatalogName();

  const search = (text: string) => {
    const term = text.slice(0, MAX_LOOKUP_LENGTH);
    setActiveTerm(term);
    onFailedRead(
      fetchItems({ variables: { input: { query: term, first: 10 } } }),
      error => logger.warn('Item autocomplete failed', error),
    );
  };

  // Semantic search catches typos, OCR noise and natural language the tsvector
  // autocomplete misses; it is auth-gated and embedding-priced, so it fires only
  // once autocomplete has finished empty.
  const found = data?.itemSuggestions;
  const hasAutocompleteResults = !!found?.length;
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
  const semanticFound =
    semanticVariables.prompt === activeTerm
      ? semanticData?.searchItemsSemantic
      : undefined;

  // Each item an answer carried is noted, so a picker offline can offer it
  // from Apollo's copy of that answer.
  const noteSeen = useNoteSeenItems();
  useEffect(() => {
    if (found?.length) {
      noteSeen(found.map(({ id }) => ({ id, as: 'suggestion' })));
    }
  }, [found, noteSeen]);
  useEffect(() => {
    if (semanticFound?.length) {
      noteSeen(semanticFound.map(({ id }) => ({ id, as: 'item' })));
    }
  }, [semanticFound, noteSeen]);

  // Each read in its own statement: the compiler memoizes nothing derived
  // inside the expression that calls a hook.
  const foundRead = useFragmentList({
    fragment: ItemAutocomplete_ItemSuggestionFragmentDoc,
    fragmentName: 'ItemAutocomplete_itemSuggestion',
    from: found ?? [],
  });
  const semanticRead = useFragmentList({
    fragment: ItemAutocomplete_ItemFragmentDoc,
    fragmentName: 'ItemAutocomplete_item',
    from: semanticFound ?? [],
  });
  const foundSuggestions = complete(foundRead).map(item =>
    foundItemToSuggestion(item, units, nameOf),
  );
  const semanticSuggestions = complete(semanticRead).map(node =>
    semanticItemToSuggestion(node, units, categories, nameOf),
  );

  const items: ItemSuggestion[] = hasAutocompleteResults
    ? foundSuggestions
    : semanticSuggestions;

  // Never `useDeferredValue(items)`: this is a FlashList `data` in
  // BottomSheetAutocompleteInput, and an interruptible render is the `not enough
  // layouts` window (docs/flashlist-layout-index-race.md).
  const getResults = (): ItemSuggestion[] => items;

  // Offline: the items the held rows name, then those earlier answers carried,
  // each read whole from Apollo's copy or not offered.
  const seen = useSeenItems();
  const seenSuggestionRead = useFragmentList({
    fragment: ItemAutocomplete_ItemSuggestionFragmentDoc,
    fragmentName: 'ItemAutocomplete_itemSuggestion',
    from: seen
      .filter(item => item.as === 'suggestion')
      .map(item => ref('ItemSuggestion')(item.id)),
  });
  const seenItemRead = useFragmentList({
    fragment: ItemAutocomplete_ItemFragmentDoc,
    fragmentName: 'ItemAutocomplete_item',
    from: seen
      .filter(item => item.as === 'item')
      .map(item => ref('Item')(item.id)),
  });
  const held = useHeldItems();
  const withoutAccount = useUsesWithoutAccount();
  const seenSuggestions = complete(seenSuggestionRead).map(item =>
    foundItemToSuggestion(item, units, nameOf),
  );
  const seenItems = complete(seenItemRead).map(node =>
    semanticItemToSuggestion(node, units, categories, nameOf),
  );
  const seenOrder = new Map(seen.map((item, index) => [item.id, index]));
  const fallbackItems = [
    ...held.map(heldItemToSuggestion),
    ...[...seenSuggestions, ...seenItems].sort(
      (a, b) =>
        (seenOrder.get(a.id) ?? seen.length) -
        (seenOrder.get(b.id) ?? seen.length),
    ),
  ];

  return useAutocompleteSearch<ItemSuggestion>({
    search,
    getResults,
    // The quiet window counts as loading, or the empty state flashes before
    // the semantic answer arrives.
    loading: loading || semanticLoading || semanticPending,
    keyExtractor: item => item.id,
    minChars: 2,
    debounceMs: options?.debounceMs ?? 250,
    requiresNetwork: true,
    fallbackItems,
    // An empty field listing them would show another search's results.
    fallbackBeforeSearch: false,
    filterFallback: withoutAccount ? foodsNamed : itemsNamed,
    maxResults: 10,
  });
}
