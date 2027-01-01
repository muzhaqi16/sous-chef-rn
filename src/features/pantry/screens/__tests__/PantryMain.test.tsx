import {
  act,
  fireEvent,
  renderHook,
  screen,
  userEvent,
  within,
} from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import { aHome, noHomes, type HomeSeed } from '#/test-utils/builders/home';
import {
  aPantry,
  aPantryItem,
  type PantryItemSeed,
  type PantrySeed,
} from '#/test-utils/builders/pantry';
import type { LaidOut } from '#/test-utils/builders/layout';
import {
  addMenuEntries,
  pressAdd,
  renderTabOnDevice,
} from '#/test-utils/builders/homeTabs';
import { standIn, standInText } from '#/test-utils/builders/renderOnDevice';
import { confirmAlert, lastAlert } from '#/test-utils/alerts';
import { rowActions, takeRowAction } from '#/test-utils/rowActions';
import { nextSaid, saidRecorded } from '#/test-utils/stockMessages';
import { osNotificationPermission } from '#/test-utils/osNotificationPermission';
import { EdgeServer } from '#/test-utils/builders/edgeServer';
import { aShoppingList } from '#/test-utils/builders/shoppingList';
import {
  answerReachAgain,
  answerScope,
  reachRead,
  refuseReach,
} from '#/test-utils/builders/feed';
import { useStore } from '#store';
import { toastService } from '#services/toastService';
import { accessibilityLabelOf } from '#utils/accessibilityLabel';
import {
  ACTIVATION_REACHED,
  RECIPE_OPENED,
} from '#entities/account/domain/tutorialProgress';
import { addDaysToKey } from '#domain/dateKey';
import { todayKey } from '#utils/dateUtils';
import { isRecord } from '#utils/isRecord';
import { PantrySortOption } from '#features/pantry/domain/pantrySort';
import type { PantryItemOrder } from '#entities/account/domain/account';
import { UpdateUserPreferencesDocument } from '#operations/auth/user.generated';
import { FixCountSheet } from '#features/pantry/components/modals/FixCountSheet';
import {
  AdjustPantryItemQuantityDocument,
  CreatePantryItemUsageDocument,
  BulkDeletePantryItemsDocument,
  DeletePantryItemDocument,
  RestockPantryItemDocument,
} from '#features/pantry/graphql/pantry.generated';
import { AddItemToShoppingListDocument } from '#features/shoppingList/graphql/shoppingList.generated';
import {
  startTutorialSession,
  tutorialSession,
  useTutorialSession,
} from '#hooks/app/tutorialSession';
import { GUIDE_TOURS } from '#domain/guides';
import { alertService } from '#services/alertService';
import { Telemetry } from '#services/telemetry';
import { pantryTestIDs } from '#features/pantry/testIDs';
import { kitTestIDs } from '#components/testIDs';
import { translateIn } from '#i18n';

const t = translateIn('pantry');
const tNotifications = translateIn('notifications');
const tShoppingList = translateIn('shoppingList');

const kitchen: PantrySeed = {
  id: 'p1',
  name: 'Kitchen',
  items: [
    aPantryItem({ id: 'i1', name: 'Rice' }),
    aPantryItem({ id: 'i2', name: 'Beans' }),
  ],
  selected: true,
};

/** The kitchen, holding milk two days from its date. */
const datedKitchen: PantrySeed = {
  ...kitchen,
  items: [
    aPantryItem({
      id: 'i3',
      name: 'Milk',
      expiresOn: addDaysToKey(todayKey(), 2),
    }),
  ],
};

/** The routes the pantry tab opens, each standing in for its screen. */
const reached = {
  PantryItemDetail: standIn,
  Barcode: standIn,
  Receipts: standIn,
  HomeManagement: standIn,
  PantrySettings: standIn,
};

/** The pantry screen, apart from the tab bar beneath it. */
const pantryScreen = () => within(screen.getByTestId(pantryTestIDs.screen));

/** Shows the food of one place, as its chip does. */
const pickPlace = (place: string) =>
  userEvent
    .setup()
    .press(
      screen.getByTestId(
        kitTestIDs.filterTab(pantryTestIDs.locationTabPrefix, place),
      ),
    );

/** The number on a place's chip; none where the chip isn't there. */
const countOn = (place: string) => {
  const chip = screen.queryByTestId(
    kitTestIDs.filterTab(pantryTestIDs.locationTabPrefix, place),
  );
  return chip ? /\d+$/.exec(String(chip.props.accessibilityLabel))?.[0] : null;
};

/** The names of `foods` that show, in the order they show. */
const shownOf = (...foods: string[]) =>
  screen
    .queryAllByText(new RegExp(`^(${foods.join('|')})$`))
    .map(node => String(node.props.children));

const search = (query: string) =>
  fireEvent.changeText(
    screen.getByPlaceholderText(t('pantryScreen.searchPlaceholder')),
    query,
  );

/** Confirms the open sheet of a use or a purchase. */
const save = () =>
  userEvent.setup().press(screen.getByLabelText(t('labels.save')));

/** Resolves when the tour shows the step, the signal the spotlight is up. */
const stepViewed = (featureId: string) =>
  new Promise<void>(resolve => {
    jest
      .mocked(Telemetry.trackEvent)
      .mockImplementation((name: string, props?: Record<string, unknown>) => {
        if (name === 'tour_step_viewed' && props?.feature_id === featureId) {
          resolve();
        }
      });
  });

/**
 * The pantry tab in the app's tabs, for the signed-in person, over the Smith
 * Home (unless there is `noHome`) and the pantries it holds.
 */
function renderPantryTab({
  params,
  noHome = false,
  homesUnread = false,
  pantriesUnread = false,
  pantries = [kitchen],
  role = 'OWNER',
  rights,
  layout,
  server,
  writesTo,
  realLinks,
  sort,
  progress,
  tipsOn,
  pushOn,
}: {
  /** What a link opened the tab with. */
  params?: { homeId?: string; pantryId?: string };
  noHome?: boolean;
  /** The feed has not read the homes yet: none of them is held. */
  homesUnread?: boolean;
  /** The feed has read the home but not its pantries yet. */
  pantriesUnread?: boolean;
  pantries?: readonly PantrySeed[];
  role?: HomeSeed['role'];
  rights?: HomeSeed['rights'];
  /** Where the device lays out each view as it mounts. */
  layout?: LaidOut;
  /** The person's change feed runs against this server. */
  server?: EdgeServer;
  /** Writes go to this server; no feed runs. */
  writesTo?: EdgeServer;
  /** Writes that can't be sent wait in the app's own queue. */
  realLinks?: boolean;
  /** The account's pantry order; unstated, the server's default. */
  sort?: PantryItemOrder;
  /** The tutorial keys of an account signed up today; none unless said. */
  progress?: string[];
  /** The account's Show tips switch; on unless said. */
  tipsOn?: boolean;
  /** The account's push choice; unread unless said. */
  pushOn?: boolean;
} = {}) {
  const account = anAccount({
    settings: {
      ...(sort && { pantryItemOrder: sort }),
      ...(progress && { tutorialProgressKeys: progress }),
      ...(tipsOn === false && { isTutorialsEnabled: false }),
    },
    ...(progress && { createdAt: new Date().toISOString() }),
    ...(pushOn !== undefined && {
      notifications: { id: 'prefs-1', isPushEnabled: pushOn },
    }),
  });
  const home = aHome({
    id: 'h1',
    name: 'Smith Home',
    role,
    rights,
    pantries: pantries.map(({ id }) => id),
    pantriesRead: !pantriesUnread,
  });
  renderTabOnDevice(
    'Pantry',
    { name: 'PantryMain', params },
    {
      screens: reached,
      seed: homesUnread
        ? [account]
        : [
            account,
            noHome ? noHomes : home,
            ...(pantriesUnread ? [] : pantries).map(pantry =>
              aPantry({ ...pantry, homeId: 'h1' }),
            ),
            aShoppingList({
              id: 'list-1',
              name: 'Groceries',
              home: { id: 'h1', name: 'Smith Home' },
            }),
          ],
      layout,
      above: <FixCountSheet />,
      ...(server && { link: server.link, feed: true }),
      ...(writesTo && { link: writesTo.link, realLinks }),
    },
  );
}

/** Records all there is of a row as used, from its swipe action. */
const useUp = async (itemName: string) => {
  takeRowAction(itemName, 'consume');
  fireEvent.press(
    screen.getByRole('button', { name: t('consumeItem.useAll') }),
  );
  await save();
};

beforeEach(() => {
  jest.clearAllMocks();
  useStore.setState({
    selectedHomeId: 'h1',
    selectedPantryId: 'p1',
    isHomeSelectionReady: true,
    isOnline: true,
    apiReachable: true,
    pendingPantryScrollToTop: false,
  });
});

describe('the + menu', () => {
  it('offers every way to add, in order', async () => {
    renderPantryTab();

    await pressAdd();

    expect(addMenuEntries()).toEqual([
      t('labels.searchToAdd'),
      t('labels.scanBarcode'),
      t('labels.scanReceipt'),
      t('labels.addManually'),
    ]);
  });

  it.each([
    [
      t('labels.scanBarcode'),
      standInText('Barcode', {
        screen: 'BarcodeScanner',
        params: { source: 'pantry', pantryId: 'p1' },
      }),
    ],
    [
      t('labels.scanReceipt'),
      standInText('Receipts', { screen: 'ReceiptScan' }),
    ],
  ])('opens %s from the + menu', async (entry, opened) => {
    renderPantryTab();

    await pressAdd();
    await userEvent
      .setup()
      .press(screen.getByRole('menuitem', { name: entry }));

    expect(screen.getByText(opened)).toBeVisible();
  });

  it('counts a search to add opened from the + menu', async () => {
    renderPantryTab();

    await pressAdd();
    await userEvent
      .setup()
      .press(screen.getByRole('menuitem', { name: t('labels.searchToAdd') }));

    expect(Telemetry.trackEvent).toHaveBeenCalledWith(
      'add_pantry_item_clicked',
    );
  });

  it('with no home yet, takes the one step that gets one', async () => {
    useStore.setState({ selectedHomeId: null, selectedPantryId: null });
    renderPantryTab({ noHome: true, pantries: [] });

    await pressAdd();

    expect(screen.getByText(standInText('HomeManagement'))).toBeVisible();
  });

  it('with homes but none chosen, takes the one step to choose one', async () => {
    renderPantryTab({ pantries: [] });
    act(() => {
      useStore.setState({ selectedHomeId: null, selectedPantryId: null });
    });

    await pressAdd();

    expect(screen.getByText(standInText('HomeManagement'))).toBeVisible();
  });

  it('with no pantry in the home, offers to make one, under the plain title', async () => {
    useStore.setState({ selectedPantryId: null });
    renderPantryTab({ pantries: [] });
    expect(pantryScreen().getByText(t('labels.pantry'))).toBeVisible();

    await pressAdd();

    expect(screen.getByText(standInText('PantrySettings'))).toBeVisible();
  });

  it.each<[string, Parameters<typeof renderPantryTab>[0], string]>([
    [
      'who may not add',
      { role: 'GUEST' },
      t('moveToPantry.cannotAddBody', { home: 'Smith Home' }),
    ],
    [
      'whose view of the pantries is off',
      { role: 'MEMBER', rights: { canViewPantry: false }, pantries: [] },
      t('pantryScreen.pantriesHiddenDescription'),
    ],
  ])('tells a member %s why', async (_, home, why) => {
    renderPantryTab(home);

    await pressAdd();

    expect(toastService.info).toHaveBeenCalledWith(why);
    expect(screen.queryByRole('menuitem')).not.toBeOnTheScreen();
  });
});

describe('the list', () => {
  it("shows the pantry's items under its name, and opens one when pressed", async () => {
    renderPantryTab();

    expect(screen.getByText('Kitchen')).toBeVisible();
    fireEvent.press(screen.getByText('Rice'));

    expect(
      screen.getByText(standInText('PantryItemDetail', { itemId: 'i1' })),
    ).toBeVisible();
  });

  // A home switch closes the choice until the server confirms it, the
  // pantry's items going with it: the pantry waits, it is not empty.
  it('is not called empty while a switch to another home settles', async () => {
    renderPantryTab();
    expect(screen.getByText('Rice')).toBeTruthy();

    act(() => {
      useStore.setState({
        isHomeSelectionReady: false,
        selectedHomeId: 'h2',
        selectedPantryId: 'p2',
      });
    });

    expect(screen.queryByText('Rice')).not.toBeOnTheScreen();
    expect(
      screen.queryByTestId(pantryTestIDs.emptyState),
    ).not.toBeOnTheScreen();
  });

  // A home kept on the device from an earlier session, its rows never read.
  it('offline, with no home downloaded yet, is unavailable, not empty', () => {
    useStore.setState({ apiReachable: false, selectedPantryId: null });
    renderPantryTab({ homesUnread: true });

    expect(screen.getByTestId(kitTestIDs.stateOffline)).toBeTruthy();
    expect(
      screen.queryByTestId(pantryTestIDs.emptyState),
    ).not.toBeOnTheScreen();
  });

  it.each([
    ['no home', { homesUnread: true }],
    ['a home but not its pantries', { pantriesUnread: true }],
  ])(
    'online, with %s downloaded yet, waits rather than calling it empty',
    (_, unread) => {
      useStore.setState({ selectedPantryId: null });
      renderPantryTab(unread);

      expect(pantryScreen().getByText(t('labels.pantry'))).toBeVisible();
      expect(
        screen.queryByTestId(pantryTestIDs.emptyState),
      ).not.toBeOnTheScreen();
      expect(screen.queryByTestId(kitTestIDs.stateError)).not.toBeOnTheScreen();
      // Nothing is held yet, so no location has a count, not a count of 0.
      expect(
        within(
          screen.getByTestId(
            kitTestIDs.filterTab(pantryTestIDs.locationTabPrefix, 'all'),
          ),
        ).queryByText('0'),
      ).not.toBeOnTheScreen();
    },
  );

  it('online, when the homes cannot be read, says so and reads them again on a retry', async () => {
    const server = new EdgeServer();
    refuseReach(server);
    useStore.setState({ selectedPantryId: null });
    renderPantryTab({ homesUnread: true, server });
    await act(() => reachRead(server));

    expect(screen.getByTestId(kitTestIDs.stateError)).toBeTruthy();
    expect(
      screen.queryByTestId(pantryTestIDs.emptyState),
    ).not.toBeOnTheScreen();

    answerReachAgain(server);
    fireEvent.press(screen.getByText(t('labels.tryAgain')));

    expect(screen.queryByTestId(kitTestIDs.stateError)).not.toBeOnTheScreen();
    await act(() => reachRead(server, 2));
  });

  // The API takes a waste from who may edit the pantry; a delete is its own right.
  it.each<[string, Pick<HomeSeed, 'role' | 'rights'>, string[]]>([
    [
      'an owner',
      { role: 'OWNER' },
      ['consume', 'waste', 'restock', 'edit', 'delete'],
    ],
    [
      'a member who may not remove',
      { role: 'MEMBER', rights: { canRemoveItems: false } },
      ['consume', 'waste', 'restock', 'edit'],
    ],
    ['a guest', { role: 'GUEST' }, []],
  ])('offers %s only the row actions they may take', (_who, home, offered) => {
    renderPantryTab(home);

    expect(rowActions('Rice')).toEqual(offered);
  });

  it('offers to add from an empty pantry only to a member who may', async () => {
    renderPantryTab({ pantries: [{ ...kitchen, items: [] }] });
    expect(screen.getByText(t('labels.addItems'))).toBeTruthy();
  });

  it('tells a guest why they may not add from an empty pantry', async () => {
    renderPantryTab({ pantries: [{ ...kitchen, items: [] }], role: 'GUEST' });

    fireEvent.press(screen.getByText(t('labels.addItems')));

    expect(toastService.info).toHaveBeenCalledWith(
      t('moveToPantry.cannotAddBody', { home: 'Smith Home' }),
    );
  });

  it("orders the stacks by the account's sort", async () => {
    renderPantryTab({ sort: { field: 'ITEM_NAME', direction: 'ASC' } });

    const names = screen
      .getAllByText(/^(Rice|Beans)$/)
      .map(node => node.props.children);
    expect(names).toEqual(['Beans', 'Rice']);
  });

  it("reorders the stacks when the account's sort changes on another device", async () => {
    renderPantryTab();
    const shownNames = () =>
      screen.getAllByText(/^(Rice|Beans)$/).map(node => node.props.children);
    const before = shownNames();

    act(() => {
      anAccount({
        settings: {
          pantryItemOrder: { field: 'ITEM_NAME', direction: 'ASC' },
        },
      }).land();
    });

    expect(before).toEqual(['Rice', 'Beans']);
    expect(shownNames()).toEqual(['Beans', 'Rice']);
  });

  it('shows a sort picked on the screen at once, and saves it to the account', async () => {
    const server = new EdgeServer().holds(UpdateUserPreferencesDocument);
    renderPantryTab({ writesTo: server });
    fireEvent.press(screen.getByTestId(pantryTestIDs.sortButton));
    fireEvent.press(
      screen.getByTestId(pantryTestIDs.sortOption(PantrySortOption.NAME)),
    );
    await act(async () => undefined);

    const names = screen
      .getAllByText(/^(Rice|Beans)$/)
      .map(node => node.props.children);
    expect(names).toEqual(['Beans', 'Rice']);
    expect(server.requestsFor(UpdateUserPreferencesDocument)).toEqual([
      {
        input: {
          pantry: { pantryItemOrder: { field: 'ITEM_NAME', direction: 'ASC' } },
        },
      },
    ]);
  });

  it('a new account that opened a recipe reaches activation once its pantry holds dated food', async () => {
    const writesTo = new EdgeServer().answers(UpdateUserPreferencesDocument, {
      updateSettings: {
        __typename: 'UpdateSettingsPayload',
        userSettings: { __typename: 'UserSettings', id: 'settings-1' },
      },
    });
    // Tips off: the tab's first tip, shown unasked, notes when it showed.
    renderPantryTab({
      progress: [RECIPE_OPENED],
      tipsOn: false,
      writesTo,
      pantries: [datedKitchen],
    });

    await writesTo.answered(UpdateUserPreferencesDocument);

    expect(writesTo.requestsFor(UpdateUserPreferencesDocument)).toEqual([
      {
        input: {
          tutorialProgress: { addTutorialProgressKeys: [ACTIVATION_REACHED] },
        },
      },
    ]);
    expect(Telemetry.trackEvent).toHaveBeenCalledWith(
      'activation_reached',
      expect.anything(),
    );
  });

  it('narrows the held stacks to a search as it is typed', async () => {
    renderPantryTab();

    search('ri');

    expect(screen.getByText('Rice')).toBeTruthy();
    expect(screen.queryByText('Beans')).toBeNull();
  });

  it('looks in the whole pantry for what a place has none of, before it offers to add it', async () => {
    const user = userEvent.setup();
    renderPantryTab({
      pantries: [
        {
          ...kitchen,
          items: [
            aPantryItem({
              id: 'i4',
              name: 'Eggs',
              storageState: 'REFRIGERATED',
            }),
            aPantryItem({ id: 'i5', name: 'Peas', storageState: 'FROZEN' }),
          ],
        },
      ],
    });
    await pickPlace('freezer');

    search('saffron');
    expect(
      screen.getByText(t('pantryScreen.searchNoResultsDescription')),
    ).toBeVisible();

    search('eggs');
    expect(screen.queryByText('Eggs')).toBeNull();
    await user.press(screen.getByText(t('pantryScreen.searchAll')));
    expect(screen.getByText('Eggs')).toBeVisible();
  });
});

describe('food that has run out', () => {
  /** A stack with none left, whose one package was used up `daysAgo`. */
  const ranOut = (
    stack: Omit<PantryItemSeed, 'quantity' | 'batches'>,
    daysAgo: number,
  ) =>
    aPantryItem({
      ...stack,
      quantity: 0,
      batches: [
        {
          id: `batch-${stack.id}`,
          quantity: 0,
          status: 'DEPLETED',
          depletedAt: `${addDaysToKey(todayKey(), -daysAgo)}T08:00:00.000Z`,
        },
      ],
    });
  const milk: PantryItemSeed = {
    id: 'milk',
    name: 'Milk',
    foodId: 'food-milk',
  };
  const stocked: PantrySeed = {
    ...kitchen,
    items: [
      aPantryItem({ ...milk, storageState: 'REFRIGERATED' }),
      aPantryItem({ id: 'eggs', name: 'Eggs', storageState: 'REFRIGERATED' }),
      ranOut({ id: 'rice', name: 'Rice' }, 7),
      ranOut({ id: 'oat-1', name: 'Oat drink', foodId: 'food-oat' }, 5),
      ranOut({ id: 'oat-2', name: 'Oat milk', foodId: 'food-oat' }, 2),
    ],
  };

  it('leaves the list for a filter of its own, the last to run out first and each food once', async () => {
    const server = new EdgeServer();
    renderPantryTab({
      pantries: [stocked],
      writesTo: server,
      sort: { field: 'ITEM_NAME', direction: 'DESC' },
    });
    const foods = ['Milk', 'Eggs', 'Rice', 'Oat drink', 'Oat milk'];
    expect(shownOf(...foods).sort()).toEqual(['Eggs', 'Milk']);
    expect(countOn('all')).toBe('2');
    expect(countOn('fridge')).toBe('2');
    expect(countOn('outOfStock')).toBe('2');

    await useUp('Milk');
    await server.receives(CreatePantryItemUsageDocument);

    expect(shownOf(...foods)).toEqual(['Eggs']);
    expect(countOn('fridge')).toBe('1');
    expect(countOn('outOfStock')).toBe('3');
    await pickPlace('outOfStock');
    expect(shownOf(...foods)).toEqual(['Milk', 'Oat milk', 'Rice']);
    expect(screen.queryByTestId(pantryTestIDs.sortButton)).toBeNull();

    // A search finds the food by any of its stacks.
    search('oat');
    expect(shownOf(...foods)).toEqual(['Oat milk']);
    search('oat drink');
    expect(shownOf(...foods)).toEqual(['Oat drink']);
  });

  it('is deleted whole from its row once confirmed, as food in stock is, and said when it has gone', async () => {
    const server = new EdgeServer()
      .answersFrom(DeletePantryItemDocument, ({ input }) => ({
        deletePantryItem: {
          __typename: 'DeletePantryItemPayload',
          pantryItem: { id: isRecord(input) ? String(input.id) : '' },
        },
      }))
      .answersFrom(BulkDeletePantryItemsDocument, ({ input }) => ({
        bulkDeletePantryItems: {
          __typename: 'BulkDeletePantryItemsPayload',
          results: input.ids.map((id: string) => ({
            pantryItemId: id,
            didSucceed: true,
            failure: null,
          })),
        },
      }))
      .holds(BulkDeletePantryItemsDocument);
    renderPantryTab({ pantries: [stocked], writesTo: server });
    await pickPlace('outOfStock');
    const foods = ['Rice', 'Oat drink', 'Oat milk'];

    takeRowAction('Oat milk', 'delete');
    expect(lastAlert()).toMatchObject({
      title: t('labels.deleteNamed', { name: 'Oat milk' }),
      body: t('deleteItem.takesOthers', { names: 'Oat drink' }),
    });
    expect(shownOf(...foods).sort()).toEqual(['Oat milk', 'Rice']);
    expect(server.requestsFor(BulkDeletePantryItemsDocument)).toEqual([]);

    confirmAlert();
    await server.receives(BulkDeletePantryItemsDocument);

    expect(shownOf(...foods)).toEqual(['Rice']);
    expect(countOn('outOfStock')).toBe('1');
    expect(saidRecorded()).toEqual([]);
    const oatSaid = nextSaid();
    await server.release(BulkDeletePantryItemsDocument);
    await act(() => oatSaid);
    const riceSaid = nextSaid();
    takeRowAction('Rice', 'delete');
    confirmAlert();
    await act(() => riceSaid);
    expect(saidRecorded()).toEqual(['Deleted Oat milk', 'Deleted Rice']);

    await pickPlace('all');
    const eggsSaid = nextSaid();
    takeRowAction('Eggs', 'delete');
    expect(lastAlert().body).toBe(t('deleteItem.takes'));
    confirmAlert();
    await act(() => eggsSaid);
    expect(saidRecorded().at(-1)).toBe('Deleted Eggs');
  });

  it('is said to have gone to the filter, unless another row holds the food', async () => {
    const server = new EdgeServer();
    const cartons = [milk, { ...milk, id: 'farm', name: 'Farm milk' }];
    renderPantryTab({
      pantries: [{ ...kitchen, items: cartons }],
      writesTo: server,
    });

    await useUp('Milk');
    await server.receives(CreatePantryItemUsageDocument);
    await useUp('Farm milk');
    await server.receives(CreatePantryItemUsageDocument, 2);

    expect(saidRecorded()).toEqual([
      'Milk: none left | Used 1 pc',
      'Farm milk: none left | Used 1 pc · Now under Out of stock',
    ]);
  });

  it('keeps the filter for who is on it when the last of it is bought again', async () => {
    const user = userEvent.setup();
    const server = new EdgeServer();
    renderPantryTab({
      pantries: [{ ...kitchen, items: [ranOut(milk, 1)] }],
      writesTo: server,
    });
    expect(screen.getByText(t('pantryScreen.allOutTitle'))).toBeVisible();
    await user.press(screen.getByText(t('pantryScreen.showOutOfStock')));

    takeRowAction('Milk', 'restock');
    await save();
    await server.receives(RestockPantryItemDocument);
    expect(screen.getByText(t('pantryScreen.nothingOutTitle'))).toBeVisible();
    expect(countOn('outOfStock')).toBe('0');

    await user.press(screen.getByText(t('pantryScreen.showAll')));
    expect(screen.getByText('Milk')).toBeVisible();
    expect(countOn('outOfStock')).toBeNull();
  });

  it('comes back by its count, with no purchase, for who put it right', async () => {
    const server = new EdgeServer();
    renderPantryTab({
      pantries: [{ ...kitchen, items: [ranOut(milk, 1)] }],
      writesTo: server,
    });
    await pickPlace('outOfStock');
    expect(rowActions('Milk')).toEqual([
      'restock',
      'fixCount',
      'edit',
      'delete',
    ]);

    takeRowAction('Milk', 'fixCount');
    fireEvent.changeText(screen.getByTestId(pantryTestIDs.countAmount), '2');
    fireEvent.press(screen.getByTestId(pantryTestIDs.countAlreadyHere));
    await userEvent.setup().press(screen.getByTestId(pantryTestIDs.countSave));
    await server.receives(AdjustPantryItemQuantityDocument);

    expect(countOn('all')).toBe('1');
    expect(countOn('outOfStock')).toBe('0');
    expect(server.requestsFor(RestockPantryItemDocument)).toEqual([]);
  });

  it('goes on the shopping list by its cart', async () => {
    const carts = () =>
      screen.queryAllByLabelText(t('labels.addToShoppingList'));
    useStore.setState({ selectedShoppingListId: null });
    const server = new EdgeServer();
    renderPantryTab({ pantries: [stocked], writesTo: server });
    expect(carts()).toEqual([]);
    await pickPlace('outOfStock');
    expect(carts()).toHaveLength(2);

    fireEvent.press(carts()[0]!);
    await server.receives(AddItemToShoppingListDocument);

    expect(server.requestsFor(AddItemToShoppingListDocument)).toEqual([
      {
        input: expect.objectContaining({
          shoppingListId: 'list-1',
          items: [expect.objectContaining({ item: { itemId: 'item-oat-2' } })],
        }),
      },
    ]);
  });

  it('tells a guest of the chosen list why its cart can’t add to it', async () => {
    useStore.setState({ selectedShoppingListId: 'list-1' });
    renderPantryTab({ pantries: [stocked], role: 'GUEST' });
    await pickPlace('outOfStock');

    const why = tShoppingList('shoppingListPicker.noAddPermission', {
      listName: 'Groceries',
    });
    const [cart] = screen.getAllByLabelText(
      accessibilityLabelOf(t('labels.addToShoppingList'), why),
    );
    fireEvent.press(cart!);

    expect(toastService.info).toHaveBeenCalledWith(why);
  });

  it('counts as newly added once it is bought again, with no connection too', async () => {
    const added = (daysAgo: number) =>
      `${addDaysToKey(todayKey(), -daysAgo)}T08:00:00.000Z`;
    renderPantryTab({
      pantries: [
        {
          ...kitchen,
          items: [
            { ...ranOut(milk, 1), createdAt: added(290) },
            aPantryItem({ id: 'eggs', name: 'Eggs', createdAt: added(9) }),
            aPantryItem({ id: 'bread', name: 'Bread', createdAt: added(3) }),
          ],
        },
      ],
      writesTo: new EdgeServer().health('down'),
      realLinks: true,
      sort: { field: 'ADDED_AT', direction: 'DESC' },
    });
    await pickPlace('outOfStock');

    takeRowAction('Milk', 'restock');
    await save();
    await pickPlace('all');

    expect(shownOf('Milk', 'Eggs', 'Bread')).toEqual(['Milk', 'Bread', 'Eggs']);
  });

  it('is found by name below what is there, a finished brand of a food held in another too', async () => {
    renderPantryTab({
      pantries: [
        {
          ...kitchen,
          items: [
            ranOut({ ...milk, name: 'Dairy milk' }, 1),
            ranOut({ ...milk, id: 'milk-2', name: 'Farm milk' }, 1),
            aPantryItem({ ...milk, id: 'milk-3', name: 'Store milk' }),
            aPantryItem({ id: 'almond', name: 'Almond milk' }),
            ranOut({ id: 'salt', name: 'Salt' }, 1),
          ],
        },
      ],
      sort: { field: 'ITEM_NAME', direction: 'ASC' },
    });
    const milks = ['Dairy milk', 'Farm milk', 'Store milk', 'Almond milk'];
    expect(countOn('outOfStock')).toBe('1');

    search('milk');
    expect(shownOf(...milks)).toEqual([
      'Almond milk',
      'Store milk',
      'Dairy milk',
      'Farm milk',
    ]);
    // The filter's chip, and the two rows.
    expect(screen.getAllByText(t('pantryScreen.outOfStock'))).toHaveLength(3);

    await pickPlace('outOfStock');
    expect(shownOf(...milks)).toEqual([]);
    expect(
      screen.getByText(t('pantryScreen.searchFoundElsewhere', { count: 4 })),
    ).toBeVisible();
    search('salt');
    expect(screen.getByText('Salt')).toBeVisible();
  });
});

describe('arriving on the tab', () => {
  it('asks to turn notifications on where the pantry holds dated food, which holds back the tour', async () => {
    startTutorialSession();
    osNotificationPermission({ allowed: false });
    const alert = jest
      .spyOn(alertService, 'alert')
      .mockImplementation(() => undefined);
    renderPantryTab({ pantries: [datedKitchen], pushOn: false });
    await act(async () => undefined);

    expect(alert).toHaveBeenCalledTimes(1);
    expect(alert).toHaveBeenCalledWith(
      tNotifications('notifications.expiryAsk.title'),
      tNotifications('notifications.expiryAsk.message', { item: 'Milk' }),
      expect.anything(),
    );
    // The session's one unasked slot, which a tour shows only while it is free.
    expect(
      renderHook(() => useTutorialSession()).result.current.unprompted,
    ).not.toBeNull();
    alert.mockRestore();
  });

  it('switches to the home a link names', async () => {
    renderPantryTab({ params: { homeId: 'h2' } });

    expect(useStore.getState().selectedHomeId).toBe('h2');
  });

  it('shows the pantry a notification names, in the home it is in', async () => {
    useStore.setState({ selectedHomeId: 'h2', selectedPantryId: 'p9' });
    renderPantryTab({
      params: { pantryId: 'p2' },
      pantries: [
        { id: 'p1', name: 'Cellar' },
        { id: 'p2', name: 'Garage' },
      ],
    });

    expect(useStore.getState()).toMatchObject({
      selectedHomeId: 'h1',
      selectedPantryId: 'p2',
    });
    expect(screen.getByText('Garage')).toBeVisible();
  });

  it.each([
    { how: 'once it arrives', picked: null, shown: 'p2' },
    { how: 'not over one picked meanwhile', picked: 'Cellar', shown: 'p3' },
  ])(
    'shows the pantry a notification names in a home just joined, $how',
    async ({ picked, shown }) => {
      const server = new EdgeServer();
      answerScope(server, aHome({ id: 'h2', pantries: ['p2'] }));
      answerScope(server, aPantry({ id: 'p2', name: 'Garage', homeId: 'h2' }));
      renderPantryTab({
        params: { pantryId: 'p2' },
        pantries: [kitchen, { id: 'p3', name: 'Cellar' }],
        server,
      });
      expect(pantryScreen().getByText('Kitchen')).toBeVisible();

      if (picked) {
        fireEvent.press(screen.getByTestId(pantryTestIDs.selectPantryButton));
        fireEvent.press(screen.getByText(picked));
      }
      await act(() => reachRead(server));

      expect(useStore.getState().selectedPantryId).toBe(shown);
    },
  );

  it("opens Select pantry from the pantry's name", async () => {
    renderPantryTab();
    expect(screen.queryByText(t('labels.selectPantry'))).toBeNull();

    fireEvent.press(screen.getByTestId(pantryTestIDs.selectPantryButton));

    expect(screen.getByText(t('labels.selectPantry'))).toBeTruthy();
  });

  it('clears a scroll to the top it was asked for', async () => {
    useStore.setState({ pendingPantryScrollToTop: true });
    renderPantryTab();

    expect(useStore.getState().pendingPantryScrollToTop).toBe(false);
  });
});

describe('its tours', () => {
  const PANTRY_TOUR = 'pantry_tutorial_settings';
  // A spotlight measures where its target is laid out.
  const laidOut: LaidOut = { x: 16, y: 60, width: 140, height: 28 };

  beforeEach(() => {
    tutorialSession.endGuide(PANTRY_TOUR);
    tutorialSession.endGuide(GUIDE_TOURS.stock);
  });

  it('with one pantry, starts at adding: switching needs a second', async () => {
    tutorialSession.startGuide(PANTRY_TOUR);
    const viewed = stepViewed('pantry_tutorial_add');

    renderPantryTab({ layout: laidOut });
    // Its step shows through a render, which `act` would hold while awaited.
    await viewed;

    expect(
      screen.getByLabelText(t('pantryScreen.tutorialAddItemsTitle')),
    ).toBeTruthy();
  });

  it('with two pantries, starts at switching between them', async () => {
    tutorialSession.startGuide(PANTRY_TOUR);
    const viewed = stepViewed('pantry_tutorial_settings');

    renderPantryTab({
      pantries: [kitchen, { id: 'p2', name: 'Garage' }],
      layout: laidOut,
    });
    // Its step shows through a render, which `act` would hold while awaited.
    await viewed;

    expect(screen.getByLabelText(t('labels.pantrySettings'))).toBeTruthy();
  });

  it('offline, says a receipt needs a connection and opens no scanner', async () => {
    useStore.setState({ apiReachable: false });
    tutorialSession.startGuide(GUIDE_TOURS.stock);
    const viewed = stepViewed('stock_guide_receipt');

    renderPantryTab({ layout: laidOut });
    // Its step shows through a render, which `act` would hold while awaited.
    await viewed;
    expect(screen.getByText(t('pantryScreen.stockGuideOffline'))).toBeTruthy();

    fireEvent.press(screen.getByLabelText(t('labels.scanReceipt')));

    expect(
      screen.queryByText(standInText('Receipts', { screen: 'ReceiptScan' })),
    ).toBeNull();
  });
});
