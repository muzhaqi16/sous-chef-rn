import { fireEvent, screen } from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import {
  EdgeServer,
  renderOnDevice,
  renderScreenOnDevice,
  standIn,
  standInText,
} from '#/test-utils/builders/renderOnDevice';
import { aListLine, aShoppingList } from '#/test-utils/builders/shoppingList';
import {
  ALDI,
  GIANT_EAGLE,
  storesCompared,
  theComparedReference,
  type ComparedStoreSeed,
} from '#/test-utils/builders/storeSavings';
import { ListStatus, StoreLineMatch } from '#graphql/generated/schemaTypes';
import { toastService } from '#services/toastService';
import { formatMonthDay } from '#utils/formatters/date';
import { ListSavingsDocument } from '#features/shoppingList/hooks/useListSavings.generated';
import { ListSavingsSection } from '#features/shoppingList/components/listBudget/ListSavingsSection';
import {
  UpdateShoppingListDocument,
  UpdateShoppingListItemDocument,
} from '#features/shoppingList/graphql/shoppingList.generated';
import { shoppingListTestIDs } from '#features/shoppingList/testIDs';
import { translateIn } from '#i18n';
import { resetSessionScopedStores } from '#store/sessionScopedStores';
import { shoppingListDetailScreens } from '../registration';

const t = translateIn('shoppingList');

// Keeping the screen awake is the device's.
jest.mock('@sayem314/react-native-keep-awake', () => ({
  useKeepAwake: () => undefined,
}));

const usd = (amount: number) => ({ amount, currencyCode: 'USD' });

const milk = aListLine({ id: 'l-milk', name: 'Milk', version: 1 });
const bacon = aListLine({ id: 'l-bacon', name: 'Bacon', version: 1 });
const oil = aListLine({ id: 'l-oil', name: 'Olive oil', version: 1 });
const saffron = aListLine({ id: 'l-saffron', name: 'Saffron', version: 1 });
const SEEN = '2026-10-18T12:00:00.000Z';

/** ALDI against Giant Eagle, the list's store, and one that prices no line. */
const STORES: ComparedStoreSeed[] = [
  {
    store: GIANT_EAGLE,
    isListStore: true,
    prices: [
      { line: milk, price: usd(3.49) },
      { line: bacon, price: usd(7.49) },
      { line: oil, price: usd(9.99) },
      { line: saffron, price: usd(12.99) },
    ],
  },
  {
    store: null,
    chain: { id: 'c-kroger', name: 'Kroger' },
    prices: [{ line: milk, price: usd(3.29) }],
  },
  { store: { id: 's-fresh', name: 'Fresh Market' }, prices: [] },
  {
    store: ALDI,
    total: usd(52),
    saving: { amount: 8, coveredLines: 7 },
    pricesFrom: {
      store: { id: 's-aldi-w', name: 'ALDI Wilkinsburg' },
      km: 6.4,
    },
    prices: [
      { line: milk, price: usd(2.99) },
      {
        line: bacon,
        match: StoreLineMatch.Similar,
        price: usd(5.99),
        product: {
          id: 'i-af',
          name: 'Appleton Farms Bacon',
          size: { weight: 12, unit: 'oz' },
        },
      },
      {
        line: oil,
        match: StoreLineMatch.Estimated,
        price: usd(8.49),
        lastSeen: SEEN,
      },
      { line: saffron, match: StoreLineMatch.None, price: null },
    ],
  },
];

const comparing = () =>
  new EdgeServer().answers(ListSavingsDocument, storesCompared(STORES));

interface Shopper {
  storeMode?: boolean;
  /** They share another person's list; false may only look at it. */
  mayTick?: boolean;
  /** The option open: ALDI's store unless said. */
  storeKey?: string;
  status?: ListStatus;
}

/**
 * A device holding list-1's lines, kept for Giant Eagle, for someone reading
 * imperial: their own list, unless `mayTick` says it is shared with them.
 */
const onDevice = (
  server: EdgeServer,
  { storeMode = true, mayTick, status }: Shopper = {},
) => ({
  seed: [
    anAccount({
      id: 'u1',
      readsIn: 'IMPERIAL',
      pricesOn: true,
      settings: { isStoreModeEnabled: storeMode },
    }),
    aShoppingList({
      id: 'list-1',
      store: GIANT_EAGLE,
      status,
      lines: [milk, bacon, oil, saffron],
      ...(mayTick === undefined
        ? { owner: { id: 'u1', name: 'Sam' } }
        : { collaborators: [{ personId: 'u1', canMarkPurchased: mayTick }] }),
    }),
    theComparedReference(STORES),
  ],
  link: server.link,
});

/** The screen on ALDI, once the comparison it reads has answered. */
const openScreen = async (shopper: Shopper = {}) => {
  const server = comparing();
  renderScreenOnDevice(
    shoppingListDetailScreens.StoreSavingsItems,
    {
      name: 'StoreSavingsItems',
      params: {
        listId: 'list-1',
        storeKey: shopper.storeKey ?? 'store:s-aldi',
      },
    },
    {
      ...onDevice(server, shopper),
      screens: {
        ItemDetail: standIn,
        StoreMode: shoppingListDetailScreens.StoreMode,
      },
    },
  );
  await server.answered(ListSavingsDocument);
  return server;
};

beforeEach(() => {
  jest.clearAllMocks();
  resetSessionScopedStores();
});

describe('StoreSavingsItems', () => {
  it("prices ALDI's lines against Giant Eagle's, each as the server judged it", async () => {
    await openScreen();

    expect(
      screen.getByText('Prices from ALDI Wilkinsburg, 4 mi away'),
    ).toBeTruthy();
    // Same: the price, the list store's, and the gap.
    expect(screen.getByText('$2.99')).toBeTruthy();
    expect(
      screen.getByText("$3.49 at your list's store · $0.50 cheaper"),
    ).toBeTruthy();
    // Similar: the badge and the product priced.
    expect(screen.getByText('Similar')).toBeTruthy();
    expect(screen.getByText('Appleton Farms Bacon · 12 oz')).toBeTruthy();
    expect(
      screen.getByText("$7.49 at your list's store · $1.50 cheaper"),
    ).toBeTruthy();
    // Estimated and stale: why it's estimated, no gap, and when it was seen.
    expect(screen.getByText('Estimated')).toBeTruthy();
    expect(screen.getByText("A typical price, not this store's")).toBeTruthy();
    expect(screen.getByText("$9.99 at your list's store")).toBeTruthy();
    expect(
      screen.getByText(`Last seen ${formatMonthDay(new Date(SEEN))}`),
    ).toBeTruthy();
    // None: no amount.
    expect(screen.getByText('No price')).toBeTruthy();
  });

  it('opens on the answer the section was given, asking nothing more', async () => {
    const server = comparing();
    renderOnDevice(<ListSavingsSection listId="list-1" homeId="home-1" />, {
      ...onDevice(server),
      screens: {
        StoreSavingsItems: shoppingListDetailScreens.StoreSavingsItems,
      },
    });
    await server.answered(ListSavingsDocument);

    fireEvent.press(screen.getByText('ALDI Banksville'));

    expect(screen.getByText('Milk')).toBeVisible();
    expect(server.requestsFor(ListSavingsDocument)).toHaveLength(1);
  });

  it('is shopped here in store mode, the list still kept for its own store', async () => {
    const server = await openScreen();

    fireEvent.press(screen.getByTestId(shoppingListTestIDs.shopHere));

    // The household's ALDI, though its prices come from another branch.
    expect(
      screen.getByText(
        t('shoppingListScreens.storeMode.atStore', { store: ALDI.name }),
      ),
    ).toBeVisible();
    fireEvent.press(screen.getByLabelText('Milk'));
    await server.receives(UpdateShoppingListItemDocument);

    expect(server.requestsFor(UpdateShoppingListItemDocument)).toMatchObject([
      {
        input: {
          id: 'l-milk',
          purchaseTracking: { isPurchased: true, storeId: ALDI.id },
        },
      },
    ]);
    expect(server.requestsFor(UpdateShoppingListDocument)).toEqual([]);
  });

  it.each<[string, Shopper, string, boolean]>([
    [
      'is offered to a member who may tick, though it prices no line yet',
      { mayTick: true, storeKey: 'store:s-fresh' },
      t('listSavings.notEnoughPrices'),
      true,
    ],
    ['is not offered to one who may not', { mayTick: false }, 'Milk', false],
    ['is not offered with store mode off', { storeMode: false }, 'Milk', false],
    [
      'is not offered for a whole chain, which names no store',
      { storeKey: 'chain:c-kroger' },
      'Milk',
      false,
    ],
  ])('shopping here %s', async (_, shopper, shows, offered) => {
    await openScreen(shopper);

    // What it knows of the prices shows either way.
    expect(screen.getByText(shows)).toBeVisible();
    const button = screen.queryByTestId(shoppingListTestIDs.shopHere);
    if (offered) expect(button).toBeVisible();
    else expect(button).toBeNull();
  });

  it('is shopped here only once a completed list is restored, saying so', async () => {
    await openScreen({ status: ListStatus.Completed });

    const button = screen.getByTestId(shoppingListTestIDs.shopHere);
    expect(button).toBeDisabled();
    fireEvent.press(button);

    expect(toastService.info).toHaveBeenCalledWith(
      t('shoppingListScreen.restoreToChange'),
    );
    expect(screen.getByText('Milk')).toBeVisible();
  });

  it("opens a line's detail", async () => {
    await openScreen();

    fireEvent.press(screen.getByText('Milk'));

    expect(
      screen.getByText(
        standInText('ItemDetail', { listId: 'list-1', itemId: 'l-milk' }),
      ),
    ).toBeVisible();
  });
});
