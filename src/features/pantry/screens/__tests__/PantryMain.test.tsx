'use no memo';

import React, { useEffect } from 'react';

import { act, fireEvent, screen, within } from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import { aHome, noHomes } from '#/test-utils/builders/home';
import {
  aPantry,
  aPantryItem,
  type PantrySeed,
} from '#/test-utils/builders/pantry';
import type { LaidOut } from '#/test-utils/builders/layout';
import { renderOnDevice } from '#/test-utils/builders/renderOnDevice';
import { EdgeServer } from '#/test-utils/builders/edgeServer';
import {
  answerReachAgain,
  reachRead,
  refuseReach,
} from '#/test-utils/builders/feed';
import { useStore } from '#store';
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
  TabBarActionsProvider,
  useTabBarSetters,
  useTabBarState,
  type TabBarAddAction,
} from '#context/TabBarActionsContext';
import { tutorialSession } from '#hooks/ui/tutorialSession';
import { GUIDE_TOURS } from '#domain/guides';
import { Telemetry } from '#services/telemetry';
import { pantryTestIDs } from '#features/pantry/testIDs';
import { kitTestIDs } from '#components/testIDs';
import { t } from '#i18n';
import { PantryMain } from '../PantryMain';

jest.mock('#hooks/navigation/useAppNavigation');
// Navigation is the boundary: there is no navigator, so the screen counts as
// focused while mounted, on the route the test gives it.
const mockRoute: { params: Record<string, unknown> } = { params: {} };
jest.mock('@react-navigation/native', () => {
  const { useEffect: useMountEffect } = jest.requireActual('react');
  return {
    ...jest.requireActual('@react-navigation/native'),
    useFocusEffect: (effect: () => undefined | (() => void)) =>
      useMountEffect(effect, [effect]),
    useIsFocused: () => true,
    useRoute: () => mockRoute,
  };
});

const mockNav = jest
  .requireMock('#hooks/navigation/useAppNavigation')
  .useAppNavigation();

const kitchen: PantrySeed = {
  id: 'p1',
  name: 'Kitchen',
  items: [
    aPantryItem({ id: 'i1', name: 'Rice' }),
    aPantryItem({ id: 'i2', name: 'Beans' }),
  ],
  selected: true,
};

/** What the shell's tab bar reads from the screen. */
const shell: { addMenu?: readonly TabBarAddAction[] } = {};

/** Stands where FloatingTabBar does: marks the tab active, places +, reads its menu. */
function TabBar() {
  const { setActiveTab, setAddButtonRect } = useTabBarSetters();
  const { addMenu } = useTabBarState();
  useEffect(() => {
    setActiveTab('Pantry');
    setAddButtonRect({ x: 300, y: 760, width: 56, height: 56 });
  }, [setActiveTab, setAddButtonRect]);
  useEffect(() => {
    shell.addMenu = addMenu;
  });
  return null;
}

const menuAction = (key: string) =>
  shell.addMenu?.find(action => action.key === key);

/** Resolves when the tour shows the step, the signal the spotlight is up. */
const stepViewed = (featureId: string) =>
  new Promise<void>(resolve => {
    jest.mocked(Telemetry.trackEvent).mockImplementation((name, props) => {
      if (name === 'tour_step_viewed' && props?.feature_id === featureId) {
        resolve();
      }
    });
  });

/**
 * The pantry tab as HomeTabs mounts it, for the signed-in person, over the
 * Smith Home (unless there is `noHome`) and the pantries it holds.
 */
function renderPantryTab({
  noHome = false,
  homesUnread = false,
  pantries = [kitchen],
  role = 'OWNER',
  layout,
  server,
  writesTo,
  sort,
  progress,
  tipsOn,
}: {
  noHome?: boolean;
  /** The feed has not read the homes yet: none of them is held. */
  homesUnread?: boolean;
  pantries?: readonly PantrySeed[];
  role?: 'OWNER' | 'GUEST';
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
} = {}) {
  const account = anAccount({
    settings: {
      ...(sort && { pantryItemOrder: sort }),
      ...(progress && { tutorialProgressKeys: progress }),
      ...(tipsOn === false && { isTutorialsEnabled: false }),
    },
    ...(progress && { createdAt: new Date().toISOString() }),
  });
  const home = aHome({
    id: 'h1',
    name: 'Smith Home',
    role,
    pantries: pantries.map(({ id }) => id),
  });
  renderOnDevice(
    <TabBarActionsProvider>
      <TabBar />
      <PantryMain />
    </TabBarActionsProvider>,
    {
      seed: homesUnread
        ? [account]
        : [
            account,
            noHome ? noHomes : home,
            ...pantries.map(pantry => aPantry({ ...pantry, homeId: 'h1' })),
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
  mockRoute.params = {};
  shell.addMenu = undefined;
  useStore.setState({
    selectedHomeId: 'h1',
    selectedPantryId: 'p1',
    isHomeSelectionReady: true,
    isOnline: true,
    apiReachable: true,
    pendingPantryScrollToTop: false,
  });
  mockNav.navigation.getState.mockReturnValue({
    type: 'tab',
    index: 0,
    routes: [{ name: 'Pantry' }],
  });
});

describe('the + menu', () => {
  it('offers every way to add, in order', async () => {
    renderPantryTab();

    expect(shell.addMenu?.map(action => action.key)).toEqual([
      'search',
      'barcode',
      'receipt',
      'manual',
    ]);
  });

  it('opens each way to add', async () => {
    renderPantryTab();

    act(() => menuAction('barcode')?.onPress());
    expect(mockNav.toBarcode).toHaveBeenCalledWith({
      source: 'pantry',
      pantryId: 'p1',
    });

    act(() => menuAction('receipt')?.onPress());
    expect(mockNav.toReceiptScan).toHaveBeenCalled();

    act(() => menuAction('search')?.onPress());
    expect(Telemetry.trackEvent).toHaveBeenCalledWith(
      'add_pantry_item_clicked',
    );
  });

  it('with no home yet, takes the one step that gets one', async () => {
    useStore.setState({ selectedHomeId: null, selectedPantryId: null });
    renderPantryTab({ noHome: true, pantries: [] });

    expect(shell.addMenu).toEqual([
      expect.objectContaining({
        key: 'getStarted',
        label: t('labels.getStarted'),
      }),
    ]);
    act(() => shell.addMenu?.[0]?.onPress());
    expect(mockNav.toHomeManagement).toHaveBeenCalled();
  });

  it('with homes but none chosen, asks to choose one', async () => {
    renderPantryTab({ pantries: [] });
    act(() => {
      useStore.setState({ selectedHomeId: null, selectedPantryId: null });
    });

    expect(shell.addMenu).toEqual([
      expect.objectContaining({
        key: 'chooseHome',
        label: t('pantryScreen.noHomeSelectedAction'),
      }),
    ]);
  });

  it('with no pantry in the home, offers to make one, under the plain title', async () => {
    useStore.setState({ selectedPantryId: null });
    renderPantryTab({ pantries: [] });

    expect(shell.addMenu).toEqual([
      expect.objectContaining({ key: 'createPantry' }),
    ]);
    act(() => shell.addMenu?.[0]?.onPress());
    expect(mockNav.toPantrySettings).toHaveBeenCalled();
    expect(screen.getByText(t('labels.pantry'))).toBeTruthy();
  });

  it('tells a member who may not add why, naming the home', async () => {
    renderPantryTab({ role: 'GUEST' });

    const reason = t('moveToPantry.cannotAddBody', { home: 'Smith Home' });
    expect(
      shell.addMenu?.map(action => [action.key, action.disabledReason]),
    ).toEqual([
      ['search', reason],
      ['barcode', reason],
      ['receipt', reason],
      ['manual', reason],
    ]);
  });
});

describe('the list', () => {
  it("shows the pantry's items under its name, and opens one when pressed", async () => {
    renderPantryTab();

    expect(screen.getByText('Kitchen')).toBeTruthy();
    fireEvent.press(screen.getByText('Rice'));

    expect(mockNav.toPantryItemDetail).toHaveBeenCalledWith({ itemId: 'i1' });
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

  it('online, with no home downloaded yet, waits rather than calling it empty', () => {
    useStore.setState({ selectedPantryId: null });
    renderPantryTab({ homesUnread: true });

    expect(screen.getByText(t('labels.pantry'))).toBeTruthy();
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
  });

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

  it('offers the swipe actions only a member who may take them', async () => {
    renderPantryTab();
    expect(rowActions('Rice')).toEqual(
      expect.arrayContaining(['edit', 'delete']),
    );
  });

  it('offers a guest no edit or delete', async () => {
    renderPantryTab({ role: 'GUEST' });

    expect(rowActions('Rice')).not.toContain('edit');
    expect(rowActions('Rice')).not.toContain('delete');
  });

  it('offers to add from an empty pantry only to a member who may', async () => {
    renderPantryTab({ pantries: [{ ...kitchen, items: [] }] });
    expect(screen.getByText(t('labels.addItems'))).toBeTruthy();
  });

  it('offers a guest no add from an empty pantry', async () => {
    renderPantryTab({ pantries: [{ ...kitchen, items: [] }], role: 'GUEST' });

    expect(screen.queryByText(t('labels.addItems'))).toBeNull();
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
      pantries: [
        {
          ...kitchen,
          items: [
            aPantryItem({
              id: 'i3',
              name: 'Milk',
              expiresOn: addDaysToKey(todayKey(), 2),
            }),
          ],
        },
      ],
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
});

describe('arriving on the tab', () => {
  it('switches to the home a link names', async () => {
    mockRoute.params = { homeId: 'h2' };
    renderPantryTab();

    expect(useStore.getState().selectedHomeId).toBe('h2');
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

    expect(mockNav.toReceiptScan).not.toHaveBeenCalled();
  });
});
