import { makeCache } from '#apollo/cache';
import {
  recordMock,
  renderHookWithApollo,
} from '#/test-utils/apolloMockProvider';
import { drainTimers } from '#/test-utils/drainTimers';
import {
  dropReplicaForSeeds,
  landListRows,
  openReplicaForSeeds,
} from '#/test-utils/listRowSeed';
import { UsualStoreSource } from '#graphql/generated/schemaTypes';
import { storeChoiceName } from '#domain/stores';
import { t } from '#i18n';
import { writeUsualStores } from '#entities/store/usualStores';
import { useUsualStores } from '#features/catalog/hooks/useUsualStores';
import { UsualStoresDocument } from '#entities/store/usualStores.generated';

/** An instant `days` before now: the 90-day window reads the real clock. */
const daysAgo = (days: number) =>
  new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();

const giantEagle = {
  id: 'home-1:s1',
  addedVia: UsualStoreSource.Receipt,
  pinned: false,
  lastUsedAt: daysAgo(43),
  store: {
    id: 's1',
    name: 'Giant Eagle Banksville',
    address: '1 Banksville Rd',
    chain: { id: 'chain-ge', name: 'Giant Eagle' },
  },
  chain: { id: 'chain-ge', name: 'Giant Eagle' },
};
const anyAldi = {
  id: 'home-1:chain-aldi',
  addedVia: UsualStoreSource.Picked,
  pinned: false,
  lastUsedAt: daysAgo(38),
  store: null,
  chain: { id: 'chain-aldi', name: 'ALDI' },
};

const answering = (usualStores: object[]) =>
  recordMock(UsualStoresDocument, { data: { usualStores } });

const render = (
  mock: ReturnType<typeof answering>['mock'],
  fetchPolicy: 'cache-first' | 'cache-and-network' = 'cache-and-network',
  cache = makeCache(),
) =>
  renderHookWithApollo(() => useUsualStores('home-1', { fetchPolicy }), {
    cache,
    operationMocks: [mock],
  });

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

describe('useUsualStores', () => {
  it("reads the household's stores as rows", async () => {
    const query = answering([giantEagle]);
    const { result } = render(query.mock);

    await drainTimers();
    expect(result.current.stores).toHaveLength(1);
    expect(query.fired).toEqual([{ homeId: 'home-1' }]);
    expect(result.current.stores?.[0]).toEqual({
      key: 'store:s1',
      choice: { store: { id: 's1', name: 'Giant Eagle Banksville' } },
      address: '1 Banksville Rd',
      storeNumber: null,
      distanceKm: null,
      added: true,
      hasPrices: false,
      pinned: false,
      compared: true,
      addedVia: UsualStoreSource.Receipt,
      lastUsedAt: giantEagle.lastUsedAt,
    });
  });

  it('names a whole chain as any of its stores, with no address', async () => {
    const { result } = render(answering([anyAldi]).mock);

    await drainTimers();
    expect(result.current.stores).toHaveLength(1);
    const [row] = result.current.stores ?? [];
    expect(row).toMatchObject({
      key: 'chain:chain-aldi',
      choice: { chain: { id: 'chain-aldi', name: 'ALDI' } },
      address: null,
    });
    expect(row && storeChoiceName(row.choice, t)).toBe('ALDI (any store)');
  });

  it('puts pinned stores first, then compared ones, then the most recently used', async () => {
    const { result } = render(
      answering([
        {
          ...giantEagle,
          lastUsedAt: daysAgo(180),
        },
        anyAldi,
        {
          ...giantEagle,
          id: 'home-1:s2',
          pinned: true,
          lastUsedAt: daysAgo(210),
          store: { ...giantEagle.store, id: 's2', name: 'Kroger Banksville' },
        },
        {
          ...giantEagle,
          id: 'home-1:s3',
          lastUsedAt: daysAgo(35),
          store: {
            ...giantEagle.store,
            id: 's3',
            name: 'Giant Eagle Market District',
          },
        },
      ]).mock,
    );

    await drainTimers();
    expect(result.current.stores).toHaveLength(4);
    expect(
      result.current.stores?.map(row => storeChoiceName(row.choice, t)),
    ).toEqual([
      'Kroger Banksville',
      'Giant Eagle Market District',
      'ALDI (any store)',
      'Giant Eagle Banksville',
    ]);
  });

  it('shows the cached stores offline, with no error', async () => {
    const cache = makeCache();
    writeUsualStores(cache, 'home-1', [
      {
        __typename: 'UsualStore',
        ...anyAldi,
        chain: { __typename: 'StoreChain', ...anyAldi.chain },
      },
    ]);
    const offline = recordMock(UsualStoresDocument, {
      error: new Error('Network request failed'),
    });
    const { result } = render(offline.mock, 'cache-and-network', cache);

    await drainTimers();
    expect(offline.fired).toHaveLength(1);
    expect(
      result.current.stores?.map(row => storeChoiceName(row.choice, t)),
    ).toEqual(['ALDI (any store)']);
    expect(result.current.error).toBeUndefined();
    expect(result.current.loading).toBe(false);
  });

  it('says nothing is read yet while the first answer is on its way', () => {
    const { result } = render(answering([]).mock);

    expect(result.current.stores).toBeNull();
    expect(result.current.loading).toBe(true);
  });
});

describe("a usual store one of its owner's lists targets", () => {
  beforeEach(openReplicaForSeeds);
  afterEach(dropReplicaForSeeds);

  const listTargeting = (homeId: string) =>
    landListRows([
      {
        table: 'shopping_list',
        row: {
          __typename: 'ShoppingList',
          id: `list-${homeId}`,
          version: 1,
          homeId,
          targetStore: { __typename: 'Store', id: 's1', name: 'Giant Eagle' },
        },
      },
    ]);

  it('is compared however long it went unused', async () => {
    listTargeting('home-1');
    const { result } = render(
      answering([{ ...giantEagle, lastUsedAt: daysAgo(120) }]).mock,
    );

    await drainTimers();
    expect(result.current.stores?.[0]?.compared).toBe(true);
  });

  it("is not compared for another household's list", async () => {
    listTargeting('home-2');
    const { result } = render(
      answering([{ ...giantEagle, lastUsedAt: daysAgo(120) }]).mock,
    );

    await drainTimers();
    expect(result.current.stores?.[0]?.compared).toBe(false);
  });
});
