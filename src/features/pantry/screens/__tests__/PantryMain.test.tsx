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
  type PantrySeed,
} from '#/test-utils/builders/pantry';
import type { LaidOut } from '#/test-utils/builders/layout';
import {
  addMenuEntries,
  pressAdd,
  renderTabOnDevice,
} from '#/test-utils/builders/homeTabs';
import { standIn, standInText } from '#/test-utils/builders/renderOnDevice';
import { osNotificationPermission } from '#/test-utils/osNotificationPermission';
import { EdgeServer } from '#/test-utils/builders/edgeServer';
import {
  answerReachAgain,
  reachRead,
  refuseReach,
} from '#/test-utils/builders/feed';
import { useStore } from '#store';
import { toastService } from '#services/toastService';
import {
  ACTIVATION_REACHED,
  RECIPE_OPENED,
} from '#entities/account/domain/tutorialProgress';
import { addDaysToKey } from '#domain/dateKey';
import { todayKey } from '#utils/dateUtils';
import { PantrySortOption } from '#features/pantry/domain/pantrySort';
import type { PantryItemOrder } from '#entities/account/domain/account';
import { UpdateUserPreferencesDocument } from '#operations/auth/user.generated';
import {
  startTutorialSession,
  tutorialSession,
  useTutorialSession,
} from '#hooks/ui/tutorialSession';
import { GUIDE_TOURS } from '#domain/guides';
import { alertService } from '#services/alertService';
import { Telemetry } from '#services/telemetry';
import { pantryTestIDs } from '#features/pantry/testIDs';
import { kitTestIDs } from '#components/testIDs';
import { translateIn } from '#i18n';

const t = translateIn('pantry');
const tNotifications = translateIn('notifications');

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
          ],
      layout,
      ...(server && { link: server.link, feed: true }),
      ...(writesTo && { link: writesTo.link }),
    },
  );
}

/** The swipe actions a row offers, by the name assistive tech reads them by. */
function rowActions(itemName: string) {
  const label = screen.getByText(itemName);
  let node: typeof label | null = label;
  while (node && !node.props.accessibilityActions) node = node.parent;
  return (node?.props.accessibilityActions ?? []).map(
    (action: { name: string }) => action.name,
  );
}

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

  it('tells a member who may not add why, naming the home', async () => {
    renderPantryTab({ role: 'GUEST' });

    await pressAdd();

    expect(toastService.info).toHaveBeenCalledWith(
      t('moveToPantry.cannotAddBody', { home: 'Smith Home' }),
    );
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

    fireEvent.changeText(
      screen.getByPlaceholderText(t('pantryScreen.searchPlaceholder')),
      'ri',
    );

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
    const search = (query: string) =>
      fireEvent.changeText(
        screen.getByPlaceholderText(t('pantryScreen.searchPlaceholder')),
        query,
      );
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
