import { Keyboard } from 'react-native';
import {
  act,
  fireEvent,
  renderHook,
  screen,
  userEvent,
  waitFor,
  within,
} from '@testing-library/react-native';
import { withDeadline } from '#/test-utils/cacheWaits';
import { controlNear } from '#/test-utils/controlNear';
import { anAccount } from '#/test-utils/builders/account';
import { answerScope, reachRead, reachReads } from '#/test-utils/builders/feed';
import { aHome } from '#/test-utils/builders/home';
import type { LaidOut } from '#/test-utils/builders/layout';
import {
  aPantry,
  aPantryItem,
  type PantryItemSeed,
} from '#/test-utils/builders/pantry';
import {
  addMenuEntries,
  pressAdd,
  renderTabOnDevice,
} from '#/test-utils/builders/homeTabs';
import { theReference } from '#/test-utils/builders/reference';
import { seedDevice } from '#/test-utils/builders/seed';
import {
  EdgeServer,
  standIn,
  standInText,
} from '#/test-utils/builders/renderOnDevice';
import {
  aListLine,
  aShoppingList,
  noShoppingLists,
  type ShoppingListLineSeed,
  type ShoppingListSeed,
} from '#/test-utils/builders/shoppingList';
import NavigationService from '#services/NavigationService';
import { useStore } from '#store';
import { resetSessionScopedStores } from '#store/sessionScopedStores';
import { alertService } from '#services/alertService';
import { toastService } from '#services/toastService';
import { translateIn } from '#i18n';
import { requirePlatform } from '#platform/install';
import {
  ErrorCode,
  ListStatus,
  MembershipRole,
  UnitType,
} from '#graphql/generated/schemaTypes';
import { hintKey } from '#entities/account/domain/tutorialProgress';
import {
  startTutorialSession,
  tutorialSession,
} from '#hooks/app/tutorialSession';
import { GUIDE_TOURS } from '#domain/guides';
import { kitTestIDs } from '#components/testIDs';
import { Telemetry } from '#services/telemetry';
import { FIRST_SHOP_STEP } from '#features/shoppingList/context/useFirstShopTour';
import {
  AddItemToShoppingListDocument,
  CorrectPurchasedItemsStoreDocument,
  GetShoppingListSuggestionsDocument,
  MarkShoppingListAsActiveDocument,
  MoveShoppingItemToPantryDocument,
  RemoveItemFromShoppingListDocument,
  BulkRemoveItemsFromShoppingListDocument,
  UpdateShoppingListItemDocument,
} from '#features/shoppingList/graphql/shoppingList.generated';
import { ListFeedSnapshotDocument } from '#features/shoppingList/offline/listFeed.generated';
import { MovePurchasedItemsToPantryDocument } from '#features/shoppingList/hooks/useBatchMoveToPantry.generated';
import {
  ItemSuggestionsDocument,
  SearchItemsSemanticDocument,
} from '#features/catalog/hooks/useItemAutocomplete.generated';
import { SearchStoresDocument } from '#operations/store/store.generated';
import { isRecord } from '#utils/isRecord';
import { useModalPresence } from '#components/providers/OverlayBackdropProvider';
import { startTrip } from '#features/shoppingList/store/tripStore';
import { shoppingListTestIDs } from '#features/shoppingList/testIDs';
import { PIECE_ID } from '#/test-utils/builders/quantity';
import { pullToRefresh } from '#/test-utils/pullToRefresh';

const t = translateIn('shoppingList');
const tCatalog = translateIn('catalog');

const USER_ID = 'user-1';

const FAMILY = { id: 'h1', name: 'Family' };
const GROCERIES: ShoppingListSeed = {
  id: 'list-1',
  name: 'Groceries',
  home: FAMILY,
};
const WEEKEND: ShoppingListSeed = {
  id: 'list-2',
  name: 'Weekend',
  home: FAMILY,
};

/** Where the device lays out each view, so a tip measures its target. */
const LAID_OUT: LaidOut = { x: 16, y: 120, width: 343, height: 44 };

/** The routes the list tab opens. */
const reached = {
  ItemDetail: standIn,
  EditItem: standIn,
  StoreMode: standIn,
  ShareList: standIn,
  ListBudget: standIn,
  ListSettings: standIn,
  Barcode: standIn,
  Receipts: standIn,
};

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
  const pressed = buttons?.find(button => button.text === label);
  if (!pressed) throw new Error(`no ${label} on the last alert`);
  await act(async () => {
    pressed.onPress?.();
  });
}

/** Opens the + menu and presses its entry `label`. */
const addFrom = async (label: string) => {
  await pressAdd();
  await userEvent.setup().press(screen.getByRole('menuitem', { name: label }));
};

/** The + menu's entries for a list someone may add to. */
const ADDS = [
  t('labels.searchToAdd'),
  t('labels.scanBarcode'),
  t('labels.addManually'),
];

const purchasedTab = () =>
  screen.getByTestId(
    kitTestIDs.filterTab(shoppingListTestIDs.tabBarPrefix, 'purchased'),
  );

let server = new EdgeServer();

const closeLabel = translateIn('common')('labels.close');

/** Asks, on the bought tab, for everything bought to go to the pantry. */
function openMoveAll() {
  fireEvent.press(purchasedTab());
  fireEvent.press(
    screen.getByTestId(shoppingListTestIDs.batchMoveToPantryButton),
  );
}

const confirmMoveAll = () =>
  userEvent
    .setup()
    .press(screen.getByTestId(shoppingListTestIDs.moveAllConfirm));

const idsOf = (input: unknown): string[] =>
  isRecord(input) && Array.isArray(input.ids) ? input.ids.map(String) : [];

/** The lines each move of everything bought sent. */
const movedLines = () =>
  server
    .requestsFor(MovePurchasedItemsToPantryDocument)
    .map(({ input }) =>
      isRecord(input) && Array.isArray(input.lines)
        ? input.lines.map((line: unknown) =>
            isRecord(line) ? line.shoppingListItemId : undefined,
          )
        : [],
    );

const correctionsSent = () =>
  server
    .requestsFor(CorrectPurchasedItemsStoreDocument)
    .map(({ input }) => input);

/** The add sheet asks for suggestions, which only an open one reads; the server leaves them unanswered. */
const addSheetOpened = () =>
  server.requested(GetShoppingListSuggestionsDocument);
/** The move sheet's amount, which only an open one shows. */
const moveSheet = () =>
  screen.queryByTestId(shoppingListTestIDs.moveToPantryQuantity);

/** Resolves when a tour shows the step, the signal its spotlight is up. */
const stepViewed = (featureId: string) =>
  withDeadline(
    done => {
      jest
        .spyOn(Telemetry, 'trackEvent')
        .mockImplementation((name: string, props?: Record<string, unknown>) => {
          if (name === 'tour_step_viewed' && props?.feature_id === featureId) {
            done();
          }
        });
      return () => undefined;
    },
    () => `the tour never showed ${featureId}`,
  );

interface Visit {
  /** The list tab's route params, as a link gives them. */
  params?: { listId?: string };
  lists?: readonly ShoppingListSeed[];
  /** The first list's lines. */
  lines?: readonly ShoppingListLineSeed[];
  /**
   * The lists the device has read in full; the feed is reading the rest of
   * `lists`, which are in the person's reach. Every list by default.
   */
  held?: readonly string[];
  /** The feed has read none of the lists yet, nor what the person reaches. */
  holdLists?: boolean;
  /** The list the device last showed. */
  selected?: string | null;
  /** The viewer's role in the lists' home. */
  role?: MembershipRole;
  storeMode?: boolean;
  pricesOn?: boolean;
  /** What the home's pantry holds. */
  stocked?: PantryItemSeed[];
  /** The first-shop steps the account was shown before. */
  shown?: readonly string[];
}

/**
 * The account's tutorial keys: a guide finished before, so the list's tips
 * wait to be asked for, and `shown` behind it.
 */
const seenBefore = (shown: readonly string[] = []) =>
  ['shopping_interactive_tutorial', ...shown].map(hintKey);

/** The list tab in the app's tabs, over the lists the device holds. */
async function openListTab({
  params,
  lists = [GROCERIES, WEEKEND],
  lines = [],
  held = lists.map(({ id }) => id),
  holdLists = false,
  selected = lists[0]?.id ?? null,
  role = MembershipRole.Owner,
  storeMode = false,
  pricesOn = false,
  stocked = [],
  shown,
}: Visit = {}) {
  useStore.setState({ selectedShoppingListId: selected });
  const [first] = lists;
  const coming = lists.filter(({ id }) => !held.includes(id));
  // The server holds the rest, and the feed's reads of them stay in flight.
  for (const list of coming) answerScope(server, aShoppingList(list));
  server.holds(ListFeedSnapshotDocument);
  renderTabOnDevice(
    'ShoppingList',
    { name: 'ShoppingListMain', params },
    {
      screens: reached,
      seed: [
        anAccount({
          id: USER_ID,
          pricesOn,
          settings: {
            isStoreModeEnabled: storeMode,
            tutorialProgressKeys: seenBefore(shown),
          },
        }),
        theReference({
          units: [{ id: PIECE_ID, symbol: 'pc', type: UnitType.Count }],
        }),
        aHome({ ...FAMILY, role, pantries: ['p1'] }),
        ...(stocked.length > 0
          ? [
              aPantry({
                id: 'p1',
                homeId: FAMILY.id,
                isDefault: true,
                selected: true,
                items: stocked,
              }),
            ]
          : []),
        ...(lists.length === 0 && !holdLists ? [noShoppingLists] : []),
        ...lists
          .filter(({ id }) => held.includes(id))
          .map(list =>
            aShoppingList({
              ...list,
              lines: list === first ? lines : [],
              readInFull: !holdLists,
            }),
          ),
      ],
      link: server.link,
      layout: LAID_OUT,
      feed: coming.length > 0,
    },
  );
  // The feed has read the reach once it reads a list it does not hold.
  if (coming.length > 0) await server.receives(ListFeedSnapshotDocument);
  else await act(() => Promise.resolve());
}

const MILK = aListLine({ id: 'line-1', name: 'Milk' });
const EGGS = aListLine({ id: 'line-2', name: 'Eggs' });
const BREAD = aListLine({ id: 'line-3', name: 'Bread' });
const BOUGHT_MILK = aListLine({ id: 'line-1', name: 'Milk', bought: true });
const BOUGHT_OATS = aListLine({ id: 'line-9', name: 'Oats', bought: true });
const BOUGHT_RICE = aListLine({ id: 'line-10', name: 'Rice', bought: true });
const STOCKED_BEANS = aListLine({
  id: 'line-11',
  name: 'Beans',
  bought: true,
  stockedAt: '2026-12-01T10:00:00.000Z',
});

const ALDI = { id: 'store-1', name: 'ALDI' };
const GIANT_EAGLE = { id: 'store-2', name: 'Giant Eagle' };
const ME = { id: USER_ID, name: 'Me' };
const SAM = { id: 'u2', name: 'Sam' };

const bought = (
  id: string,
  name: string,
  at?: typeof ALDI,
  by: typeof ME = SAM,
) => aListLine({ id, name, bought: true, purchase: { by, at } });

/** The server finds Giant Eagle, and corrects every line but `refused`. */
const correcting = (refused: readonly string[] = []) =>
  server
    .holds(MovePurchasedItemsToPantryDocument)
    .answers(SearchStoresDocument, {
      storesConnection: { edges: [{ node: GIANT_EAGLE }], totalCount: 1 },
    })
    .answersFrom(CorrectPurchasedItemsStoreDocument, ({ input }) => ({
      correctPurchasedItemsStore: {
        __typename: 'CorrectPurchasedItemsStorePayload',
        converged: false,
        results: idsOf(input).map(id => ({
          shoppingListItemId: id,
          didSucceed: !refused.includes(id),
          failure: refused.includes(id)
            ? {
                code: ErrorCode.ValidationFailed,
                message: 'A receipt backs this purchase',
              }
            : null,
        })),
        shoppingList: { id: 'list-1' },
      },
    }));

/** Picks Giant Eagle in the field the line `opener` opens. */
async function pickGiantEagle(opener: string, field: string) {
  fireEvent.press(screen.getByTestId(opener));
  fireEvent.changeText(screen.getByTestId(field), 'Gia');
  await server.answered(SearchStoresDocument);
  fireEvent.press(screen.getByText(GIANT_EAGLE.name));
}

beforeEach(() => {
  jest.clearAllMocks();
  resetSessionScopedStores();
  server = new EdgeServer().holds(GetShoppingListSuggestionsDocument);
  useStore.setState({
    selectedShoppingListId: 'list-1',
    isOnline: true,
    apiReachable: true,
    isStoreModeEnabled: false,
    isBudgetAndPricesEnabled: false,
    isTutorialsEnabled: true,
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

  it('is switched from the header, the other opening on what there is to buy', async () => {
    await openListTab();
    const user = userEvent.setup();
    await user.press(purchasedTab());
    expect(purchasedTab()).toBeSelected();

    await user.press(
      screen.getByTestId(shoppingListTestIDs.listSelectorButton),
    );
    await user.press(screen.getByText('Weekend'));

    expect(useStore.getState().selectedShoppingListId).toBe('list-2');
    expect(purchasedTab()).not.toBeSelected();
  });

  // The device remembers which list it showed, so its lines can come first.
  it('keeps its lines on screen while the lists are still coming', async () => {
    await openListTab({ lines: [MILK, EGGS], holdLists: true });

    expect(screen.getByLabelText('Milk')).toBeTruthy();
  });

  it('opens a line while the lists are still coming', async () => {
    await openListTab({ lines: [MILK], holdLists: true });

    fireEvent.press(screen.getByTestId(shoppingListTestIDs.itemRow('line-1')));

    expect(
      screen.getByText(
        standInText('ItemDetail', { listId: 'list-1', itemId: 'line-1' }),
      ),
    ).toBeVisible();
  });

  it('adds while the lists are still coming', async () => {
    await openListTab({ lines: [MILK], holdLists: true });

    await addFrom(t('labels.searchToAdd'));

    await expect(addSheetOpened()).resolves.toBeUndefined();
  });

  it('is opened on the list a link names, each time it is opened', async () => {
    const link = { listId: 'list-2' };
    await openListTab({ params: link, selected: null });
    expect(useStore.getState().selectedShoppingListId).toBe('list-2');

    act(() => {
      useStore.getState().setSelectedShoppingListId('list-1');
    });
    expect(useStore.getState().selectedShoppingListId).toBe('list-1');
    act(() => {
      NavigationService.navigate('Home', {
        screen: 'ShoppingList',
        params: { screen: 'ShoppingListMain', params: link },
      });
    });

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
    server.holds(UpdateShoppingListItemDocument);
    await openListTab({ lines: [MILK] });

    fireEvent.press(
      screen.getByTestId(shoppingListTestIDs.itemCheckbox('line-1')),
    );
    await server.requested(UpdateShoppingListItemDocument);

    const [sent] = server.requestsFor(UpdateShoppingListItemDocument);
    expect(sent).toMatchObject({
      input: { id: 'line-1', purchaseTracking: { isPurchased: true } },
    });
  });

  it('is bought at the store the trip left in store mode is at, not the list’s', async () => {
    server.holds(UpdateShoppingListItemDocument);
    startTrip('list-1', { id: 's-ge', name: 'Giant Eagle' });
    await openListTab({
      lists: [{ ...GROCERIES, store: { id: 's-aldi', name: 'ALDI' } }],
      lines: [MILK],
    });

    fireEvent.press(
      screen.getByTestId(shoppingListTestIDs.itemCheckbox('line-1')),
    );
    await server.requested(UpdateShoppingListItemDocument);

    expect(server.requestsFor(UpdateShoppingListItemDocument)).toMatchObject([
      { input: { purchaseTracking: { isPurchased: true, storeId: 's-ge' } } },
    ]);
  });

  it('records what was bought from a long-press, ticking nothing first', async () => {
    server.holds(UpdateShoppingListItemDocument);
    await openListTab({
      lists: [{ ...GROCERIES, store: { id: 's-aldi', name: 'ALDI' } }],
      lines: [aListLine({ id: 'line-1', name: 'Milk', quantity: 2 })],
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
    expect(
      screen.getByText(tCatalog('storePicker.boughtAt', { store: 'ALDI' })),
    ).toBeTruthy();
    fireEvent.changeText(quantity, '3');
    fireEvent.press(
      controlNear(
        screen.getByText(t('purchaseAmountSheet.title')),
        t('labels.save'),
      ),
    );
    await server.requested(UpdateShoppingListItemDocument);

    const [sent] = server.requestsFor(UpdateShoppingListItemDocument);
    expect(sent).toMatchObject({
      input: {
        id: 'line-1',
        purchaseTracking: {
          isPurchased: true,
          purchasedQuantity: { value: 3, unit: { id: PIECE_ID } },
          storeId: 's-aldi',
        },
      },
    });
  });

  it('opens its detail', async () => {
    await openListTab({ lines: [MILK] });

    fireEvent.press(screen.getByTestId(shoppingListTestIDs.itemRow('line-1')));

    expect(
      screen.getByText(
        standInText('ItemDetail', { listId: 'list-1', itemId: 'line-1' }),
      ),
    ).toBeVisible();
  });

  it('opens its edit from its swipe', async () => {
    await openListTab({ lines: [MILK] });

    rowAction('line-1', 'edit');

    expect(
      screen.getByText(
        standInText('EditItem', { listId: 'list-1', itemId: 'line-1' }),
      ),
    ).toBeVisible();
  });

  it('is removed from its swipe', async () => {
    server.holds(RemoveItemFromShoppingListDocument);
    await openListTab({ lines: [MILK] });

    rowAction('line-1', 'delete');
    await server.requested(RemoveItemFromShoppingListDocument);

    const [sent] = server.requestsFor(RemoveItemFromShoppingListDocument);
    expect(sent).toMatchObject({ input: { id: 'line-1' } });
  });

  it.each<{ who: string; visit: Visit; offered: string[] }>([
    {
      who: 'the owner of its home',
      visit: {},
      offered: [t('labels.edit'), t('labels.delete')],
    },
    {
      who: 'someone who may edit the list’s lines alone',
      visit: {
        lists: [
          {
            id: 'list-2',
            name: 'Weekend',
            collaborators: [{ personId: USER_ID, canEditItems: true }],
          },
        ],
      },
      offered: [t('labels.edit')],
    },
    {
      who: 'a guest',
      visit: { role: MembershipRole.Guest },
      offered: [],
    },
  ])('has under its pull what $who may do', async ({ visit, offered }) => {
    await openListTab({ lines: [MILK], ...visit });

    expect(
      screen.getByTestId(shoppingListTestIDs.itemRow('line-1')),
    ).toHaveProp(
      'accessibilityActions',
      offered.map(label => expect.objectContaining({ label })),
    );
  });
});

describe('the bought lines', () => {
  it('put a line away into a pantry', async () => {
    await openListTab({ lines: [BOUGHT_OATS] });
    fireEvent.press(purchasedTab());

    fireEvent.press(
      screen.getByTestId(shoppingListTestIDs.itemMoveToPantry('line-9')),
    );

    expect(moveSheet()).toBeOnTheScreen();
  });

  it.each([
    ['moves with the store corrected on its form', false],
    ['stays when that store is refused, and moves at its own next', true],
  ])('%s', async (_, refused) => {
    correcting(refused ? ['line-9'] : []).holds(
      MoveShoppingItemToPantryDocument,
    );
    await openListTab({ lines: [bought('line-9', 'Oats', ALDI)] });
    fireEvent.press(purchasedTab());
    fireEvent.press(
      screen.getByTestId(shoppingListTestIDs.itemMoveToPantry('line-9')),
    );

    await pickGiantEagle(
      shoppingListTestIDs.moveToPantryStore,
      shoppingListTestIDs.moveToPantryStoreField,
    );
    expect(correctionsSent()).toEqual([]);
    const confirm = () =>
      userEvent.setup().press(
        within(screen.getByTestId(kitTestIDs.sheetBar)).getByRole('button', {
          name: t('moveToPantry.title'),
        }),
      );
    await confirm();
    await server.answered(CorrectPurchasedItemsStoreDocument);

    expect(correctionsSent()).toEqual([
      { shoppingListId: 'list-1', ids: ['line-9'], storeId: GIANT_EAGLE.id },
    ]);
    expect(server.requestsFor(MoveShoppingItemToPantryDocument)).toHaveLength(
      refused ? 0 : 1,
    );

    if (refused) await confirm();
    await server.requested(MoveShoppingItemToPantryDocument);
    expect(correctionsSent()).toHaveLength(1);
  });

  // Only a list in a home has a pantry to move to.
  it.each([
    ['in a home', GROCERIES, true],
    ['of the person’s own', { id: 'list-1', name: 'Groceries' }, false],
  ])('are moved all at once from a list %s', async (_, list, offered) => {
    await openListTab({ lists: [list], lines: [BOUGHT_OATS] });

    fireEvent.press(purchasedTab());

    expect(
      screen.queryByText(t('shoppingListTabs.moveAllTitle')) !== null,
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

  it('count each tab’s lines', async () => {
    await openListTab({
      lines: [MILK, EGGS, BREAD, BOUGHT_OATS, BOUGHT_RICE],
    });

    expect(within(tab('shopping')).getByText('3')).toBeTruthy();
    expect(within(tab('purchased')).getByText('2')).toBeTruthy();
  });

  it('count nothing while the lines are still coming, not 0', async () => {
    await openListTab({ lines: [MILK], held: ['list-2'] });

    expect(within(tab('shopping')).queryByText('0')).not.toBeOnTheScreen();
    expect(within(tab('purchased')).queryByText('0')).not.toBeOnTheScreen();
  });

  it.each([
    [
      'shopping',
      [MILK, EGGS, BOUGHT_OATS],
      'clearShoppingTitle',
      'clearShoppingBody',
      ['line-1', 'line-2'],
    ],
    [
      'bought',
      [BREAD, BOUGHT_MILK, BOUGHT_OATS],
      'clearPurchasedTitle',
      'clearPurchasedBody',
      ['line-1', 'line-9'],
    ],
  ] as const)(
    'clear every %s line, and no other, once asked and with no search on',
    async (shown, lines, title, body, ids) => {
      server.holds(BulkRemoveItemsFromShoppingListDocument);
      await openListTab({ lines });
      const user = userEvent.setup();
      if (shown === 'bought') fireEvent.press(purchasedTab());
      const search = screen.getByTestId(shoppingListTestIDs.searchInput);

      // A finger already down on Clear when the search starts, lifted after.
      const touch = {
        persist: () => {},
        currentTarget: 1,
        nativeEvent: { timestamp: 0, pageX: 0, pageY: 0 },
      };
      act(() => {
        clearButton()!.props.onResponderGrant(touch);
      });
      fireEvent.changeText(search, 'Milk');
      act(() => {
        clearButton()!.props.onResponderRelease(touch);
      });
      expect(alertService.alert).not.toHaveBeenCalled();

      for (const query of ['Milk', 'Zucchini']) {
        await user.clear(search);
        await user.type(search, query);
        expect(clearButton()).toBeDisabled();
        expect(clearButton()).toHaveAccessibleName(
          `${t('labels.clear')}, ${t('shoppingListTabs.clearWhileSearching')}`,
        );
        await user.press(
          screen.getByTestId(shoppingListTestIDs.clearAllButton),
        );
        expect(toastService.info).toHaveBeenLastCalledWith(
          t('shoppingListTabs.clearWhileSearching'),
        );
      }
      expect(alertService.alert).not.toHaveBeenCalled();
      await user.clear(search);

      fireEvent.press(screen.getByTestId(shoppingListTestIDs.clearAllButton));
      expect(alertService.alert).toHaveBeenLastCalledWith(
        t(`shoppingListTabs.${title}`),
        t(`shoppingListTabs.${body}`, { count: ids.length }),
        expect.any(Array),
      );
      await answerAlert(t('labels.cancel'));
      expect(
        server.requestsFor(BulkRemoveItemsFromShoppingListDocument),
      ).toEqual([]);

      fireEvent.press(screen.getByTestId(shoppingListTestIDs.clearAllButton));
      // Another member's line, landing while the question is open.
      const late = aListLine({
        id: 'line-20',
        name: 'Jam',
        bought: shown === 'bought',
      });
      act(() =>
        seedDevice(aShoppingList({ ...GROCERIES, lines: [...lines, late] })),
      );
      await answerAlert(t('shoppingListTabs.clearAll'));
      await server.requested(BulkRemoveItemsFromShoppingListDocument);

      expect(
        server.requestsFor(BulkRemoveItemsFromShoppingListDocument),
      ).toMatchObject([{ input: { ids } }]);
      expect(await screen.findByText('Jam')).toBeTruthy();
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
      lists: [GROCERIES],
      lines: [MILK],
      role: MembershipRole.Guest,
    });

    expect(screen.getByLabelText('Milk')).toBeTruthy();
    expect(clearButton()).not.toBeOnTheScreen();
  });

  it('offer no move once every bought line is in the pantry, and say why', async () => {
    await openListTab({ lines: [MILK, STOCKED_BEANS] });

    fireEvent.press(purchasedTab());

    expect(moveAllButton()).toBeDisabled();
    expect(
      screen.getByText(t('moveToPantry.nothingLeftToMove')),
    ).toBeOnTheScreen();
  });

  it('move every bought line not yet in the pantry once asked, from the bought tab alone', async () => {
    server.holds(MovePurchasedItemsToPantryDocument);
    await openListTab({ lines: [MILK, BOUGHT_OATS, STOCKED_BEANS] });
    expect(moveAllButton()).not.toBeOnTheScreen();

    openMoveAll();
    expect(
      screen.getByText(t('shoppingListTabs.moveAllBody', { count: 1 })),
    ).toBeTruthy();
    fireEvent.press(screen.getByRole('button', { name: closeLabel }));
    expect(server.requestsFor(MovePurchasedItemsToPantryDocument)).toEqual([]);
    expect(moveAllButton()).toBeEnabled();

    openMoveAll();
    await confirmMoveAll();
    await server.requested(MovePurchasedItemsToPantryDocument);

    expect(movedLines()).toEqual([['line-9']]);
    expect(
      screen.getByTestId(shoppingListTestIDs.batchMoveToPantryButton),
    ).toBeDisabled();
  });
});

describe('the move of everything bought', () => {
  const EGGS_AT_ALDI = bought('line-1', 'Eggs', ALDI);
  const MILK_AT_ALDI = bought('line-2', 'Milk', ALDI, ME);

  const from = (items: number, store: string) =>
    screen.queryByText(t('moveToPantry.fromStore', { items, store }));
  const fromNone = (items: number) =>
    screen.queryByText(t('moveToPantry.fromNoStore', { items }));
  /** The line in the sheet that opens the store of `lineId`, once its store's lines show. */
  const storeOf = (lineId: string) =>
    screen.queryByTestId(shoppingListTestIDs.moveAllLineStore(lineId));

  it.each([
    {
      what: 'each store with its count, whoever bought there',
      lines: [
        EGGS_AT_ALDI,
        MILK_AT_ALDI,
        bought('line-3', 'Oats', GIANT_EAGLE),
      ],
      shows: () => [from(2, 'ALDI'), from(1, 'Giant Eagle')],
    },
    {
      what: 'the lines with no store',
      lines: [EGGS_AT_ALDI, bought('line-3', 'Oats')],
      shows: () => [from(1, 'ALDI'), fromNone(1)],
    },
    {
      what: 'none already in the pantry',
      lines: [
        EGGS_AT_ALDI,
        aListLine({
          id: 'line-3',
          name: 'Beans',
          bought: true,
          purchase: { by: SAM, at: ALDI },
          stockedAt: '2026-12-01T10:00:00.000Z',
        }),
      ],
      shows: () => [from(1, 'ALDI')],
    },
  ])('names $what', async ({ lines, shows }) => {
    await openListTab({ lines });

    openMoveAll();

    expect(shows()).not.toContain(null);
  });

  it.each([
    ['nothing of stores with prices off', false],
    ['the offer to say where with prices on', true],
  ])('shows, when no line names a store, %s', async (_, pricesOn) => {
    await openListTab({
      lines: [bought('line-1', 'Eggs'), bought('line-2', 'Milk')],
      pricesOn,
    });

    openMoveAll();

    expect(
      screen.getByText(t('shoppingListTabs.moveAllBody', { count: 2 })),
    ).toBeTruthy();
    expect(fromNone(2) !== null).toBe(pricesOn);
  });

  it('corrects the store of one line, then moves them all', async () => {
    correcting();
    await openListTab({ lines: [EGGS_AT_ALDI, MILK_AT_ALDI] });
    openMoveAll();
    fireEvent.press(screen.getByText('2 from ALDI'));

    await pickGiantEagle(
      shoppingListTestIDs.moveAllLineStore('line-1'),
      shoppingListTestIDs.moveAllLineStoreField('line-1'),
    );
    expect([from(1, 'ALDI'), from(1, 'Giant Eagle')]).not.toContain(null);
    expect(server.requestsFor(CorrectPurchasedItemsStoreDocument)).toEqual([]);

    await confirmMoveAll();
    await server.requested(MovePurchasedItemsToPantryDocument);

    expect(correctionsSent()).toEqual([
      { shoppingListId: 'list-1', ids: ['line-1'], storeId: GIANT_EAGLE.id },
    ]);
    expect(movedLines()).toEqual([['line-1', 'line-2']]);
  });

  it('corrects every line of a store at once', async () => {
    correcting();
    await openListTab({ lines: [EGGS_AT_ALDI, MILK_AT_ALDI] });
    openMoveAll();
    fireEvent.press(screen.getByText('2 from ALDI'));

    await pickGiantEagle(
      shoppingListTestIDs.moveAllStore(ALDI.id),
      shoppingListTestIDs.moveAllStoreField(ALDI.id),
    );
    expect(from(2, 'Giant Eagle')).toBeTruthy();
    await confirmMoveAll();
    await server.requested(MovePurchasedItemsToPantryDocument);

    expect(correctionsSent()).toEqual([
      {
        shoppingListId: 'list-1',
        ids: ['line-1', 'line-2'],
        storeId: GIANT_EAGLE.id,
      },
    ]);
  });

  it('names the line refused of several corrected at once', async () => {
    correcting(['line-1']);
    await openListTab({ lines: [EGGS_AT_ALDI, MILK_AT_ALDI] });
    openMoveAll();
    fireEvent.press(screen.getByText('2 from ALDI'));
    await pickGiantEagle(
      shoppingListTestIDs.moveAllStore(ALDI.id),
      shoppingListTestIDs.moveAllStoreField(ALDI.id),
    );

    await confirmMoveAll();
    await server.answered(CorrectPurchasedItemsStoreDocument);

    expect(alertService.alert).toHaveBeenCalledWith(
      expect.any(String),
      t('errors.refusedNamed', {
        names: 'Eggs',
        why: t('shoppingListScreens.storeNotCorrected'),
      }),
    );
    expect(server.requestsFor(MovePurchasedItemsToPantryDocument)).toEqual([]);
  });

  it('moves nothing and stays open when a store is refused, saying so', async () => {
    correcting(['line-1']);
    await openListTab({ lines: [EGGS_AT_ALDI, MILK_AT_ALDI] });
    openMoveAll();
    fireEvent.press(screen.getByText('2 from ALDI'));
    await pickGiantEagle(
      shoppingListTestIDs.moveAllLineStore('line-1'),
      shoppingListTestIDs.moveAllLineStoreField('line-1'),
    );

    await confirmMoveAll();
    await server.answered(CorrectPurchasedItemsStoreDocument);

    expect(alertService.alert).toHaveBeenCalledWith(
      expect.any(String),
      t('shoppingListScreens.storeNotCorrected'),
    );
    expect(server.requestsFor(MovePurchasedItemsToPantryDocument)).toEqual([]);

    // Its store is as it was, so the next confirm moves everything.
    expect(from(2, 'ALDI')).toBeTruthy();
    await confirmMoveAll();
    await server.requested(MovePurchasedItemsToPantryDocument);
    expect(correctionsSent()).toHaveLength(1);
    expect(movedLines()).toEqual([['line-1', 'line-2']]);
  });

  it('lets a guest change the store of what they ticked alone', async () => {
    await openListTab({
      lines: [EGGS_AT_ALDI, MILK_AT_ALDI],
      role: MembershipRole.Guest,
    });
    openMoveAll();

    fireEvent.press(screen.getByText('2 from ALDI'));

    expect(storeOf('line-2')).toBeTruthy();
    expect(storeOf('line-1')).toBeNull();
    expect(
      screen.queryByTestId(shoppingListTestIDs.moveAllStore(ALDI.id)),
    ).toBeNull();
  });
});

describe('an empty list', () => {
  const listCalledEmpty = () =>
    screen.queryByText(t('shoppingListScreen.emptyTitle'));

  it('says so, and asks the feed again on a pull', async () => {
    renderTabOnDevice(
      'ShoppingList',
      { name: 'ShoppingListMain' },
      {
        screens: reached,
        seed: [
          anAccount({
            id: USER_ID,
            settings: { tutorialProgressKeys: seenBefore() },
          }),
          aShoppingList({ id: 'list-1', name: 'Groceries' }),
        ],
        link: server.link,
        feed: true,
      },
    );
    await reachRead(server);
    expect(listCalledEmpty()).toBeTruthy();

    await pullToRefresh(
      screen.getByTestId(shoppingListTestIDs.emptyListScroll),
    );

    await reachRead(server, 2);
    expect(reachReads(server)).toHaveLength(2);
  });

  it('is not one holding only bought lines', async () => {
    await openListTab({ lines: [BOUGHT_OATS] });

    expect(listCalledEmpty()).not.toBeOnTheScreen();
    fireEvent.press(purchasedTab());
    expect(screen.getByText('Oats')).toBeTruthy();
  });

  it('is finished, not empty, once its last line is bought, said once, and leads to it', async () => {
    const announce = jest.spyOn(requirePlatform('screenReader'), 'announce');
    const finished = t('shoppingListScreens.finishedTitle');
    await openListTab({ lines: [MILK] });
    const user = userEvent.setup();
    expect(screen.queryByText(finished)).not.toBeOnTheScreen();

    await user.press(
      screen.getByTestId(shoppingListTestIDs.itemCheckbox('line-1')),
    );

    expect(await screen.findByText(finished)).toBeTruthy();
    expect(listCalledEmpty()).not.toBeOnTheScreen();
    expect(announce.mock.calls).toEqual([[finished]]);
    await user.press(
      screen.getByTestId(shoppingListTestIDs.viewPurchasedButton),
    );
    expect(purchasedTab()).toBeSelected();
    expect(screen.getByLabelText('Milk')).toBeTruthy();
  });

  it('says nothing aloud when finished behind another screen', async () => {
    const announce = jest.spyOn(requirePlatform('screenReader'), 'announce');
    await openListTab({ lines: [MILK], storeMode: true });
    fireEvent.press(screen.getByTestId(shoppingListTestIDs.storeModeButton));
    expect(
      screen.getByText(standInText('StoreMode', { listId: 'list-1' })),
    ).toBeVisible();

    act(() =>
      seedDevice(aShoppingList({ ...GROCERIES, lines: [BOUGHT_MILK] })),
    );

    expect(
      await screen.findByText(t('shoppingListScreens.finishedTitle'), {
        includeHiddenElements: true,
      }),
    ).toBeTruthy();
    expect(announce).not.toHaveBeenCalled();
  });

  it('is finished when opened with every line bought, and says nothing aloud', async () => {
    const announce = jest.spyOn(requirePlatform('screenReader'), 'announce');

    await openListTab({ lines: [BOUGHT_OATS] });

    expect(
      screen.getByText(t('shoppingListScreens.finishedTitle')),
    ).toBeTruthy();
    expect(announce).not.toHaveBeenCalled();
  });

  it.each([
    ['only bought lines', [BOUGHT_OATS]],
    ['nothing', []],
  ])(
    'is not one holding %s that a search matched nothing on, which keeps the typing, says so and adds what was searched for',
    async (_holding, lines) => {
      await openListTab({ lines });
      const user = userEvent.setup();
      const closeKeyboard = jest.spyOn(Keyboard, 'dismiss');

      await user.type(
        screen.getByTestId(shoppingListTestIDs.searchInput),
        'Zuc',
      );

      expect(closeKeyboard).not.toHaveBeenCalled();
      expect(listCalledEmpty()).not.toBeOnTheScreen();
      expect(
        screen.getByText(t('empty.noResultsFor', { query: 'Zuc' })),
      ).toBeTruthy();
      expect(
        screen.queryByText(t('shoppingListScreens.finishedTitle')),
      ).not.toBeOnTheScreen();
      await user.press(screen.getByText(t('labels.addItem')));
      await addSheetOpened();
      expect(screen.queryAllByRole('menuitem')).toEqual([]);
    },
  );

  it('is not one whose lines are still coming', async () => {
    await openListTab({ lines: [MILK], held: ['list-2'] });

    expect(listCalledEmpty()).not.toBeOnTheScreen();
    expect(
      screen.queryByText(t('shoppingListScreens.emptyTitle')),
    ).not.toBeOnTheScreen();
    expect(
      screen.queryByText(t('shoppingListScreens.finishedTitle')),
    ).not.toBeOnTheScreen();
  });

  // A home joined by its code lands on its list, which the feed reads next.
  it('is not one switched to after another showed, before its lines came', async () => {
    await openListTab({ lines: [MILK], held: ['list-1'] });
    expect(screen.getByLabelText('Milk')).toBeTruthy();

    act(() => {
      useStore.setState({ selectedShoppingListId: 'list-2' });
    });

    expect(screen.queryByLabelText('Milk')).not.toBeOnTheScreen();
    expect(listCalledEmpty()).not.toBeOnTheScreen();
    expect(
      screen.queryByText(t('shoppingListScreens.emptyTitle')),
    ).not.toBeOnTheScreen();
    expect(
      screen.queryByText(t('shoppingListScreens.finishedTitle')),
    ).not.toBeOnTheScreen();
  });
});

describe('the offer to share a list nobody else sees', () => {
  const MINE: ShoppingListSeed = {
    id: 'list-1',
    name: 'Groceries',
    owner: { id: USER_ID, name: 'Me' },
  };
  const FIVE = ['Milk', 'Eggs', 'Bread', 'Rice', 'Oats'].map((name, index) =>
    aListLine({ id: `line-${index}`, name }),
  );
  const offer = () => screen.queryByTestId(shoppingListTestIDs.shareOffer);

  it('opens the list’s sharing, and is gone from the list then', async () => {
    await openListTab({ lists: [MINE], lines: FIVE });

    fireEvent.press(
      screen.getByRole('button', {
        name: new RegExp(t('shoppingListScreen.shareOfferTitle').slice(0, -1)),
      }),
    );

    expect(
      screen.getByText(standInText('ShareList', { listId: 'list-1' })),
    ).toBeVisible();
    await waitFor(() => expect(offer()).toBeNull());
  });

  it('is closed for good, the lines staying where they are', async () => {
    await openListTab({ lists: [MINE], lines: FIVE });
    const banner = screen.getByTestId(shoppingListTestIDs.shareOffer);

    fireEvent.press(
      within(banner).getByRole('button', { name: t('labels.close') }),
    );

    await waitFor(() => expect(offer()).toBeNull());
    expect(screen.getByLabelText('Milk')).toBeTruthy();
  });

  it('is not made offline', async () => {
    useStore.setState({ apiReachable: false });
    await openListTab({ lists: [MINE], lines: FIVE });

    expect(screen.getByLabelText('Milk')).toBeTruthy();
    expect(offer()).toBeNull();
  });

  it('waits for what covers the list to close, then is made', async () => {
    const cover = renderHook(() => useModalPresence(true));
    await openListTab({ lists: [MINE], lines: FIVE });
    expect(offer()).toBeNull();
    expect(Telemetry.trackEvent).not.toHaveBeenCalledWith(
      'list_share_offer_shown',
    );

    cover.unmount();

    expect(offer()).toBeOnTheScreen();
  });

  it('waits behind store mode for the list to be back', async () => {
    await openListTab({
      lists: [MINE],
      lines: FIVE.slice(0, 4),
      storeMode: true,
    });
    fireEvent.press(screen.getByTestId(shoppingListTestIDs.storeModeButton));
    const storeMode = standInText('StoreMode', { listId: 'list-1' });
    expect(screen.getByText(storeMode)).toBeVisible();

    act(() => seedDevice(aShoppingList({ ...MINE, lines: FIVE })));

    expect(offer()).toBeNull();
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

  it.each([
    [
      'store mode',
      shoppingListTestIDs.storeModeButton,
      standInText('StoreMode', { listId: 'list-1' }),
    ],
    [
      'budget & prices',
      shoppingListTestIDs.budgetAndPricesButton,
      standInText('ListBudget', { listId: 'list-1' }),
    ],
  ])('opens %s on the list on screen', async (_what, testID, opened) => {
    await openListTab({ storeMode: true, pricesOn: true });

    fireEvent.press(screen.getByTestId(testID));

    expect(screen.getByText(opened)).toBeVisible();
  });
});

describe('the + menu', () => {
  it('offers search, barcode and manual adds for the list on screen', async () => {
    await openListTab();

    await pressAdd();
    expect(addMenuEntries()).toEqual(ADDS);
    await userEvent
      .setup()
      .press(screen.getByRole('menuitem', { name: t('labels.scanBarcode') }));

    expect(
      screen.getByText(
        standInText('Barcode', {
          screen: 'BarcodeScanner',
          params: { source: 'shoppingList', shoppingListId: 'list-1' },
        }),
      ),
    ).toBeVisible();
  });

  it('opens the search add', async () => {
    await openListTab();

    await addFrom(t('labels.searchToAdd'));

    await expect(addSheetOpened()).resolves.toBeUndefined();
  });

  it('opens the manual add on its form', async () => {
    await openListTab();

    await addFrom(t('labels.addManually'));
    await addSheetOpened();

    expect(
      screen.getByTestId(shoppingListTestIDs.addSheetNameInput),
    ).toBeTruthy();
  });

  it('searches the catalog for the list’s search, and clears it on an add, offering that a food the pantry still lists is gone', async () => {
    server
      .answers(ItemSuggestionsDocument, {
        itemSuggestions: [
          { __typename: 'ItemSuggestion', id: 'item-milk', name: 'Milk' },
        ],
      })
      .answers(AddItemToShoppingListDocument, {
        addItemsToShoppingList: {
          results: [{ didSucceed: true, item: { id: 'line-milk' } }],
        },
      })
      // The search the typing pauses for, left unanswered.
      .holds(SearchItemsSemanticDocument);
    await openListTab({
      lines: [EGGS],
      stocked: [aPantryItem({ id: 'stack-1', item: { id: 'item-milk' } })],
    });
    const search = screen.getByTestId(shoppingListTestIDs.searchInput);
    await userEvent.setup().type(search, 'Mil');

    await addFrom(t('labels.searchToAdd'));
    await addSheetOpened();
    await server.answered(ItemSuggestionsDocument);
    fireEvent.press(screen.getByText('Milk'));
    await server.answered(AddItemToShoppingListDocument);

    expect(server.requestsFor(ItemSuggestionsDocument)).toContainEqual({
      input: expect.objectContaining({ query: 'Mil' }),
    });
    expect(search.props.value).toBe('');
    expect(toastService.success).toHaveBeenCalledWith(
      t('addItemSheet.added', { name: 'Milk' }),
      expect.objectContaining({
        detail: translateIn('pantry')('goneOffer.stillHeld'),
      }),
    );
  });

  it('makes a new list with no list to add to', async () => {
    await openListTab({ lists: [] });

    await pressAdd();

    expect(screen.getByText(standInText('ListSettings'))).toBeVisible();
  });

  it('opens from an empty list’s Add item', async () => {
    await openListTab();

    fireEvent.press(screen.getByText(t('labels.addItem')));

    expect(addMenuEntries()).toEqual(ADDS);
  });

  it('opens from the Add item of a Shopping tab whose every line is bought', async () => {
    await openListTab({ lines: [BOUGHT_OATS] });

    fireEvent.press(screen.getByText(t('labels.addItem')));

    expect(addMenuEntries()).toEqual(ADDS);
  });

  it('says why a guest may not add, from the + and from Add item, with no menu over the list', async () => {
    const reason = t('shoppingListScreen.noAddPermission');
    const becomes = (role: MembershipRole) =>
      act(() => seedDevice(aHome({ ...FAMILY, role, pantries: ['p1'] })));
    const listRead = () => screen.queryByText(t('labels.addItem'));
    await openListTab();
    await pressAdd();
    expect(listRead()).toBeNull();

    // The menu open as they became one is gone, and stays so if they are not.
    becomes(MembershipRole.Guest);
    expect(listRead()).toBeVisible();
    becomes(MembershipRole.Owner);
    expect(listRead()).toBeVisible();
    becomes(MembershipRole.Guest);

    await pressAdd();
    expect(toastService.info).toHaveBeenLastCalledWith(reason);

    jest.mocked(toastService.info).mockClear();
    fireEvent.press(screen.getByText(t('labels.addItem')));
    expect(toastService.info).toHaveBeenLastCalledWith(reason);
    expect(screen.queryByRole('menuitem')).not.toBeOnTheScreen();
  });
});

describe('a completed or archived list', () => {
  const COMPLETED = { ...GROCERIES, status: ListStatus.Completed };
  const notice = () => screen.queryByTestId(shoppingListTestIDs.archivedNotice);

  it('says what it is, takes nothing new, and is restored from there', async () => {
    server.answers(MarkShoppingListAsActiveDocument, {
      markShoppingListAsActive: null,
    });
    await openListTab({ lists: [COMPLETED, WEEKEND], lines: [MILK] });

    expect(screen.getByText('Milk')).toBeVisible();
    expect(
      screen.getByText(t('shoppingListScreen.completedNoticeTitle')),
    ).toBeVisible();
    await pressAdd();
    expect(toastService.info).toHaveBeenLastCalledWith(
      t('shoppingListScreen.restoreToAdd'),
    );
    expect(screen.queryByRole('menuitem')).not.toBeOnTheScreen();

    fireEvent.press(screen.getByTestId(shoppingListTestIDs.restoreList));
    await server.answered(MarkShoppingListAsActiveDocument);

    await waitFor(() => expect(notice()).toBeNull());
    await pressAdd();
    expect(addMenuEntries()).toEqual(ADDS);
  });

  it('keeps its lines as they were until it is restored, saying so', async () => {
    server
      .answers(MarkShoppingListAsActiveDocument, {
        markShoppingListAsActive: null,
      })
      .holds(UpdateShoppingListItemDocument);
    await openListTab({
      lists: [COMPLETED, WEEKEND],
      lines: [MILK, BOUGHT_OATS],
      storeMode: true,
    });
    const reason = t('shoppingListScreen.restoreToChange');
    const controls = [
      shoppingListTestIDs.itemCheckbox('line-1'),
      shoppingListTestIDs.itemQuantity('line-1'),
      shoppingListTestIDs.clearAllButton,
      shoppingListTestIDs.storeModeButton,
    ];

    for (const testID of controls) {
      const control = screen.getByTestId(testID);
      expect(control).toBeDisabled();
      expect(control).toHaveAccessibleName(new RegExp(`${reason}$`));
      jest.mocked(toastService.info).mockClear();
      fireEvent.press(control);
      expect(toastService.info).toHaveBeenLastCalledWith(reason);
    }
    expect(
      screen.getByTestId(shoppingListTestIDs.itemRow('line-1')),
    ).toHaveProp('accessibilityActions', []);
    expect(alertService.alert).not.toHaveBeenCalled();
    expect(screen.getByTestId(shoppingListTestIDs.screen)).toBeVisible();
    expect(server.requestsFor(UpdateShoppingListItemDocument)).toEqual([]);

    fireEvent.press(screen.getByTestId(shoppingListTestIDs.restoreList));
    await server.answered(MarkShoppingListAsActiveDocument);
    for (const testID of controls) {
      expect(screen.getByTestId(testID)).toBeEnabled();
    }
    fireEvent.press(
      screen.getByTestId(shoppingListTestIDs.itemCheckbox('line-1')),
    );
    await server.requested(UpdateShoppingListItemDocument);
  });

  it('still has its bought food put away, and keeps those lines', async () => {
    server
      .holds(MovePurchasedItemsToPantryDocument)
      .holds(MoveShoppingItemToPantryDocument);
    await openListTab({
      lists: [COMPLETED, WEEKEND],
      lines: [BOUGHT_OATS, BOUGHT_RICE],
      stocked: [aPantryItem({ id: 'pi-1', name: 'Salt' })],
    });
    fireEvent.press(purchasedTab());

    fireEvent.press(
      screen.getByTestId(shoppingListTestIDs.itemMoveToPantry('line-9')),
    );
    expect(
      screen.getByRole('switch', {
        name: new RegExp(`^${t('moveToPantry.removeFromShopping')}`),
      }),
    ).toBeDisabled();
    expect(
      screen.getByText(t('shoppingListScreen.restoreToChange')),
    ).toBeOnTheScreen();
    await userEvent
      .setup()
      .press(screen.getByTestId(shoppingListTestIDs.moveToPantryConfirm));
    await server.requested(MoveShoppingItemToPantryDocument);
    expect(server.requestsFor(MoveShoppingItemToPantryDocument)).toMatchObject([
      { input: { id: 'line-9', shouldRemoveFromList: false } },
    ]);

    openMoveAll();
    await confirmMoveAll();
    await server.requested(MovePurchasedItemsToPantryDocument);
    expect(
      server.requestsFor(MovePurchasedItemsToPantryDocument),
    ).toMatchObject([
      {
        input: {
          lines: [{ shoppingListItemId: 'line-10' }],
          shouldRemoveFromList: false,
        },
      },
    ]);
    for (const id of ['line-9', 'line-10']) {
      expect(
        screen.getByTestId(shoppingListTestIDs.itemStocked(id)),
      ).toBeOnTheScreen();
    }
  });

  it('sends a guest to those who may restore it', async () => {
    await openListTab({
      lists: [{ ...GROCERIES, status: ListStatus.Archived }],
      lines: [MILK],
      role: MembershipRole.Guest,
    });
    fireEvent.press(
      screen.getByTestId(shoppingListTestIDs.itemCheckbox('line-1')),
    );
    expect(toastService.info).toHaveBeenLastCalledWith(
      t('shoppingListScreen.restoreByEditor'),
    );

    expect(
      screen.getByText(t('shoppingListScreen.archivedNoticeTitle')),
    ).toBeVisible();
    expect(
      screen.getByText(t('shoppingListScreen.archivedNoticeReadOnly')),
    ).toBeVisible();
    expect(screen.queryByTestId(shoppingListTestIDs.restoreList)).toBeNull();
  });
});

describe('with no lists', () => {
  it('offers to create one', async () => {
    await openListTab({ lists: [] });

    fireEvent.press(screen.getByText(t('shoppingListScreen.noListsAction')));

    expect(screen.getByText(standInText('ListSettings'))).toBeVisible();
  });

  it('offers the archived ones too, where there are some', async () => {
    await openListTab({
      lists: [{ ...GROCERIES, status: ListStatus.Archived }],
      selected: null,
    });

    fireEvent.press(screen.getByText(t('shoppingListScreen.viewArchived')));
    fireEvent.press(screen.getByText(GROCERIES.name ?? ''));

    expect(useStore.getState().selectedShoppingListId).toBe(GROCERIES.id);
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
    await openListTab({ lines: [MILK], held: ['list-2'] });

    act(() => {
      useStore.setState({ apiReachable: false });
    });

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

  it('checks off the first line from its check step', async () => {
    tutorialSession.startGuide(GUIDE_TOURS.shop);
    server.holds(UpdateShoppingListItemDocument);
    const viewed = stepViewed(FIRST_SHOP_STEP.check);
    await openListTab({
      lines: [MILK],
      shown: [FIRST_SHOP_STEP.add, FIRST_SHOP_STEP.pick],
    });
    await viewed;

    fireEvent.press(screen.getByTestId(kitTestIDs.spotlightTarget));
    await server.requested(UpdateShoppingListItemDocument);

    const [sent] = server.requestsFor(UpdateShoppingListItemDocument);
    expect(sent).toMatchObject({
      input: { id: 'line-1', purchaseTracking: { isPurchased: true } },
    });
  });

  it('steps aside while a sheet is open', async () => {
    tutorialSession.startGuide(GUIDE_TOURS.shop);
    const viewed = stepViewed(FIRST_SHOP_STEP.check);
    await openListTab({
      lines: [MILK],
      shown: [FIRST_SHOP_STEP.add, FIRST_SHOP_STEP.pick],
    });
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
    tutorialSession.startGuide(GUIDE_TOURS.shop);
    const viewed = stepViewed(FIRST_SHOP_STEP.putAway);
    await openListTab({
      lines: [BOUGHT_OATS],
      shown: [FIRST_SHOP_STEP.add, FIRST_SHOP_STEP.pick, FIRST_SHOP_STEP.check],
    });
    await viewed;

    fireEvent.press(screen.getByTestId(kitTestIDs.spotlightTarget));

    expect(moveSheet()).toBeOnTheScreen();
  });

  // Each tip is asked for, so the session's rationing of unasked ones, which
  // the sequence's own test holds, stays out of what this screen decides.
  // The tip's overlay lets gestures through, so it draws only once its target
  // is measured: the step coming up is what is held here.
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

    expect(
      screen.getByText(standInText('Receipts', { screen: 'ReceiptScan' })),
    ).toBeVisible();
  });
});
