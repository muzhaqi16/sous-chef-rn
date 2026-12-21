import { act } from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import { aRefusal } from '#/test-utils/builders/edgeServer';
import { aHome } from '#/test-utils/builders/home';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import type { Seed } from '#/test-utils/builders/seed';
import { aStore, aUsualStore } from '#/test-utils/builders/store';
import { StorePlaceCategory } from '#graphql/generated/schemaTypes';
import { SearchStoresDocument } from '#operations/store/store.generated';
import { useStore } from '#store';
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

/** The household, which already shops at Giant Eagle Banksville. */
const household = (...more: Seed[]): Seed[] => [
  anAccount({ id: 'user-1' }),
  aHome({ id: 'home-1' }),
  aUsualStore({ store: banksville, addedVia: 'RECEIPT' }),
  ...more,
];

/** A store on file, as the search near a place lists one. */
const heldAt = (
  distanceKm: number,
  store: { id: string; name: string; address: string | null },
) => ({
  placeId: null,
  name: store.name,
  address: store.address,
  credit: null,
  distanceKm,
  store,
});

const renderSearch = (
  server: EdgeServer,
  place: StoreSearchPlace | null = null,
  seed = household(),
) =>
  renderHookOnDevice(
    () =>
      useStoreSearch({ household: { homeId: 'home-1' }, place, chains: true }),
    { seed, link: server.link },
  ).result;

type Result = ReturnType<typeof renderSearch>;

const type = (result: Result, text: string) => {
  act(() => {
    result.current.setTerm(text);
  });
};

/** The debounced search a term sends, sent and answered. */
async function searched(server: EdgeServer, document = SearchStoresDocument) {
  await server.requested(document);
  await server.answered(document);
}

afterEach(() => {
  useStore.setState({ isOnline: true });
});

describe('useStoreSearch', () => {
  it('lists the stores near a zip, nearest first, the new ones included', async () => {
    const server = new EdgeServer().answers(StorePlacesDocument, {
      storePlaces: [heldAt(1.2, banksville), heldAt(6.4, wilkinsburg)],
    });
    const result = renderSearch(server, { zip: '15220' });

    await server.answered(StorePlacesDocument);

    expect(server.requestsFor(StorePlacesDocument)).toEqual([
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
    const server = new EdgeServer().answers(SearchStoresDocument, {
      storesConnection: { edges: [{ node: wilkinsburg }] },
    });
    const result = renderSearch(server);

    type(result, 'aldi');
    await searched(server);

    // Only the picker marks priced stores.
    expect(server.requestsFor(SearchStoresDocument)).toEqual([
      { search: 'aldi', first: 20, withPrices: false },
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
    const server = new EdgeServer()
      .answers(StorePlacesDocument, {
        storePlaces: [heldAt(6.4, wilkinsburg)],
      })
      .answers(SearchStoresDocument, { storesConnection: { edges: [] } });
    const result = renderSearch(server, { point: { lat: 40.44, lng: -79.99 } });
    await server.answered(StorePlacesDocument);

    type(result, 'aldi');
    await server.requested(StorePlacesDocument, 2);

    expect(server.requestsFor(StorePlacesDocument)).toContainEqual({
      input: {
        near: { point: { lat: 40.44, lng: -79.99 } },
        search: 'aldi',
        storePlaceCategories: Object.values(StorePlaceCategory),
      },
      withPrices: false,
    });
    expect(server.requestsFor(SearchStoresDocument)).toEqual([]);
  });

  // The first hundred stores by name are not "near you".
  it('lists no held stores before a term when asked not to', () => {
    const { result } = renderHookOnDevice(
      () =>
        useStoreSearch({
          household: { homeId: 'home-1' },
          listBeforeTyping: false,
        }),
      { seed: household(aStore({ id: 'label-1', name: 'Corner Grocer' })) },
    );

    expect(result.current.options).toEqual([]);
    expect(result.current.answered).toBe(false);
  });

  it('offers no name and asks nothing for one character', () => {
    const server = new EdgeServer();
    const result = renderSearch(server);

    type(result, 'a');

    expect(server.received).toEqual([]);
    expect(result.current.answered).toBe(false);
    expect(result.current.unlistedName).toBeNull();
  });

  describe('a place nobody has picked', () => {
    const saveALot = {
      placeId: 'osm:node/7',
      store: null,
      name: 'Save-A-Lot',
      address: 'Stoner Way',
      distanceKm: 1.8,
      credit: '© OpenStreetMap contributors',
    };

    it('is listed among the stores in the order the search gave, with its credit', async () => {
      const server = new EdgeServer().answers(StorePlacesDocument, {
        storePlaces: [saveALot, heldAt(2.5, banksville)],
      });
      const result = renderSearch(server, { zip: '15221' });

      await server.answered(StorePlacesDocument);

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
      expect(result.current.credit).toBe('© OpenStreetMap contributors');
    });

    it('is the only credit: stores on file alone carry none', async () => {
      const server = new EdgeServer().answers(StorePlacesDocument, {
        storePlaces: [heldAt(2.5, banksville)],
      });
      const result = renderSearch(server, { zip: '15221' });

      await server.answered(StorePlacesDocument);

      expect(result.current.credit).toBeNull();
    });
  });

  describe('offline', () => {
    beforeEach(() => {
      useStore.setState({ isOnline: false });
    });

    it("asks nothing, and lists the household's stores", async () => {
      const server = new EdgeServer();
      const result = renderSearch(server, { zip: '15220' });
      await act(async () => undefined);

      expect(server.received).toEqual([]);
      expect(result.current.unavailable).toBe('offline');
      expect(
        result.current.options.map(option => [option.key, option.added]),
      ).toEqual([['store:s-ge-b', true]]);
    });

    it('finds the stores the device holds by name, its own first', () => {
      const server = new EdgeServer();
      const result = renderSearch(
        server,
        null,
        household(
          aStore({ id: 'label-1', name: 'Giant Eagle Corner' }),
          aStore({ id: 'label-2', name: 'Corner Grocer' }),
        ),
      );

      type(result, 'giant');

      expect(server.received).toEqual([]);
      expect(
        result.current.options.map(option => [option.key, option.added]),
      ).toEqual([
        ['store:s-ge-b', true],
        ['store:label-1', false],
      ]);
    });

    it('offers the typed name when no held store has it', () => {
      const result = renderSearch(new EdgeServer());

      type(result, 'Corner Grocer');

      expect(result.current.options).toEqual([]);
      expect(result.current.unlistedName).toBe('Corner Grocer');
    });
  });

  it('reports a zip the API has no record of', async () => {
    const server = new EdgeServer().fails(
      StorePlacesDocument,
      aRefusal('VALIDATION_FAILED', { field: 'near.zip' }),
    );
    const result = renderSearch(server, { zip: '00000' });

    await server.answered(StorePlacesDocument);

    expect(result.current.zipRefused).toBe(true);
    expect(result.current.options).toEqual([]);
  });
});
