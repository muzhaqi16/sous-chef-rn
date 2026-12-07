import React, { useEffect } from 'react';
import { RefreshControl } from 'react-native';
import { FlashList } from '@shopify/flash-list';
import {
  act,
  fireEvent,
  screen,
  userEvent,
  within,
} from '@testing-library/react-native';
import { makeCache } from '#apollo/cache';
import { recordMock, renderWithApollo } from '#/test-utils/apolloMockProvider';
import { operationLog } from '#/test-utils/operationLog';
import { screenShows, withDeadline } from '#/test-utils/cacheWaits';
import { controlNear } from '#/test-utils/controlNear';
import { anAccount } from '#/test-utils/builders/account';
import { reachRead, reachReads } from '#/test-utils/builders/feed';
import {
  EdgeServer,
  renderOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { aShoppingList } from '#/test-utils/builders/shoppingList';
import {
  homeShoppingList,
  holdListsInReplica,
  landLines,
  landLists,
  listLine,
  ownShoppingList,
  type ListLine,
  type ShoppingListNode,
} from '#/test-utils/fixtures/shoppingListFixtures';
import { useStore } from '#store';
import { holdHomes } from '#/test-utils/fixtures/homeRows';
import { isRecord } from '#utils/isRecord';
import { alertService } from '#services/alertService';
import { t } from '#i18n';
import { MembershipRole } from '#graphql/generated/schemaTypes';
import { markFeatureHintShown } from '#hooks/settings/useFeatureHint';
import {
  startTutorialSession,
  tutorialSession,
} from '#hooks/ui/tutorialSession';
import { GUIDE_TOURS } from '#domain/guides';
import { kitTestIDs } from '#components/testIDs';
import { Telemetry } from '#services/telemetry';
import { FIRST_SHOP_STEP } from '#features/shoppingList/context/useFirstShopTour';
import {
  TabBarActionsProvider,
  useTabBarSetters,
  useTabBarState,
  type TabBarAddAction,
} from '#context/TabBarActionsContext';
import {
  AddItemToShoppingListDocument,
  GetShoppingListSuggestionsDocument,
  RemoveItemFromShoppingListDocument,
  BulkRemoveItemsFromShoppingListDocument,
  UpdateShoppingListItemDocument,
} from '#features/shoppingList/graphql/shoppingList.generated';
import { MovePurchasedItemsToPantryDocument } from '#features/shoppingList/hooks/useBatchMoveToPantry.generated';
import { MoveToPantryPurchaseInfoDocument } from '#features/shoppingList/components/moveToPantry/MoveToPantryModal.generated';
import {
  AutocompleteItemsDocument,
  SearchItemsSemanticDocument,
} from '#operations/item/item.generated';
import { shoppingListTestIDs } from '#features/shoppingList/testIDs';
import { ShoppingListMain } from '../ShoppingListMain';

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
// Jest lays nothing out, so a measured target reports a fixed rect.
jest.mock('#hooks/ui/useMeasuredRect', () => {
  const { useEffect: useMountEffect } = jest.requireActual('react');
  return {
    useMeasuredRect: (
      onMeasure?: (rect: {
        x: number;
        y: number;
        width: number;
        height: number;
      }) => void,
    ) => {
      useMountEffect(() => {
        onMeasure?.({ x: 16, y: 60, width: 140, height: 28 });
      }, [onMeasure]);
      return { ref: { current: null }, measure: () => undefined };
    },
  };
});

// A skeleton's minimum time on screen is a clock, held by its own test: here
// it goes as soon as the list has painted, not 280 ms later.
jest.mock('#features/shoppingList/hooks/useMinimumVisible', () => ({
  useMinimumVisible: (active: boolean) => active,
}));

const mockNav = jest
  .requireMock('#hooks/navigation/useAppNavigation')
  .useAppNavigation();

const USER_ID = 'user-1';
const member = {
  id: USER_ID,
  email: 'member@example.com',
  emailVerified: true,
  onBoarded: true,
};

const GROCERIES = homeShoppingList('list-1', 'Groceries');
const WEEKEND = homeShoppingList('list-2', 'Weekend');

/** What the shell's tab bar reads from the screen. */
const shell: {
  addMenu?: readonly TabBarAddAction[];
  menuOpen?: boolean;
  scan?: () => void;
} = {};

/** Stands where FloatingTabBar does: marks the tab active, places +, reads it. */
function TabBar() {
  const { setActiveTab, setAddButtonRect } = useTabBarSetters();
  const { addMenu, isAddMenuOpen, onScanPress } = useTabBarState();
  useEffect(() => {
    setActiveTab('ShoppingList');
    setAddButtonRect({ x: 300, y: 760, width: 56, height: 56 });
  }, [setActiveTab, setAddButtonRect]);
  useEffect(() => {
    shell.addMenu = addMenu;
    shell.menuOpen = isAddMenuOpen;
    shell.scan = onScanPress;
  });
  return null;
}

/** Runs a row's swipe action, as a screen reader offers it. */
const rowAction = (lineId: string, actionName: string) =>
  fireEvent(
    screen.getByTestId(shoppingListTestIDs.itemRow(lineId)),
    'accessibilityAction',
    { nativeEvent: { actionName } },
  );

/** Presses `label` on the last alert raised, as the person answers it. */
async function answerAlert(label: string) {
  const [, , buttons] = jest.mocked(alertService.alert).mock.calls.at(-1) ?? [];
  const { onPress } = buttons?.find(button => button.text === label) ?? {};
  if (!onPress) throw new Error(`no ${label} on the last alert`);
  await act(async () => {
    onPress();
  });
}

const menuEntry = (key: string) =>
  shell.addMenu?.find(action => action.key === key);

const purchasedTab = () =>
  screen.getByTestId(
    kitTestIDs.filterTab(shoppingListTestIDs.tabBarPrefix, 'purchased'),
  );

/**
 * A sheet asks for what only an open one reads: the add sheet its suggestions,
 * the move sheet the line's purchase.
 */
const addSheetOpened = () => log.requested(GetShoppingListSuggestionsDocument);
const moveSheetOpened = () => log.requested(MoveToPantryPurchaseInfoDocument);

/** The reads a move sheet makes on opening, left unanswered. */
const moveSheetReads = () => [
  recordMock(MoveToPantryPurchaseInfoDocument, { held: true }),
];

let log = operationLog();

/** Resolves when a tour shows the step, the signal its spotlight is up. */
const stepViewed = (featureId: string) =>
  withDeadline(
    done => {
      jest.spyOn(Telemetry, 'trackEvent').mockImplementation((name, props) => {
        if (name === 'tour_step_viewed' && props?.feature_id === featureId) {
          done();
        }
      });
      return () => undefined;
    },
    () => `the tour never showed ${featureId}`,
  );

interface Visit {
  lists?: ShoppingListNode[];
  lines?: ListLine[];
  /**
   * The lists the device has read in full; it holds nothing yet of the rest
   * of `lists`, which are in the person's reach. Every list by default.
   */
  held?: string[];
  /** The reach of the person's lists has not been read yet. */
  holdLists?: boolean;
  /** Answers ahead of the ones every visit gets. */
  answers?: ReturnType<typeof recordMock>[];
  /** The list the device last showed. */
  selected?: string | null;
  /** The viewer's role in the lists' home. */
  role?: MembershipRole;
}

/** The list tab as HomeTabs mounts it, over the lists the device holds. */
async function openListTab({
  lists = [GROCERIES, WEEKEND],
  lines = [],
  held = lists.map(({ id }) => id),
  holdLists = false,
  selected = lists[0]?.id ?? null,
  answers = [],
  role = MembershipRole.Owner,
}: Visit = {}) {
  useStore.setState({ selectedShoppingListId: selected });
  holdHomes([{ id: 'h1', name: 'Family', role, pantries: ['p1'] }]);
  landLists(
    lists.filter(({ id }) => held.includes(id)),
    { reached: holdLists ? null : lists.map(({ id }) => id) },
  );
  const [first] = lists;
  if (first && held.includes(first.id)) landLines(first.id, lines);
  const cache = makeCache();
  const view = renderWithApollo(
    <TabBarActionsProvider>
      <TabBar />
      <ShoppingListMain />
    </TabBarActionsProvider>,
    {
      cache,
      links: [log.link],
      operationMocks: [
        ...answers.map(answer => answer.mock),
        // An open add sheet asks for suggestions; a test that needs them
        // answers them ahead of this.
        recordMock(GetShoppingListSuggestionsDocument, { held: true }).mock,
      ],
    },
  );
  await act(() => Promise.resolve());
  return { ...view, cache };
}

const MILK = listLine('line-1', 'Milk');
const EGGS = listLine('line-2', 'Eggs');
const BREAD = listLine('line-3', 'Bread');
const BOUGHT_OATS = listLine('line-9', 'Oats', { bought: true });
const BOUGHT_RICE = listLine('line-10', 'Rice', { bought: true });

holdListsInReplica();

beforeEach(() => {
  jest.clearAllMocks();
  mockRoute.params = {};
  shell.addMenu = undefined;
  shell.menuOpen = undefined;
  shell.scan = undefined;
  log = operationLog();
  useStore.setState({
    user: member,
    selectedShoppingListId: 'list-1',
    isOnline: true,
    apiReachable: true,
    storeMode: false,
    budgetAndPrices: false,
    // Tips on, none seen yet, and no tip shown unasked yet.
    showTutorials: true,
    featureHintsShown: {},
    lastUnpromptedTipAt: {},
  });
  // A guide finished before: the list's tips wait to be asked for.
  markFeatureHintShown('shopping_interactive_tutorial', USER_ID);
  // The + menu belongs to the tab navigation says is focused.
  mockNav.navigation.getState.mockReturnValue({
    type: 'tab',
    index: 0,
    routes: [{ name: 'ShoppingList' }],
  });
  tutorialSession.endGuide(GUIDE_TOURS.shop);
  // A session shows one tip unasked; each test is a session of its own.
  startTutorialSession();
});

describe('a list', () => {
  it('is named in the header, and shows its lines', async () => {
    await openListTab({ lines: [MILK, EGGS] });

    expect(screen.getByText('Groceries')).toBeTruthy();
    expect(screen.getByLabelText('Milk')).toBeTruthy();
    expect(screen.getByLabelText('Eggs')).toBeTruthy();
  });

  it('is switched from the header', async () => {
    await openListTab();
    const user = userEvent.setup();

    await user.press(
      screen.getByTestId(shoppingListTestIDs.listSelectorButton),
    );
    await user.press(screen.getByText('Weekend'));

    expect(useStore.getState().selectedShoppingListId).toBe('list-2');
  });

  // The device remembers which list it showed, so its lines can come first.
  it('keeps its lines on screen while the lists are still coming', async () => {
    await openListTab({ lines: [MILK, EGGS], holdLists: true });

    expect(screen.getByLabelText('Milk')).toBeTruthy();
  });

  it('acts on its lines while the lists are still coming', async () => {
    await openListTab({ lines: [MILK], holdLists: true });

    fireEvent.press(screen.getByTestId(shoppingListTestIDs.itemRow('line-1')));
    act(() => menuEntry('search')?.onPress());

    expect(mockNav.toShoppingListItemDetail).toHaveBeenCalledWith({
      listId: 'list-1',
      itemId: 'line-1',
    });
    await expect(addSheetOpened()).resolves.toBeUndefined();
  });

  it('is opened on the list a link names', async () => {
    mockRoute.params = { listId: 'list-2' };

    await openListTab();

    expect(useStore.getState().selectedShoppingListId).toBe('list-2');
  });

  it('searches its lines', async () => {
    await openListTab({ lines: [MILK, EGGS] });

    await userEvent
      .setup()
      .type(screen.getByTestId(shoppingListTestIDs.searchInput), 'Mil');

    expect(screen.getByLabelText('Milk')).toBeTruthy();
    expect(screen.queryByLabelText('Eggs')).not.toBeOnTheScreen();
  });
});

describe('a line', () => {
  it('is ticked by its checkbox', async () => {
    const tick = recordMock(UpdateShoppingListItemDocument, { held: true });
    await openListTab({ lines: [MILK], answers: [tick] });

    fireEvent.press(
      screen.getByTestId(shoppingListTestIDs.itemCheckbox('line-1')),
    );
    await log.requested(UpdateShoppingListItemDocument);

    expect(tick.fired[0]).toMatchObject({
      input: { id: 'line-1', purchaseTracking: { isPurchased: true } },
    });
  });

  it('records what was bought from a long-press, ticking nothing first', async () => {
    const purchase = recordMock(UpdateShoppingListItemDocument, { held: true });
    await openListTab({
      lines: [listLine('line-1', 'Milk', { quantity: 2 })],
      answers: [purchase],
    });

    fireEvent(
      screen.getByTestId(shoppingListTestIDs.itemRow('line-1')),
      'longPress',
    );
    const quantity = screen.getByTestId(
      shoppingListTestIDs.purchaseQuantityInput,
    );
    // Seeded from the line only once its sheet opens.
    expect(quantity.props.value).toBe('2');
    fireEvent.changeText(quantity, '3');
    fireEvent.press(
      controlNear(
        screen.getByText(t('purchaseAmountSheet.title')),
        t('labels.save'),
      ),
    );
    await log.requested(UpdateShoppingListItemDocument);

    expect(purchase.fired[0]).toMatchObject({
      input: {
        id: 'line-1',
        purchaseTracking: { isPurchased: true, purchasedQuantity: 3 },
      },
    });
  });

  it('opens its detail', async () => {
    await openListTab({ lines: [MILK] });

    fireEvent.press(screen.getByTestId(shoppingListTestIDs.itemRow('line-1')));

    expect(mockNav.toShoppingListItemDetail).toHaveBeenCalledWith({
      listId: 'list-1',
      itemId: 'line-1',
    });
  });

  it('opens its edit from its swipe', async () => {
    await openListTab({ lines: [MILK] });

    rowAction('line-1', 'edit');

    expect(mockNav.toEditItem).toHaveBeenCalledWith({
      listId: 'list-1',
      itemId: 'line-1',
    });
  });

  it('is removed from its swipe', async () => {
    const removal = recordMock(RemoveItemFromShoppingListDocument, {
      held: true,
    });
    await openListTab({ lines: [MILK], answers: [removal] });

    rowAction('line-1', 'delete');
    await log.requested(RemoveItemFromShoppingListDocument);

    expect(removal.fired[0]).toMatchObject({ input: { id: 'line-1' } });
  });
});

describe('the bought lines', () => {
  it('put a line away into a pantry', async () => {
    await openListTab({ lines: [BOUGHT_OATS], answers: moveSheetReads() });
    fireEvent.press(purchasedTab());

    fireEvent.press(
      screen.getByTestId(shoppingListTestIDs.itemMoveToPantry('line-9')),
    );

    await expect(moveSheetOpened()).resolves.toBeUndefined();
  });

  // Only a list in a home has a pantry to move to.
  it.each([
    ['in a home', GROCERIES, true],
    ['of the person’s own', ownShoppingList('list-1', 'Groceries'), false],
  ])('are moved all at once from a list %s', async (_, list, offered) => {
    await openListTab({ lists: [list], lines: [BOUGHT_OATS] });

    fireEvent.press(purchasedTab());

    expect(
      screen.queryByTestId(shoppingListTestIDs.batchMoveToPantryButton) !==
        null,
    ).toBe(offered);
  });
});

describe('the tabs', () => {
  const tab = (key: 'shopping' | 'purchased') =>
    screen.getByTestId(
      kitTestIDs.filterTab(shoppingListTestIDs.tabBarPrefix, key),
    );
  const clearButton = () =>
    screen.queryByTestId(shoppingListTestIDs.clearAllButton);
  const moveAllButton = () =>
    screen.queryByTestId(shoppingListTestIDs.batchMoveToPantryButton);
  /** The list showing a line, as FlashList is handed it. */
  const listShowing = (lineId: string) => {
    const list = screen.UNSAFE_getAllByType(FlashList).find(candidate => {
      const rows: unknown = candidate.props.data;
      return (
        Array.isArray(rows) &&
        rows.some(row => isRecord(row) && row.id === lineId)
      );
    });
    if (!list) throw new Error(`no list shows ${lineId}`);
    return list;
  };

  it('count each tab’s lines', async () => {
    await openListTab({
      lines: [MILK, EGGS, BREAD, BOUGHT_OATS, BOUGHT_RICE],
    });

    expect(within(tab('shopping')).getByText('3')).toBeTruthy();
    expect(within(tab('purchased')).getByText('2')).toBeTruthy();
  });

  it.each([
    [
      'shopping',
      'clearShoppingTitle',
      'clearShoppingBody',
      2,
      ['line-1', 'line-2'],
    ],
    ['bought', 'clearPurchasedTitle', 'clearPurchasedBody', 1, ['line-9']],
  ] as const)(
    'clear the %s lines from their own tab once asked',
    async (shown, title, body, count, ids) => {
      const removal = recordMock(BulkRemoveItemsFromShoppingListDocument, {
        held: true,
      });
      await openListTab({
        lines: [MILK, EGGS, BOUGHT_OATS],
        answers: [removal],
      });
      if (shown === 'bought') fireEvent.press(purchasedTab());

      fireEvent.press(screen.getByTestId(shoppingListTestIDs.clearAllButton));
      expect(alertService.alert).toHaveBeenLastCalledWith(
        t(`shoppingListTabs.${title}`),
        t(`shoppingListTabs.${body}`, { count }),
        expect.any(Array),
      );
      await answerAlert(t('shoppingListTabs.clearAll'));
      await log.requested(BulkRemoveItemsFromShoppingListDocument);

      expect(removal.fired[0]).toMatchObject({ input: { ids } });
    },
  );

  it('offer neither Clear nor a move on a tab with nothing on it', async () => {
    await openListTab({ lines: [MILK] });

    fireEvent.press(purchasedTab());

    expect(clearButton()).not.toBeOnTheScreen();
    expect(moveAllButton()).not.toBeOnTheScreen();
  });

  it('offer a guest no Clear', async () => {
    await openListTab({
      lists: [homeShoppingList('list-1', 'Groceries')],
      lines: [MILK],
      role: MembershipRole.Guest,
    });

    expect(screen.getByLabelText('Milk')).toBeTruthy();
    expect(clearButton()).not.toBeOnTheScreen();
  });

  it('move every bought line to the pantry once asked, from the bought tab alone', async () => {
    const move = recordMock(MovePurchasedItemsToPantryDocument, {
      held: true,
    });
    await openListTab({ lines: [MILK, BOUGHT_OATS], answers: [move] });
    expect(moveAllButton()).not.toBeOnTheScreen();

    fireEvent.press(purchasedTab());
    fireEvent.press(
      screen.getByTestId(shoppingListTestIDs.batchMoveToPantryButton),
    );
    const [title, body, buttons] =
      jest.mocked(alertService.alert).mock.calls.at(-1) ?? [];
    expect([title, body]).toEqual([
      t('shoppingListTabs.moveAllTitle'),
      t('shoppingListTabs.moveAllBody', { count: 1 }),
    ]);
    // Nothing is lost by it, so it is not asked as a destructive action.
    expect(
      buttons?.find(button => button.text === t('shoppingListTabs.moveAll'))
        ?.style,
    ).toBe('default');
    await answerAlert(t('shoppingListTabs.moveAll'));
    await log.requested(MovePurchasedItemsToPantryDocument);

    expect(move.fired[0]).toMatchObject({
      input: {
        shoppingListId: 'list-1',
        pantryItemHints: [
          expect.objectContaining({ shoppingListItemId: 'line-9' }),
        ],
      },
    });
    expect(
      screen.getByTestId(shoppingListTestIDs.batchMoveToPantryButton),
    ).toBeDisabled();
  });

  // Reanimated's reaction is a stand-in, so the bar's hiding is not seen here:
  // what the list on screen is handed to report its scrolling is.
  it('let the list on screen report its scrolling, whichever tab it is', async () => {
    await openListTab({ lines: [MILK, BOUGHT_OATS] });
    expect(listShowing('line-1').props.onScroll).toEqual(expect.any(Function));

    fireEvent.press(purchasedTab());

    expect(listShowing('line-9').props.onScroll).toEqual(expect.any(Function));
  });
});

describe('an empty list', () => {
  const listCalledEmpty = () =>
    screen.queryByText(t('shoppingListScreen.emptyTitle'));

  it('says so, and asks the feed again on a pull', async () => {
    const server = new EdgeServer();
    renderOnDevice(
      <TabBarActionsProvider>
        <TabBar />
        <ShoppingListMain />
      </TabBarActionsProvider>,
      {
        seed: [
          anAccount({ id: USER_ID }),
          aShoppingList({ id: 'list-1', name: 'Groceries' }),
        ],
        link: server.link,
        feed: true,
      },
    );
    await reachRead(server);
    expect(listCalledEmpty()).toBeTruthy();

    act(() => {
      screen.UNSAFE_getByType(RefreshControl).props.onRefresh();
    });

    await reachRead(server, 2);
    expect(reachReads(server)).toHaveLength(2);
  });

  it('is not one holding only bought lines', async () => {
    await openListTab({ lines: [BOUGHT_OATS] });

    expect(listCalledEmpty()).not.toBeOnTheScreen();
    fireEvent.press(purchasedTab());
    expect(screen.getByLabelText('Oats')).toBeTruthy();
  });

  it('is not one a search matched nothing on, which says so and adds what was searched for', async () => {
    await openListTab({ lines: [MILK] });
    const user = userEvent.setup();

    await user.type(screen.getByTestId(shoppingListTestIDs.searchInput), 'Zuc');

    expect(listCalledEmpty()).not.toBeOnTheScreen();
    expect(
      screen.getByText(t('empty.noResultsFor', { query: 'Zuc' })),
    ).toBeTruthy();
    await user.press(screen.getByText(t('labels.addItem')));
    await addSheetOpened();
    expect(shell.menuOpen).toBeFalsy();
  });

  it('is not one whose lines are still coming', async () => {
    await openListTab({ lines: [MILK], held: ['list-2'] });

    expect(listCalledEmpty()).not.toBeOnTheScreen();
  });
});

describe('the header', () => {
  it('offers neither store mode nor budget & prices until they are turned on', async () => {
    await openListTab();

    expect(
      screen.queryByTestId(shoppingListTestIDs.storeModeButton),
    ).not.toBeOnTheScreen();
    expect(
      screen.queryByTestId(shoppingListTestIDs.budgetAndPricesButton),
    ).not.toBeOnTheScreen();
  });

  it('opens store mode and budget & prices on the list on screen', async () => {
    useStore.setState({ storeMode: true, budgetAndPrices: true });
    await openListTab();

    fireEvent.press(screen.getByTestId(shoppingListTestIDs.storeModeButton));
    fireEvent.press(
      screen.getByTestId(shoppingListTestIDs.budgetAndPricesButton),
    );

    expect(mockNav.toStoreMode).toHaveBeenCalledWith({ listId: 'list-1' });
    expect(mockNav.toListBudget).toHaveBeenCalledWith({ listId: 'list-1' });
  });
});

describe('the + menu', () => {
  it('offers search, barcode and manual adds for the list on screen', async () => {
    await openListTab();

    expect(shell.addMenu?.map(action => action.key)).toEqual([
      'search',
      'barcode',
      'manual',
    ]);
    act(() => menuEntry('barcode')?.onPress());
    expect(mockNav.toBarcode).toHaveBeenCalledWith({
      source: 'shoppingList',
      shoppingListId: 'list-1',
    });
  });

  it('opens the search add', async () => {
    await openListTab();

    act(() => menuEntry('search')?.onPress());

    await expect(addSheetOpened()).resolves.toBeUndefined();
  });

  it('opens the manual add on its form', async () => {
    await openListTab();

    act(() => menuEntry('manual')?.onPress());
    await addSheetOpened();

    expect(
      screen.getByTestId(shoppingListTestIDs.addSheetNameInput),
    ).toBeTruthy();
  });

  it('searches the catalog for the list’s search, and clears it on an add', async () => {
    const catalog = recordMock(AutocompleteItemsDocument, {
      data: {
        autocompleteItems: {
          __typename: 'AutocompleteResult',
          suggestions: [
            { __typename: 'ItemSuggestion', id: 'item-milk', name: 'Milk' },
          ],
        },
      },
    });
    const add = recordMock(AddItemToShoppingListDocument, {
      data: {
        addItemsToShoppingList: {
          __typename: 'AddItemsToShoppingListPayload',
          results: [{ success: true, item: { id: 'line-milk' } }],
        },
      },
    });
    // The search the typing pauses for, left unanswered.
    const meaning = recordMock(SearchItemsSemanticDocument, { held: true });
    const { client } = await openListTab({
      lines: [EGGS],
      answers: [catalog, add, meaning],
    });
    const search = screen.getByTestId(shoppingListTestIDs.searchInput);
    await userEvent.setup().type(search, 'Mil');

    act(() => menuEntry('search')?.onPress());
    await addSheetOpened();
    const matches = {
      query: AutocompleteItemsDocument,
      variables: { input: { query: 'Mil', limit: 10 } },
    };
    await act(() =>
      screenShows(
        client,
        matches,
        () => client.readQuery(matches)?.autocompleteItems.suggestions,
        found => !!found?.length,
      ),
    );
    fireEvent.press(
      screen.getByLabelText(t('a11y.quickAdd', { name: 'Milk' })),
    );
    await log.landed(AddItemToShoppingListDocument);

    expect(catalog.fired).toContainEqual({
      input: expect.objectContaining({ query: 'Mil' }),
    });
    expect(search.props.value).toBe('');
  });

  it('offers only a new list with no list to add to', async () => {
    await openListTab({ lists: [] });

    expect(shell.addMenu?.map(action => action.key)).toEqual(['createList']);
    act(() => menuEntry('createList')?.onPress());
    expect(mockNav.toListSettings).toHaveBeenCalled();
  });

  it('opens from an empty list’s Add item', async () => {
    await openListTab();

    fireEvent.press(screen.getByText(t('labels.addItem')));

    expect(shell.menuOpen).toBe(true);
  });

  it('opens from the Add item of a Shopping tab whose every line is bought', async () => {
    await openListTab({ lines: [BOUGHT_OATS] });

    fireEvent.press(screen.getByText(t('labels.addItem')));

    expect(shell.menuOpen).toBe(true);
  });

  it('says why a guest may not add', async () => {
    await openListTab({ role: MembershipRole.Guest });

    expect(menuEntry('search')).toMatchObject({
      disabledReason: t('shoppingListScreen.noAddPermission'),
      pending: false,
    });
  });

  it('scans a barcode onto the list from the tab bar', async () => {
    await openListTab();

    act(() => shell.scan?.());

    expect(mockNav.toBarcode).toHaveBeenCalledWith({
      source: 'shoppingList',
      shoppingListId: 'list-1',
    });
  });
});

describe('with no lists', () => {
  it('offers to create one', async () => {
    await openListTab({ lists: [] });

    fireEvent.press(screen.getByText(t('shoppingListScreen.noListsAction')));

    expect(mockNav.toListSettings).toHaveBeenCalled();
  });

  // Before the lists are read the app does not know whether any exist.
  it('offers a retry offline while the lists are not read, never a new list', async () => {
    useStore.setState({ apiReachable: false });
    await openListTab({ lists: [], holdLists: true });

    expect(screen.getByTestId('state-offline')).toBeTruthy();
    expect(
      screen.queryByText(t('shoppingListScreen.noListsAction')),
    ).not.toBeOnTheScreen();
  });
});

// A list shown read-only would claim a refusal the server never sent.
describe('while the list shown is not read yet', () => {
  it('shows a list it holds offline, never one it cannot read', async () => {
    useStore.setState({ apiReachable: false });
    await openListTab({ lines: [MILK], held: ['list-2'] });

    expect(useStore.getState().selectedShoppingListId).toBe('list-2');
    expect(screen.queryByLabelText('Milk')).not.toBeOnTheScreen();
    expect(screen.queryByTestId('state-error')).not.toBeOnTheScreen();
  });

  it('waits online, offering no retry', async () => {
    await openListTab({ held: ['list-2'] });

    expect(screen.queryByTestId('state-error')).not.toBeOnTheScreen();
    expect(screen.queryByTestId('state-offline')).not.toBeOnTheScreen();
  });
});

describe('the first-shop guide and the tips', () => {
  // Awaited outside `act`, which would hold the render that shows the step.
  it('points at the +, and from there opens the add sheet at its hint', async () => {
    tutorialSession.startGuide(GUIDE_TOURS.shop);
    const viewed = stepViewed(FIRST_SHOP_STEP.add);
    await openListTab();
    await viewed;

    fireEvent.press(screen.getByTestId(kitTestIDs.spotlightTarget));
    await addSheetOpened();

    expect(screen.getByTestId(shoppingListTestIDs.tourSheetHint)).toBeTruthy();
  });

  /** The guide picked up at `step`, the steps before it done. */
  const guideAt = (...done: string[]) => {
    done.forEach(featureId => markFeatureHintShown(featureId, USER_ID));
    tutorialSession.startGuide(GUIDE_TOURS.shop);
  };

  it('checks off the first line from its check step', async () => {
    guideAt(FIRST_SHOP_STEP.add, FIRST_SHOP_STEP.pick);
    const tick = recordMock(UpdateShoppingListItemDocument, { held: true });
    const viewed = stepViewed(FIRST_SHOP_STEP.check);
    await openListTab({ lines: [MILK], answers: [tick] });
    await viewed;

    fireEvent.press(screen.getByTestId(kitTestIDs.spotlightTarget));
    await log.requested(UpdateShoppingListItemDocument);

    expect(tick.fired[0]).toMatchObject({
      input: { id: 'line-1', purchaseTracking: { isPurchased: true } },
    });
  });

  it('steps aside while a sheet is open', async () => {
    guideAt(FIRST_SHOP_STEP.add, FIRST_SHOP_STEP.pick);
    const viewed = stepViewed(FIRST_SHOP_STEP.check);
    await openListTab({ lines: [MILK] });
    await viewed;

    fireEvent(
      screen.getByTestId(shoppingListTestIDs.itemRow('line-1')),
      'longPress',
    );

    expect(
      screen.queryByTestId(kitTestIDs.spotlightTarget),
    ).not.toBeOnTheScreen();
  });

  it('opens the move for the first bought line from its put-away step', async () => {
    guideAt(FIRST_SHOP_STEP.add, FIRST_SHOP_STEP.pick, FIRST_SHOP_STEP.check);
    const viewed = stepViewed(FIRST_SHOP_STEP.putAway);
    await openListTab({ lines: [BOUGHT_OATS], answers: moveSheetReads() });
    await viewed;

    fireEvent.press(screen.getByTestId(kitTestIDs.spotlightTarget));

    await expect(moveSheetOpened()).resolves.toBeUndefined();
  });

  // Each tip is asked for, so the session's rationing of unasked ones, which
  // the sequence's own test holds, stays out of what this screen decides.
  // The tip's overlay lets gestures through, so it draws only once Jest's
  // missing layout has measured it: the step coming up is what is held here.
  it('shows the swipe tip once the list holds three lines', async () => {
    tutorialSession.startGuide('list_swipe');
    const viewed = stepViewed('shopping_list_swipe');

    await openListTab({ lines: [MILK, EGGS, BREAD] });

    await expect(viewed).resolves.toBeUndefined();
  });

  it('offers to scan the receipt once bought lines wait to go in', async () => {
    tutorialSession.startGuide('list_receipt');
    const viewed = stepViewed('list_receipt_offer');
    await openListTab({ lines: [MILK, BOUGHT_OATS] });
    await viewed;

    fireEvent.press(screen.getByTestId(kitTestIDs.spotlightTarget));

    expect(mockNav.toReceiptScan).toHaveBeenCalledTimes(1);
  });
});
