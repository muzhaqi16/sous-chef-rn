import { act, fireEvent, screen } from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import { aDeviceProfile } from '#/test-utils/builders/deviceProfile';
import { seedDevice } from '#/test-utils/builders/seed';
import {
  EdgeServer,
  renderScreenOnDevice,
  standIn,
  standInText,
} from '#/test-utils/builders/renderOnDevice';
import { theReference } from '#/test-utils/builders/reference';
import { reachRead, reachReads, refuseReach } from '#/test-utils/builders/feed';
import {
  aListLine,
  aShoppingList,
  type ShoppingListLineSeed,
  type ShoppingListSeed,
} from '#/test-utils/builders/shoppingList';
import { controlNear } from '#/test-utils/controlNear';
import { counted } from '#/test-utils/countedEvents';
import { translateIn } from '#i18n';
import { alertService } from '#services/alertService';
import { resetSessionScopedStores } from '#store/sessionScopedStores';
import { toastService } from '#services/toastService';
import { kitTestIDs } from '#components/testIDs';
import {
  UpdateShoppingListDocument,
  UpdateShoppingListItemDocument,
} from '#features/shoppingList/graphql/shoppingList.generated';
import { startTrip } from '#features/shoppingList/store/tripStore';
import { shoppingListTestIDs } from '#features/shoppingList/testIDs';
import { SearchStoresDocument } from '#operations/store/store.generated';
import { useStore } from '#store';
import { AisleViewRouteDocument } from '#features/shoppingList/hooks/useAisleView.generated';
import { ListStatus } from '#graphql/generated/schemaTypes';
import { shoppingListDetailScreens } from '../registration';
import { PIECE_ID } from '#/test-utils/builders/quantity';
import { pullToRefresh } from '#/test-utils/pullToRefresh';

const t = translateIn('shoppingList');

// Keeping the screen awake is the device's.
jest.mock('@sayem314/react-native-keep-awake', () => ({
  useKeepAwake: () => undefined,
}));

/** Store mode on list sl1, opened over the app's tabs. */
const renderStoreMode = (
  options: NonNullable<Parameters<typeof renderScreenOnDevice>[2]>,
) =>
  renderScreenOnDevice(
    shoppingListDetailScreens.StoreMode,
    { name: 'StoreMode', params: { listId: 'sl1' } },
    {
      from: { name: 'Home' },
      screens: { ItemDetail: standIn, Barcode: standIn },
      ...options,
    },
  );

const ID = 'sl1';
const ME = { id: 'u1', name: 'Sam' };

const APPLES = aListLine({
  id: 'line-1',
  name: 'Apples',
  itemAisle: 'PRODUCE',
});
const MILK = aListLine({ id: 'line-2', name: 'Milk', itemAisle: 'DAIRY_EGGS' });
const OATS = aListLine({
  id: 'line-3',
  name: 'Oats',
  bought: true,
  itemAisle: 'BREAKFAST_CEREAL',
});

/** The person's own list, which they may do anything to. */
const GROCERIES: ShoppingListSeed = { id: ID, name: 'Groceries', owner: ME };

/** A server that walks the store produce first, then dairy. */
const walkingProduceThenDairy = () =>
  new EdgeServer().answers(AisleViewRouteDocument, {
    shoppingList: {
      __typename: 'ShoppingList',
      id: ID,
      storeRoute: {
        __typename: 'StoreRoute',
        departments: ['PRODUCE', 'DAIRY_EGGS'],
        source: 'DEFAULT',
        store: null,
      },
    },
  });

interface Trip {
  list?: Partial<ShoppingListSeed>;
  lines?: readonly ShoppingListLineSeed[];
  server?: EdgeServer;
  /** The person's change feed runs against the server. */
  feed?: boolean;
}

/** Store mode on the person's list, once the store's walk is read. */
async function openTrip({
  list = {},
  lines = [APPLES, MILK, OATS],
  server = walkingProduceThenDairy(),
  feed = false,
}: Trip = {}) {
  renderStoreMode({
    seed: [
      anAccount({ id: ME.id, pricesOn: true }),
      theReference({
        currencies: [{ id: 'usd', currencyCode: 'USD', decimalPlaces: 2 }],
      }),
      aShoppingList({ ...GROCERIES, lines, ...list }),
    ],
    link: server.link,
    feed,
  });
  await server.answered(AisleViewRouteDocument);
  return server;
}

const tab = (id: string) =>
  screen.getByTestId(
    kitTestIDs.filterTab(shoppingListTestIDs.aisleTabPrefix, id),
  );
const rowOf = (lineId: string) =>
  screen.getByTestId(shoppingListTestIDs.itemRow(lineId));
const lineSent = (server: EdgeServer) =>
  server.requestsFor(UpdateShoppingListItemDocument);
const usd = (amount: number) => ({ amount, currencyCode: 'USD' });

beforeEach(() => {
  jest.clearAllMocks();
  resetSessionScopedStores();
});

describe('the trip', () => {
  it('opens with every aisle open', async () => {
    await openTrip();

    expect(screen.getByLabelText('Apples')).toBeTruthy();
    expect(screen.getByLabelText('Milk')).toBeTruthy();
  });

  it('shows one aisle’s lines on its tab', async () => {
    await openTrip();

    fireEvent.press(tab('DAIRY_EGGS'));

    expect(screen.getByLabelText('Milk')).toBeTruthy();
    expect(screen.queryByLabelText('Apples')).not.toBeOnTheScreen();
  });

  it('opens the next aisle on the walk once the open one is done', async () => {
    const server = await openTrip({
      server: walkingProduceThenDairy().answers(
        UpdateShoppingListItemDocument,
        {
          updateShoppingListItem: {
            __typename: 'UpdateShoppingListItemPayload',
            shoppingListItem: { __typename: 'ShoppingListItem', id: 'line-1' },
          },
        },
      ),
    });
    fireEvent.press(tab('PRODUCE'));

    fireEvent.press(screen.getByLabelText('Apples'));
    await server.answered(UpdateShoppingListItemDocument);

    expect(screen.getByLabelText('Milk')).toBeTruthy();
  });

  it('ticks nothing more once the list is completed, saying so', async () => {
    const server = await openTrip();
    act(() =>
      seedDevice(
        aShoppingList({
          ...GROCERIES,
          lines: [APPLES, MILK, OATS],
          status: ListStatus.Completed,
        }),
      ),
    );

    for (const testID of [
      shoppingListTestIDs.itemCheckbox('line-1'),
      shoppingListTestIDs.storeModeScan,
    ]) {
      jest.mocked(toastService.info).mockClear();
      fireEvent.press(screen.getByTestId(testID));
      expect(toastService.info).toHaveBeenLastCalledWith(
        t('shoppingListScreen.restoreToChange'),
      );
    }
    expect(rowOf('line-1')).toHaveProp('accessibilityActions', []);
    expect(lineSent(server)).toEqual([]);
  });

  it('shows the cart, and an empty one as empty', async () => {
    await openTrip();

    fireEvent.press(tab('cart'));
    expect(screen.getByText('Oats')).toBeTruthy();
    expect(screen.queryByLabelText('Apples')).not.toBeOnTheScreen();
  });

  it('says an empty cart is empty, not that the trip is done, nor counts it as one', async () => {
    await openTrip({ lines: [APPLES] });

    fireEvent.press(tab('cart'));

    expect(
      screen.getByText(t('shoppingListScreens.storeMode.cartEmpty')),
    ).toBeTruthy();
    fireEvent.press(screen.getByTestId(shoppingListTestIDs.storeModeDone));
    expect(counted('shop_finished')).toEqual([]);
  });

  it('is done once nothing is left, and leaves on Done', async () => {
    await openTrip({ lines: [OATS] });

    expect(
      screen.getByText(t('shoppingListScreens.storeMode.allDone')),
    ).toBeTruthy();
    const [, emptyDone] = screen.getAllByText(t('labels.done'));
    if (!emptyDone) throw new Error('no Done in the empty state');
    fireEvent.press(emptyDone);

    expect(screen.getByText(standInText('Home'))).toBeVisible();
    expect(counted('shop_finished')).toEqual([
      { from: 'store_mode', bought: 1, left: 0 },
    ]);
  });

  it('leaves from the header’s Done', async () => {
    await openTrip();

    fireEvent.press(screen.getByTestId(shoppingListTestIDs.storeModeDone));

    expect(screen.getByText(standInText('Home'))).toBeVisible();
    expect(counted('shop_finished')).toEqual([
      { from: 'store_mode', bought: 1, left: 2 },
    ]);
  });

  it.each([
    ['from the lines still to buy', [5, 7.5], /≈ \$12\.50 to go/],
    ['to the cent, however little it is', [0.0042, 0.0051], /≈ \$0\.01 to go/],
  ])(
    'prices what is left %s',
    async (_case, [first = 0, second = 0], price) => {
      await openTrip({
        lines: [
          aListLine({ id: 'priced-1', estimate: usd(first) }),
          aListLine({ id: 'priced-2', estimate: usd(second) }),
        ],
      });

      expect(screen.getByText(price)).toBeTruthy();
    },
  );
});

describe('a line', () => {
  it('is ticked into the cart', async () => {
    const server = await openTrip();

    fireEvent.press(screen.getByLabelText('Apples'));
    await server.receives(UpdateShoppingListItemDocument);

    expect(lineSent(server)).toMatchObject([
      { input: { id: 'line-1', purchaseTracking: { isPurchased: true } } },
    ]);
    expect(counted('store_mode_item_ticked')).toEqual([{ via: 'tap' }]);
  });

  it('records what it cost from a long-press, ticking nothing first', async () => {
    const server = await openTrip({
      lines: [{ ...APPLES, quantity: 2 }],
      server: walkingProduceThenDairy().answers(
        UpdateShoppingListItemDocument,
        {
          updateShoppingListItem: {
            __typename: 'UpdateShoppingListItemPayload',
            shoppingListItem: { __typename: 'ShoppingListItem', id: 'line-1' },
          },
        },
      ),
    });

    fireEvent(rowOf('line-1'), 'longPress');
    const quantity = screen.getByTestId(
      shoppingListTestIDs.purchaseQuantityInput,
    );
    expect(quantity.props.value).toBe('2');
    fireEvent.changeText(quantity, '3');
    fireEvent.press(
      controlNear(
        screen.getByText(t('purchaseAmountSheet.title')),
        t('labels.save'),
      ),
    );
    await server.answered(UpdateShoppingListItemDocument);

    expect(lineSent(server)).toMatchObject([
      {
        input: {
          id: 'line-1',
          purchaseTracking: {
            isPurchased: true,
            purchasedQuantity: { value: 3, unit: { id: PIECE_ID } },
          },
        },
      },
    ]);
    expect(counted('store_mode_item_ticked')).toEqual([{ via: 'price_sheet' }]);
  });

  it('opens its detail', async () => {
    await openTrip();

    fireEvent.press(rowOf('line-1'));

    expect(
      screen.getByText(
        standInText('ItemDetail', { listId: ID, itemId: 'line-1' }),
      ),
    ).toBeVisible();
  });

  it('moves to another aisle from its swipe', async () => {
    const server = await openTrip();

    fireEvent(rowOf('line-1'), 'accessibilityAction', {
      nativeEvent: { actionName: 'aisle' },
    });
    fireEvent.press(
      screen.getByText(t('shoppingListScreens.aisles.department.BAKERY')),
    );
    await server.receives(UpdateShoppingListItemDocument);

    expect(lineSent(server)).toMatchObject([
      {
        input: {
          id: 'line-1',
          storePrefs: { storeDepartmentOverride: 'BAKERY' },
        },
      },
    ]);
  });

  it('in the cart has no aisle to move to', async () => {
    const server = await openTrip();
    fireEvent.press(tab('cart'));

    fireEvent(rowOf('line-3'), 'accessibilityAction', {
      nativeEvent: { actionName: 'aisle' },
    });

    expect(
      screen.queryByText(t('shoppingListScreens.aisles.department.BAKERY')),
    ).not.toBeOnTheScreen();
    expect(lineSent(server)).toEqual([]);
  });

  it('is left on its aisle by someone who may tick the lines but not edit them', async () => {
    await openTrip({
      list: {
        owner: undefined,
        collaborators: [{ personId: ME.id, canMarkPurchased: true }],
      },
    });

    expect(rowOf('line-1')).toHaveProp('accessibilityActions', []);
    expect(rowOf('line-1')).toHaveProp(
      'accessibilityHint',
      t('labels.tapToViewDetails'),
    );
  });
});

describe('the scan', () => {
  it('scans into this trip', async () => {
    await openTrip();

    fireEvent.press(screen.getByTestId(shoppingListTestIDs.storeModeScan));

    expect(
      screen.getByText(
        standInText('Barcode', {
          screen: 'BarcodeScanner',
          params: { source: 'storeMode', shoppingListId: ID },
        }),
      ),
    ).toBeVisible();
  });

  it('offers to add the item by hand without an account', async () => {
    await openTrip();
    act(() => seedDevice(aDeviceProfile({ id: ME.id })));

    fireEvent.press(screen.getByTestId(shoppingListTestIDs.storeModeScan));
    const [title, , buttons = []] = jest.mocked(alertService.alert).mock
      .calls[0]!;
    expect(title).toBe(t('withoutAccount.lookingUpProducts'));
    act(() =>
      buttons.find(({ text }) => text === t('labels.addManually'))!.onPress!(),
    );

    expect(
      screen.getByPlaceholderText(t('shoppingListScreens.itemNamePlaceholder')),
    ).toBeVisible();
  });

  it('is not offered to someone who cannot tick lines', async () => {
    await openTrip({
      list: { owner: undefined, collaborators: [{ personId: ME.id }] },
    });

    expect(
      screen.queryByTestId(shoppingListTestIDs.storeModeScan),
    ).not.toBeOnTheScreen();
  });
});

describe('the store', () => {
  const ALDI = { id: 'store-1', name: 'ALDI' };
  const GIANT_EAGLE = { id: 'store-2', name: 'Giant Eagle' };
  const HOUR = 60 * 60 * 1000;

  const findingGiantEagle = () =>
    walkingProduceThenDairy().answers(SearchStoresDocument, {
      storesConnection: {
        __typename: 'StoreConnection',
        edges: [
          {
            __typename: 'StoreEdge',
            node: { __typename: 'Store', ...GIANT_EAGLE },
          },
        ],
      },
    });

  /** Picks Giant Eagle on the header's store line. */
  const goToGiantEagle = async (server: EdgeServer) => {
    fireEvent.press(
      screen.getByTestId(shoppingListTestIDs.storeModeChooseStore),
    );
    fireEvent.changeText(
      screen.getByTestId(shoppingListTestIDs.storeModeStoreField),
      'Gia',
    );
    await server.answered(SearchStoresDocument);
    fireEvent.press(screen.getByText('Giant Eagle'));
  };

  const at = (store: string) =>
    screen.queryByText(t('shoppingListScreens.storeMode.atStore', { store }));

  const boughtAtGiantEagle = (lineId: string) => ({
    input: {
      id: lineId,
      purchaseTracking: { isPurchased: true, storeId: GIANT_EAGLE.id },
    },
  });

  it('is named, and its own walk is read', async () => {
    const server = await openTrip({
      list: { store: { id: 'store-1', name: 'Corner Shop' } },
    });

    expect(
      screen.getByText(
        t('shoppingListScreens.storeMode.atStore', { store: 'Corner Shop' }),
      ),
    ).toBeTruthy();
    expect(server.requestsFor(AisleViewRouteDocument)).toContainEqual({
      id: ID,
      storeId: 'store-1',
    });
  });

  it('is chosen for a list with none by whoever may edit it', async () => {
    const server = await openTrip({ server: findingGiantEagle() });

    await goToGiantEagle(server);
    await server.receives(UpdateShoppingListDocument);

    expect(server.requestsFor(UpdateShoppingListDocument)).toMatchObject([
      { input: { planning: { targetStoreId: GIANT_EAGLE.id } } },
    ]);
  });

  it('is moved on from with the cart, the list’s store and its prices kept', async () => {
    const server = await openTrip({
      server: findingGiantEagle(),
      list: { store: ALDI },
      lines: [{ ...APPLES, estimate: usd(5) }, OATS],
    });

    await goToGiantEagle(server);

    expect(at('Giant Eagle')).toBeTruthy();
    expect(
      screen.getByText(
        `≈ $5.00 to go · ${t('shoppingListScreens.storeMode.pricesOf', {
          store: 'ALDI',
        })}`,
      ),
    ).toBeTruthy();
    expect(server.requestsFor(AisleViewRouteDocument)).toContainEqual({
      id: ID,
      storeId: GIANT_EAGLE.id,
    });

    fireEvent.press(screen.getByLabelText('Apples'));
    await server.receives(UpdateShoppingListItemDocument);

    expect(lineSent(server)).toMatchObject([boughtAtGiantEagle('line-1')]);
    expect(server.requestsFor(UpdateShoppingListDocument)).toEqual([]);
  });

  it('is a shopper’s own when they may tick the lines but not edit the list', async () => {
    const server = await openTrip({
      server: findingGiantEagle(),
      list: {
        owner: undefined,
        collaborators: [{ personId: ME.id, canMarkPurchased: true }],
      },
    });

    await goToGiantEagle(server);
    fireEvent.press(screen.getByLabelText('Apples'));
    await server.receives(UpdateShoppingListItemDocument);

    expect(lineSent(server)).toMatchObject([boughtAtGiantEagle('line-1')]);
    expect(server.requestsFor(UpdateShoppingListDocument)).toEqual([]);
  });

  it('is not chosen by someone who may not tick the lines', async () => {
    await openTrip({
      list: {
        owner: undefined,
        collaborators: [{ personId: ME.id, canMarkPurchased: false }],
      },
    });

    expect(
      screen.queryByTestId(shoppingListTestIDs.storeModeChooseStore),
    ).not.toBeOnTheScreen();
  });

  it('is the list’s again once the trip has ended, on the screen left open', async () => {
    const server = await openTrip({
      server: findingGiantEagle(),
      list: { store: ALDI },
    });
    jest.useFakeTimers();
    try {
      act(() => {
        startTrip(ID, GIANT_EAGLE);
      });
      expect(at('Giant Eagle')).toBeTruthy();

      act(() => {
        jest.advanceTimersByTime(3 * HOUR);
      });
      expect(at('ALDI')).toBeTruthy();
    } finally {
      jest.useRealTimers();
    }
    expect(server.requestsFor(UpdateShoppingListDocument)).toEqual([]);
  });
});

describe('when the lines are not held', () => {
  afterEach(() => {
    useStore.setState({ apiReachable: true });
  });

  it('says so offline, and asks nothing on a retry', () => {
    useStore.setState({ apiReachable: false });
    const server = new EdgeServer();
    renderStoreMode({
      seed: [anAccount({ id: ME.id })],
      link: server.link,
      feed: true,
    });

    expect(screen.getByTestId('state-offline')).toBeTruthy();
    fireEvent.press(screen.getByText(t('labels.tryAgain')));

    expect(reachReads(server)).toEqual([]);
  });

  it('keeps its lines on screen while a pull asks the feed again', async () => {
    const server = await openTrip({ feed: true });
    await reachRead(server);

    await pullToRefresh(screen.getByTestId(shoppingListTestIDs.linesList));

    await reachRead(server, 2);
    expect(reachReads(server)).toHaveLength(2);
    expect(screen.getByLabelText('Apples')).toBeTruthy();
    expect(toastService.error).not.toHaveBeenCalled();

    refuseReach(server);
    await pullToRefresh(screen.getByTestId(shoppingListTestIDs.linesList));

    await reachRead(server, 3);
    expect(toastService.error).toHaveBeenCalledWith(t('errors.refreshFailed'));
    expect(screen.getByLabelText('Apples')).toBeTruthy();
  });
});
