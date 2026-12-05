import { act } from '@testing-library/react-native';
import { renderHookWithApollo } from '#/test-utils/apolloMockProvider';
import {
  dropReplicaForSeeds,
  landListRows,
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
import type { UsualStore_RowFragment } from '#entities/store/store.generated';
import { UsualStoreSource } from '#graphql/generated/schemaTypes';
import { storeChoiceName } from '#domain/stores';
import { t } from '#i18n';
import { useUsualStores } from '#features/catalog/hooks/useUsualStores';

/** An instant `days` before now: the 90-day window reads the real clock. */
const daysAgo = (days: number) =>
  new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();

const GIANT_EAGLE_CHAIN: NonNullable<UsualStore_RowFragment['chain']> = {
  __typename: 'StoreChain',
  id: 'chain-ge',
  name: 'Giant Eagle',
};

const giantEagle = (
  id = 's1',
  name = 'Giant Eagle Banksville',
  overrides: Parameters<typeof usualStoreRow>[1] = {},
) =>
  usualStoreRow(
    namedStore(id, name, {
      address: '1 Banksville Rd',
      chain: GIANT_EAGLE_CHAIN,
    }),
    {
      addedVia: UsualStoreSource.Receipt,
      lastUsedAt: daysAgo(43),
      ...overrides,
    },
  );

const anyAldi = usualStoreRow(null, {
  lastUsedAt: daysAgo(38),
  chain: { __typename: 'StoreChain', id: 'chain-aldi', name: 'ALDI' },
});

const render = (homeId: string | null = 'home-1') =>
  renderHookWithApollo(() => useUsualStores(homeId), { operationMocks: [] });

const names = (rows: ReturnType<typeof useUsualStores>['stores']) =>
  rows?.map(row => storeChoiceName(row.choice, t));

beforeEach(() => {
  openReplicaForSeeds();
  signInStoreOwner();
});
afterEach(dropReplicaForSeeds);

describe('useUsualStores', () => {
  it("reads the household's usual stores from its rows", () => {
    const row = giantEagle();
    landStores({ usualStores: [row] });
    holdStoreScopes();

    const { result } = render();

    expect(result.current.stores).toEqual([
      {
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
        lastUsedAt: row.lastUsedAt,
      },
    ]);
    expect(result.current.loading).toBe(false);
  });

  it('names a whole chain as any of its stores, with no address', () => {
    landStores({ usualStores: [anyAldi] });
    holdStoreScopes();

    const { result } = render();

    const [row] = result.current.stores ?? [];
    expect(row).toMatchObject({
      key: 'chain:chain-aldi',
      choice: { chain: { id: 'chain-aldi', name: 'ALDI' } },
      address: null,
    });
    expect(row && storeChoiceName(row.choice, t)).toBe('ALDI (any store)');
  });

  it('puts pinned stores first, then compared ones, then the most recently used', () => {
    landStores({
      usualStores: [
        giantEagle('s1', 'Giant Eagle Banksville', {
          lastUsedAt: daysAgo(180),
        }),
        anyAldi,
        giantEagle('s2', 'Kroger Banksville', {
          pinned: true,
          lastUsedAt: daysAgo(210),
        }),
        giantEagle('s3', 'Giant Eagle Market District', {
          lastUsedAt: daysAgo(35),
        }),
      ],
    });
    holdStoreScopes();

    const { result } = render();

    expect(names(result.current.stores)).toEqual([
      'Kroger Banksville',
      'Giant Eagle Market District',
      'ALDI (any store)',
      'Giant Eagle Banksville',
    ]);
  });

  it('reads only its owner’s usual stores', () => {
    landStores({
      usualStores: [
        giantEagle(),
        giantEagle('s2', 'Kroger', { ownerHomeId: 'home-2' }),
        giantEagle('s3', 'Mine', { ownerHomeId: null, ownerUserId: 'user-1' }),
      ],
    });
    holdStoreScopes({ homes: ['home-1', 'home-2'] });

    const { result } = render();

    expect(names(result.current.stores)).toEqual(['Giant Eagle Banksville']);
  });

  it("reads the person's only household's usual stores when no household is named", () => {
    landStores({ usualStores: [giantEagle()] });
    holdStoreScopes({ homes: ['home-1'] });

    const { result } = render(null);

    expect(names(result.current.stores)).toEqual(['Giant Eagle Banksville']);
  });

  it("reads the person's own with no household named and two of them", () => {
    landStores({
      usualStores: [
        giantEagle(),
        giantEagle('s3', 'Mine', { ownerHomeId: null, ownerUserId: 'user-1' }),
      ],
    });
    holdStoreScopes({ homes: ['home-1', 'home-2'] });

    const { result } = render(null);

    expect(names(result.current.stores)).toEqual(['Mine']);
  });

  it("names its store by the store's held row, so a rename shows at once", () => {
    landStores({ usualStores: [giantEagle()] });
    holdStoreScopes();
    const { result } = render();

    act(() => {
      landStores({ stores: [storeRow({ id: 's1', name: 'Corner Grocer' })] });
    });

    expect(names(result.current.stores)).toEqual(['Corner Grocer']);
  });

  it("is not read until the owner's scope is held", () => {
    landStores({ usualStores: [giantEagle()] });

    const { result } = render();

    expect(result.current.stores).toBeNull();
    expect(result.current.loading).toBe(true);
  });

  it('reads nothing while skipped', () => {
    landStores({ usualStores: [giantEagle()] });
    holdStoreScopes();

    const { result } = renderHookWithApollo(
      () => useUsualStores('home-1', { skip: true }),
      { operationMocks: [] },
    );

    expect(result.current.stores).toBeNull();
    expect(result.current.loading).toBe(false);
  });
});

describe("a usual store one of its owner's lists targets", () => {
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

  it('is compared however long it went unused', () => {
    listTargeting('home-1');
    landStores({
      usualStores: [
        giantEagle('s1', 'Giant Eagle', { lastUsedAt: daysAgo(120) }),
      ],
    });
    holdStoreScopes();

    const { result } = render();

    expect(result.current.stores?.[0]?.compared).toBe(true);
  });

  it("is not compared for another household's list", () => {
    listTargeting('home-2');
    landStores({
      usualStores: [
        giantEagle('s1', 'Giant Eagle', { lastUsedAt: daysAgo(120) }),
      ],
    });
    holdStoreScopes();

    const { result } = render();

    expect(result.current.stores?.[0]?.compared).toBe(false);
  });
});
