import { act } from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import { aHome } from '#/test-utils/builders/home';
import { renderHookOnDevice } from '#/test-utils/builders/renderOnDevice';
import { seedDevice, type Seed } from '#/test-utils/builders/seed';
import { aShoppingList } from '#/test-utils/builders/shoppingList';
import {
  aStore,
  aUsualStore,
  type UsualStoreSeed,
} from '#/test-utils/builders/store';
import { storeChoiceName } from '#domain/stores';
import { translateIn } from '#i18n';
import { useUsualStores } from '../useUsualStores';

const t = translateIn('catalog');

/** An instant `days` before now: the 90-day window reads the real clock. */
const daysAgo = (days: number) =>
  new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();

const GIANT_EAGLE = { id: 'chain-ge', name: 'Giant Eagle' };

/** A Giant Eagle the household found by receipt, last used 43 days ago. */
const giantEagle = (
  id = 's1',
  name = 'Giant Eagle Banksville',
  more: Omit<UsualStoreSeed, 'store'> = {},
) =>
  aUsualStore({
    store: { id, name, address: '1 Banksville Rd', chain: GIANT_EAGLE },
    addedVia: 'RECEIPT',
    lastUsedAt: daysAgo(43),
    ...more,
  });

const anyAldi = aUsualStore({
  chain: { id: 'chain-aldi', name: 'ALDI' },
  lastUsedAt: daysAgo(38),
});

/** The person, in `homes`, each read in full. */
const inHomes = (...homes: string[]): Seed[] => [
  anAccount({ id: 'user-1' }),
  ...homes.map(id => aHome({ id })),
];

const renderStores = (
  seed: readonly Seed[],
  homeId: string | null = 'home-1',
  skip = false,
) =>
  renderHookOnDevice(() => useUsualStores(homeId, { skip }), { seed }).result;

const names = (result: { current: ReturnType<typeof useUsualStores> }) =>
  result.current.stores?.map(row => storeChoiceName(row.choice, t));

describe('useUsualStores', () => {
  it("reads the household's usual stores, each as a row shows it", () => {
    const result = renderStores([...inHomes('home-1'), giantEagle()]);

    expect(result.current.stores).toEqual([
      {
        key: 'store:s1',
        choice: { store: { id: 's1', name: 'Giant Eagle Banksville' } },
        address: '1 Banksville Rd',
        storeNumber: null,
        distanceKm: null,
        added: true,
        hasPrices: false,
        isPinned: false,
        compared: true,
        addedVia: 'RECEIPT',
        lastUsedAt: expect.any(String),
      },
    ]);
    expect(result.current.loading).toBe(false);
  });

  it('names a whole chain as any of its stores, with no address', () => {
    const result = renderStores([...inHomes('home-1'), anyAldi]);

    const [row] = result.current.stores ?? [];
    expect(row).toMatchObject({
      key: 'chain:chain-aldi',
      choice: { chain: { id: 'chain-aldi', name: 'ALDI' } },
      address: null,
    });
    expect(names(result)).toEqual(['ALDI (any store)']);
  });

  it('puts pinned stores first, then compared ones, then the most recently used', () => {
    const result = renderStores([
      ...inHomes('home-1'),
      giantEagle('s1', 'Giant Eagle Banksville', { lastUsedAt: daysAgo(180) }),
      anyAldi,
      giantEagle('s2', 'Kroger Banksville', {
        isPinned: true,
        lastUsedAt: daysAgo(210),
      }),
      giantEagle('s3', 'Giant Eagle Market District', {
        lastUsedAt: daysAgo(35),
      }),
    ]);

    expect(names(result)).toEqual([
      'Kroger Banksville',
      'Giant Eagle Market District',
      'ALDI (any store)',
      'Giant Eagle Banksville',
    ]);
  });

  it.each([
    ['the named household’s', 'home-1', ['home-1', 'home-2'], ['Giant Eagle']],
    [
      'with none named, the only household’s',
      null,
      ['home-1'],
      ['Giant Eagle'],
    ],
    [
      'with none named and two households, the person’s own',
      null,
      ['home-1', 'home-2'],
      ['Mine'],
    ],
  ])('reads only its owner’s: %s', (_, homeId, homes, read) => {
    const result = renderStores(
      [
        ...inHomes(...homes),
        giantEagle('s1', 'Giant Eagle'),
        giantEagle('s2', 'Kroger', { home: 'home-2' }),
        giantEagle('s3', 'Mine', { home: null }),
      ],
      homeId,
    );

    expect(names(result)).toEqual(read);
  });

  it("names its store by the store's held row, so a rename shows at once", () => {
    const result = renderStores([...inHomes('home-1'), giantEagle()]);

    act(() => {
      seedDevice(aStore({ id: 's1', name: 'Corner Grocer' }));
    });

    expect(names(result)).toEqual(['Corner Grocer']);
  });

  it("is not read until the owner's scope is held", () => {
    const result = renderStores([anAccount({ id: 'user-1' }), giantEagle()]);

    expect(result.current.stores).toBeNull();
    expect(result.current.loading).toBe(true);
  });

  it('reads nothing while skipped', () => {
    const result = renderStores(
      [...inHomes('home-1'), giantEagle()],
      'home-1',
      true,
    );

    expect(result.current.stores).toBeNull();
    expect(result.current.loading).toBe(false);
  });

  it.each([
    [
      'its owner’s list is compared however long it went unused',
      'home-1',
      true,
    ],
    ['another household’s list is not compared for it', 'home-2', false],
  ])('a usual store targeted by %s', (_, listHome, compared) => {
    const result = renderStores([
      ...inHomes('home-1'),
      aShoppingList({
        id: 'list-1',
        home: { id: listHome, name: 'Home' },
        store: { id: 's1', name: 'Giant Eagle' },
      }),
      giantEagle('s1', 'Giant Eagle', { lastUsedAt: daysAgo(120) }),
    ]);

    expect(result.current.stores?.[0]?.compared).toBe(compared);
  });
});
