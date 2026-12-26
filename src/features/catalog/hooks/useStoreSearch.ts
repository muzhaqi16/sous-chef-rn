import { skipToken, useLazyQuery, useQuery } from '@apollo/client/react';
import { logger } from '#utils/environment';
import { useUnavailableReason } from '#store/useAppStore';
import { useDebouncedValue } from '#hooks/utils/useDebouncedValue';
import { filterByTerm, matchesTerm } from '#hooks/search/useLocalSearch';
import { ErrorCode, StorePlaceCategory } from '#graphql/generated/schemaTypes';
import { SearchStoresDocument } from '#operations/store/store.generated';
import { getTopLevelGraphQLError } from '#apollo/utils/graphqlErrors';
import {
  chainOption,
  placeOption,
  storeOption,
  type FoundOption,
  type StoreOption,
} from '#domain/stores';
import { useAllHeldStores } from '#entities/store/storeData';
import { filterByName } from '#features/catalog/utils/arrayUtils';
import { useAutocompleteSearch } from './useAutocompleteSearch';
import { useUsualStores } from './useUsualStores';
import { StorePlacesDocument } from './useStoreSearch.generated';
import { onFailedRead } from '#utils/onFailedRead';
import {
  type ChainIndex,
  useChainIndex,
} from '#entities/storeChain/storeChainData';
import { heldEntry } from '#utils/heldEntry';

/** Where nearby stores are found from: a typed zip, or the device's place. */
export type StoreSearchPlace =
  | { zip: string; point?: undefined }
  | { point: { lat: number; lng: number }; zip?: undefined };

interface FoundStore {
  id: string;
  name: string;
  address?: string | null;
  storeNumber?: string | null;
  chain?: { id: string; name: string } | null;
  hasCollectedPrices?: boolean;
  priceStandIn?: object | null;
}

/** A store an online answer names, its chain as the reference data holds it. */
const withChain = <T extends { chain: { id: string } | null }>(
  store: T,
  chainIndex: ChainIndex,
): Omit<T, 'chain'> & Pick<FoundStore, 'chain'> => ({
  ...store,
  chain: heldEntry(chainIndex, store.chain),
});

const MIN_TERM = 2;
const DEBOUNCE_MS = 300;
const EVERY_KIND_OF_SHOP = Object.values(StorePlaceCategory);

interface StoreSearchOptions {
  /**
   * The household whose stores read as added, and come first offline and
   * before a term is typed.
   */
  household?: { homeId: string | null };
  /** Where nearby stores are found from, nearest first; a term narrows them. */
  place?: StoreSearchPlace | null;
  /** Also offer each chain a term names, as any of its stores. */
  chains?: boolean;
  /** Marks a store priced from shelf prices; the picker passes Budget & prices. */
  markPrices?: boolean;
  /**
   * Lists the held stores before a term is typed, as a store field does; the
   * picker waits for a term or a place instead.
   */
  listBeforeTyping?: boolean;
  maxResults?: number;
}

/**
 * The one way the app finds a store: by name or address, near a place, or a
 * whole chain; which are already the household's; and the typed name to add
 * when none is it. Offline it searches what the device holds: the household's
 * stores, then every other store held. Every store field and the store picker
 * read it.
 */
export function useStoreSearch({
  household,
  place = null,
  chains = false,
  markPrices = false,
  listBeforeTyping = true,
  maxResults = 10,
}: StoreSearchOptions = {}) {
  const unavailable = useUnavailableReason();
  const isOffline = unavailable !== null;
  const { stores: usualStores } = useUsualStores(household?.homeId ?? null, {
    skip: !household,
  });
  // The stores the device holds: its owners' labels, and those usual stores name.
  const heldStores: FoundStore[] = useAllHeldStores();
  const chainIndex = useChainIndex();
  const [searchStores, named] = useLazyQuery(SearchStoresDocument, {
    refetchOn: false,
  });

  // Online, the full catalog is searched; offline, the held stores answer.
  const byName = useAutocompleteSearch<FoundStore>({
    search: term => {
      if (place) return;
      onFailedRead(
        searchStores({
          variables: { search: term, first: 20, withPrices: markPrices },
        }),
        error => logger.warn('Store search failed', error),
      );
    },
    getResults: () =>
      named.data?.storesConnection.edges.map(edge =>
        withChain(edge.node, chainIndex),
      ) ?? [],
    loading: named.loading,
    keyExtractor: store => store.id,
    minChars: MIN_TERM,
    debounceMs: DEBOUNCE_MS,
    requiresNetwork: true,
    fallbackItems: heldStores,
    filterFallback: filterByName,
    maxResults,
  });

  const typed = useDebouncedValue(byName.searchTerm.trim(), DEBOUNCE_MS);
  const search = typed.length >= MIN_TERM ? typed : null;
  const nearby = useQuery(
    StorePlacesDocument,
    place && !isOffline
      ? {
          variables: {
            input: {
              near: place.point ? { point: place.point } : { zip: place.zip },
              // Unnamed, the server lists what groceries come from; a typed
              // name says what is wanted, whatever kind of shop it is.
              ...(search && {
                search,
                storePlaceCategories: EVERY_KIND_OF_SHOP,
              }),
            },
            withPrices: markPrices,
          },
          // The default policy asks again on each visit, since a place picked
          // after the persisted answer is a held store now. No resync: it would
          // re-ask for a list nobody is reading.
          refetchOn: false,
        }
      : skipToken,
  );

  const added = new Set(usualStores?.map(row => row.key));
  const storeFound = (store: FoundStore, distanceKm: number | null) => {
    const option = storeOption(store, {
      distanceKm,
      hasPrices: !!store.hasCollectedPrices || !!store.priceStandIn,
    });
    return { ...option, added: added.has(option.key) };
  };

  // A skipped query keeps its last answer, so only the active one is read.
  // Offline no place is searched near: what the device holds answers.
  const places = place && !isOffline ? nearby.data?.storePlaces ?? null : null;
  const heldByName: FoundStore[] =
    isOffline || (!place && (search || listBeforeTyping))
      ? byName.displayItems
      : [];
  const stores: FoundOption[] = places
    ? places.flatMap(({ store, placeId, name, address, distanceKm }) => {
        if (store)
          return [storeFound(withChain(store, chainIndex), distanceKm)];
        return placeId
          ? [placeOption({ placeId, name, address, distanceKm })]
          : [];
      })
    : heldByName.map(store => storeFound(store, null));
  const chainsNamed = new Map<string, StoreOption>();
  const heldFound: FoundStore[] = places
    ? places.flatMap(({ store }) => (store ? withChain(store, chainIndex) : []))
    : heldByName;
  for (const { chain } of chains && search ? heldFound : []) {
    if (chain && search && matchesTerm(chain, search, ['name'])) {
      const option = chainOption(chain);
      chainsNamed.set(option.key, { ...option, added: added.has(option.key) });
    }
  }

  const term = byName.searchTerm.trim();
  // Offline, and in a field until a term is long enough to search, the device
  // answers: the household's own stores first, narrowed by the term. A field
  // that offers no chains can't take one the household keeps whole.
  const deviceAnswers =
    isOffline || (!place && listBeforeTyping && term.length < MIN_TERM);
  const usualHeld =
    deviceAnswers && usualStores
      ? filterByTerm(usualStores, byName.searchTerm, [
          ({ choice }) => (choice.store ?? choice.chain).name,
        ]).filter(({ choice }) => chains || choice.store)
      : [];
  const usualKeys = new Set(usualHeld.map(option => option.key));

  const options: FoundOption[] = deviceAnswers
    ? [...usualHeld, ...stores.filter(option => !usualKeys.has(option.key))]
    : [...chainsNamed.values(), ...stores];
  const pending = place ? nearby.loading : byName.searchPending;
  const refusal = place?.zip ? getTopLevelGraphQLError(nearby.error) : null;

  return {
    term: byName.searchTerm,
    setTerm: byName.handleSearchTermChange,
    clearTerm: () => {
      byName.setSearchTerm('');
    },
    /** Chains first, then stores and places; the stores held while the device answers. */
    options,
    /** The attribution a listed place carries; shown while one is listed. */
    credit: places?.find(row => row.credit)?.credit ?? null,
    /** A list has answered: nearby stores, or a search of two letters or more. */
    answered: place ? !!nearby.data && !nearby.loading : !!search && !pending,
    loading: place ? nearby.loading && !nearby.data : byName.isLoading,
    /**
     * The typed name a new store would take, once its search has answered and
     * no store of that name without an address is listed: a new one has no
     * address, so a branch of the name is another shop (the API's matchKey).
     */
    unlistedName:
      term.length >= MIN_TERM &&
      !pending &&
      !options.some(
        option =>
          option.choice.store &&
          !option.address &&
          option.choice.store.name.trim().toLowerCase() === term.toLowerCase(),
      )
        ? term
        : null,
    /** The zip searched near is not one the API has on file. */
    zipRefused: refusal?.code === ErrorCode.ValidationFailed,
    /** Why only the held stores were searched; null when the API was asked. */
    unavailable,
  };
}
