import { GraphQLError } from 'graphql';
import { act } from '@testing-library/react-native';
import { useStore } from '#store';
import {
  recordMock,
  renderHookWithApollo,
  type MockFor,
} from '#/test-utils/apolloMockProvider';
import { drainTimers } from '#/test-utils/drainTimers';
import {
  dropReplicaForSeeds,
  openReplicaForSeeds,
} from '#/test-utils/listRowSeed';
import {
  holdStoreScopes,
  landStores,
  namedStore,
  signInStoreOwner,
  storeRow,
  usualStoreRow,
} from '#/test-utils/fixtures/storeFixtures';
import {
  StorePlaceCategory,
  ErrorCode,
  UsualStoreSource,
} from '#graphql/generated/schemaTypes';
import { SearchStoresDocument } from '#operations/store/store.generated';
import {
  useStoreSearch,
  type StoreSearchPlace,
} from '#features/catalog/hooks/useStoreSearch';
import { StorePlacesDocument } from '#features/catalog/hooks/useStoreSearch.generated';

const aldiChain = { id: 'chain-aldi', name: 'ALDI' };
const wilkinsburg = {
  id: 's-aldi-w',
  name: 'ALDI Wilkinsburg',
  address: '401 Penn Ave, Wilkinsburg, PA',
  storeNumber: null,
  chain: aldiChain,
};
const banksville = {
  id: 's-ge-b',
  name: 'Giant Eagle Banksville',
  address: '1 Banksville Rd, Pittsburgh, PA',
  storeNumber: null,
  chain: { id: 'chain-ge', name: 'Giant Eagle' },
};

// The household already shops at Giant Eagle Banksville.
const withUsualStores = () => {
  landStores({
    usualStores: [
      usualStoreRow(
        namedStore(banksville.id, banksville.name, {
          address: banksville.address,
          chain: { __typename: 'StoreChain', ...banksville.chain },
        }),
        { addedVia: UsualStoreSource.Receipt },
      ),
    ],
  });
  holdStoreScopes();
};

/** A store on file, as the search lists one. */
const heldAt = (
  distanceKm: number,
  store: { name: string; address?: string | null },
) => ({
  placeId: null,
  name: store.name,
  address: store.address ?? null,
  credit: null,
  distanceKm,
  store,
});

const render = (
  place: StoreSearchPlace | null,
  mocks: ReturnType<typeof recordMock>['mock'][],
) =>
  renderHookWithApollo(
    () =>
      useStoreSearch({ household: { homeId: 'home-1' }, place, chains: true }),
    { operationMocks: mocks },
  );

const type = (
  result: { current: ReturnType<typeof useStoreSearch> },
  text: string,
) => {
  act(() => {
    result.current.setTerm(text);
  });
  act(() => {
    jest.advanceTimersByTime(300);
  });
};

beforeEach(() => {
  jest.useFakeTimers();
  openReplicaForSeeds();
  signInStoreOwner();
  withUsualStores();
});

afterEach(() => {
  jest.useRealTimers();
  useStore.setState({ isOnline: true });
  dropReplicaForSeeds();
});

describe('useStoreSearch', () => {
  it('lists the stores near a zip, nearest first, the new ones included', async () => {
    const nearby = recordMock(StorePlacesDocument, {
      data: {
        storePlaces: [heldAt(1.2, banksville), heldAt(6.4, wilkinsburg)],
      },
    });
    const { result } = render({ zip: '15220' }, [nearby.mock]);

    await drainTimers();
    expect(result.current.options).toHaveLength(2);
    expect(nearby.fired).toEqual([
      { input: { near: { zip: '15220' } }, withPrices: false },
    ]);
    expect(
      result.current.options.map(option => [
        option.key,
        option.distanceKm,
        option.added,
      ]),
    ).toEqual([
      ['store:s-ge-b', 1.2, true],
      ['store:s-aldi-w', 6.4, false],
    ]);
    expect(result.current.answered).toBe(true);
  });

  it('finds stores by name with their addresses, and offers the whole chain first', async () => {
    const search = recordMock(SearchStoresDocument, {
      data: { stores: { edges: [{ node: wilkinsburg }] } },
    });
    const { result } = render(null, [search.mock]);
    type(result, 'aldi');

    await drainTimers();
    expect(result.current.options).toHaveLength(2);
    // Only the picker marks priced stores.
    expect(search.fired).toEqual([
      { search: 'aldi', limit: 20, withPrices: false },
    ]);
    expect(result.current.options).toEqual([
      expect.objectContaining({
        key: 'chain:chain-aldi',
        choice: { chain: aldiChain },
      }),
      expect.objectContaining({
        key: 'store:s-aldi-w',
        address: '401 Penn Ave, Wilkinsburg, PA',
        distanceKm: null,
      }),
    ]);
    expect(result.current.unlistedName).toBe('aldi');
  });

  it('narrows the nearby stores by a term, with no name search besides', async () => {
    const nearby = recordMock(StorePlacesDocument, {
      data: { storePlaces: [heldAt(6.4, wilkinsburg)] },
    });
    const search = recordMock(SearchStoresDocument, {
      data: { stores: { edges: [] } },
    });
    const { result } = render({ point: { lat: 40.44, lng: -79.99 } }, [
      nearby.mock,
      search.mock,
    ]);
    type(result, 'aldi');

    await drainTimers();
    expect(nearby.fired).toContainEqual({
      input: {
        near: { point: { lat: 40.44, lng: -79.99 } },
        search: 'aldi',
        categories: Object.values(StorePlaceCategory),
      },
      withPrices: false,
    });
    expect(search.fired).toEqual([]);
  });

  // The first hundred stores by name are not "near you".
  it('lists no held stores before a term when asked not to', () => {
    landStores({
      stores: [storeRow({ id: 'label-1', name: 'Corner Grocer' })],
    });
    const { result } = renderHookWithApollo(
      () =>
        useStoreSearch({
          household: { homeId: 'home-1' },
          listBeforeTyping: false,
        }),
      { operationMocks: [] },
    );

    expect(result.current.options).toEqual([]);
    expect(result.current.answered).toBe(false);
  });

  it('asks nothing for one character', () => {
    const search = recordMock(SearchStoresDocument, {
      data: { stores: { edges: [] } },
    });
    const { result } = render(null, [search.mock]);
    type(result, 'a');

    expect(search.fired).toEqual([]);
    expect(result.current.answered).toBe(false);
    expect(result.current.unlistedName).toBeNull();
  });

  describe('a place nobody has picked', () => {
    const place = {
      placeId: 'osm:node/7',
      store: null,
      name: 'Save-A-Lot',
      address: 'Stoner Way',
      distanceKm: 1.8,
      credit: '© OpenStreetMap contributors',
    };

    it('lists it among the stores, in the order the search gave', async () => {
      const nearby = recordMock(StorePlacesDocument, {
        data: { storePlaces: [place, heldAt(2.5, banksville)] },
      });
      const { result } = render({ zip: '15221' }, [nearby.mock]);

      await drainTimers();
      expect(result.current.options).toEqual([
        expect.objectContaining({
          key: 'place:osm:node/7',
          choice: { place: { id: 'osm:node/7', name: 'Save-A-Lot' } },
          address: 'Stoner Way',
          distanceKm: 1.8,
          added: false,
        }),
        expect.objectContaining({ key: 'store:s-ge-b', added: true }),
      ]);
    });

    it('carries its credit while one is listed', async () => {
      const nearby = recordMock(StorePlacesDocument, {
        data: { storePlaces: [place] },
      });
      const { result } = render({ zip: '15221' }, [nearby.mock]);

      await drainTimers();
      expect(result.current.credit).toBe('© OpenStreetMap contributors');
    });

    it('has no credit over stores on file alone', async () => {
      const nearby = recordMock(StorePlacesDocument, {
        data: { storePlaces: [heldAt(2.5, banksville)] },
      });
      const { result } = render({ zip: '15221' }, [nearby.mock]);

      await drainTimers();
      expect(result.current.credit).toBeNull();
    });
  });

  it("asks nothing offline, and lists the household's stores", () => {
    useStore.setState({ isOnline: false });
    const nearby = recordMock(StorePlacesDocument, {
      data: { storePlaces: [] },
    });
    const { result } = render({ zip: '15220' }, [nearby.mock]);

    expect(nearby.fired).toEqual([]);
    expect(result.current.isOffline).toBe(true);
    expect(
      result.current.options.map(option => [option.key, option.added]),
    ).toEqual([['store:s-ge-b', true]]);
  });

  it('finds the stores the device holds by name offline, its own first', () => {
    useStore.setState({ isOnline: false });
    landStores({
      stores: [
        storeRow({ id: 'label-1', name: 'Giant Eagle Corner' }),
        storeRow({ id: 'label-2', name: 'Corner Grocer' }),
      ],
    });
    const search = recordMock(SearchStoresDocument, {
      data: { stores: { edges: [] } },
    });
    const { result } = render(null, [search.mock]);
    type(result, 'giant');

    expect(search.fired).toEqual([]);
    expect(
      result.current.options.map(option => [option.key, option.added]),
    ).toEqual([
      ['store:s-ge-b', true],
      ['store:label-1', false],
    ]);
  });

  it('offers the typed name offline when no held store has it', () => {
    useStore.setState({ isOnline: false });
    const { result } = render(null, []);
    type(result, 'Corner Grocer');

    expect(result.current.options).toEqual([]);
    expect(result.current.unlistedName).toBe('Corner Grocer');
  });

  it('reports a zip the API has no record of', async () => {
    const refused: MockFor<typeof StorePlacesDocument> = {
      request: { query: StorePlacesDocument, variables: () => true },
      result: {
        errors: [
          new GraphQLError('That is not a US zip code on file', {
            extensions: { code: ErrorCode.ValidationFailed, field: 'near.zip' },
          }),
        ],
      },
    };
    const { result } = render({ zip: '00000' }, [refused]);

    await drainTimers();
    expect(result.current.zipRefused).toBe(true);
    expect(result.current.options).toEqual([]);
  });
});
