import React from 'react';
import { act, fireEvent, screen } from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import {
  EdgeServer,
  renderOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import type { LaidOut } from '#/test-utils/builders/layout';
import {
  beforeTheReference,
  theReference,
  unitIdOf,
} from '#/test-utils/builders/reference';
import { seedDevice } from '#/test-utils/builders/seed';
import {
  aListLine,
  aShoppingList,
  type ShoppingListLineSeed,
} from '#/test-utils/builders/shoppingList';
import { withDeadline } from '#/test-utils/cacheWaits';
import { useStore } from '#store';
import { translateIn } from '#i18n';
import { alertService } from '#services/alertService';
import { Telemetry } from '#services/telemetry';
import { NetworkRequestError } from '#utils/errors/networkRequestError';
import { Text } from '#components/atoms/Text';
import { Pressable } from '#components/atoms/themedComponents';
import { hintKey } from '#entities/account/domain/tutorialProgress';
import type { Seed } from '#/test-utils/builders/seed';

const { withTiming } = jest.requireMock<{
  withTiming: jest.Mock<unknown, [unknown, unknown, unknown]>;
}>('react-native-reanimated');
import {
  startTutorialSession,
  tutorialSession,
} from '#hooks/app/tutorialSession';
import { GUIDE_TOURS } from '#domain/guides';
import { onTutorialEvent } from '#domain/tutorialEvents';
import { StoreDepartment, UnitSystem } from '#graphql/generated/schemaTypes';
import {
  deleteAction,
  editAction,
} from '#components/organisms/SwipeableItem/commonActions';
import { ItemSwipeActionsProvider } from '#components/organisms/itemSwipeActionsContext';
import { UpdateShoppingListItemDocument } from '#features/shoppingList/graphql/shoppingList.generated';
import { shoppingListTestIDs } from '#features/shoppingList/testIDs';
import { FIRST_SHOP_STEP } from '#features/shoppingList/context/useFirstShopTour';
import { useQuantityEditModal } from '#features/shoppingList/hooks/useQuantityEditModal';
import {
  FirstShopTourProvider,
  useFirstShopTourContext,
} from '#features/shoppingList/context/FirstShopTourContext';
import { useRemoveListLines } from '#features/shoppingList/offline/listWrites';
import { SwipeableListItem } from '../SortableItem';
import {
  SortableListActionsProvider,
  type SortableListActions,
  type SortableListPermissions,
} from '../SortableListActionsContext';
import { ShoppingListRowOptionsContext } from '../SortableListThemeContext';

const t = translateIn('shoppingList');

const USER_ID = 'user-1';
const ID = 'item-1';

/** One milk, a dairy line to buy. */
const milk = (
  line: Omit<ShoppingListLineSeed, 'id'> = {},
): ShoppingListLineSeed =>
  aListLine({ id: ID, name: 'Milk', quantity: 1, category: 'Dairy', ...line });

const usd = (amount: number) => ({ amount, currencyCode: 'USD' });

const EVERYTHING: SortableListPermissions = {
  canRemoveItems: true,
  canEditItems: true,
  canMarkPurchased: true,
};
const VIEWER: SortableListPermissions = {
  canRemoveItems: false,
  canEditItems: false,
  canMarkPurchased: false,
};

const actions = {
  onItemPress: jest.fn(),
  onTogglePurchase: jest.fn(),
  onMoveToPantry: jest.fn(),
  onQuantityPress: jest.fn(),
  onEdit: jest.fn(),
  onDelete: jest.fn(),
};

interface Row {
  /** The line the device holds; null holds none. */
  line?: ShoppingListLineSeed | null;
  isPurchased?: boolean;
  index?: number;
  permissions?: SortableListPermissions;
  readingSystem?: typeof UnitSystem.Metric | typeof UnitSystem.Imperial;
  showPrices?: boolean;
  showImages?: boolean;
}

/** The row as its list renders it, inside the list's providers. */
function RowUnderTest({
  isPurchased = false,
  index = 0,
  permissions = EVERYTHING,
  readingSystem = UnitSystem.Metric,
  showPrices = true,
  showImages = true,
  onQuantityPress = actions.onQuantityPress,
  onDelete = actions.onDelete,
}: Omit<Row, 'line'> & {
  onQuantityPress?: (id: string) => void;
  onDelete?: (id: string) => void;
}) {
  const listActions: SortableListActions = {
    onItemPress: actions.onItemPress,
    onTogglePurchase: actions.onTogglePurchase,
    onMoveToPantry: actions.onMoveToPantry,
    onQuantityPress,
  };
  return (
    <SortableListActionsProvider
      actions={listActions}
      permissions={permissions}
    >
      <ItemSwipeActionsProvider
        value={id => ({
          right: [
            ...(permissions.canEditItems
              ? [editAction('Edit', () => actions.onEdit(id))]
              : []),
            ...(permissions.canRemoveItems
              ? [deleteAction('Delete', () => onDelete(id))]
              : []),
          ],
        })}
      >
        <ShoppingListRowOptionsContext.Provider
          value={{ showImages, readingSystem, showPrices }}
        >
          <SwipeableListItem
            item={{
              id: ID,
              isPurchased,
              positionKey: ID,
              storeDepartment: StoreDepartment.Other,
            }}
            index={index}
            target="Cell"
          />
        </ShoppingListRowOptionsContext.Provider>
      </ItemSwipeActionsProvider>
    </SortableListActionsProvider>
  );
}

/** The row with the list's own delete, as the screen wires it. */
function DeletingRow() {
  const { removeLine } = useRemoveListLines();
  const onDelete = (id: string) => {
    removeLine('list-1', id).catch(() => undefined);
  };
  return <RowUnderTest onDelete={onDelete} />;
}

/** The list holding `line` on the device, with `ui` rendered over it. */
const renderOver = (
  line: ShoppingListLineSeed | null,
  ui: React.ReactElement,
  layout?: LaidOut,
  seed: readonly Seed[] = [],
) =>
  renderOnDevice(ui, {
    seed: [...seed, aShoppingList({ id: 'list-1', lines: line ? [line] : [] })],
    layout,
  });

function renderRow({ line = milk(), ...row }: Row = {}) {
  return renderOver(line, <RowUnderTest {...row} />);
}

const row = () => screen.getByTestId(shoppingListTestIDs.itemRow(ID));

/** Runs a swipe action as a screen reader offers it. */
const swipe = (actionName: 'edit' | 'delete') =>
  fireEvent(row(), 'accessibilityAction', { nativeEvent: { actionName } });

beforeEach(() => {
  jest.clearAllMocks();
});

describe('a line to buy', () => {
  it('shows its name and the first of its categories', () => {
    renderRow({ line: milk({ category: 'Dairy, Breakfast' }) });

    expect(screen.getByText('Milk')).toBeTruthy();
    expect(screen.getByText('Dairy')).toBeTruthy();
  });

  it('shows its note first, before its category and price', () => {
    renderRow({
      line: milk({ notes: ' the oat one ', suggestedPrice: usd(1.25) }),
    });

    expect(screen.getByText(/^the oat one · Dairy · ≈ .*1\.25$/)).toBeTruthy();
    expect(
      screen.getByLabelText(/^Milk, the oat one · Dairy · ≈ .*1\.25, 1/),
    ).toBeTruthy();
  });

  it('shows no unit until the device holds it, then the unit', async () => {
    renderOnDevice(<RowUnderTest />, {
      seed: [
        beforeTheReference(
          aShoppingList({
            id: 'list-1',
            lines: [milk({ quantity: 2, unit: 'lb' })],
          }),
        ),
      ],
    });
    expect(screen.getByLabelText('Milk, Dairy, 2')).toBeTruthy();

    act(() => {
      seedDevice(
        theReference({ units: [{ id: unitIdOf('lb'), symbol: 'lb' }] }),
      );
    });

    expect(screen.getByLabelText('Milk, Dairy, 2 lb')).toBeTruthy();
  });

  it.each([
    { typed: 'bunches', shown: 'bunches' },
    { typed: 'can', shown: 'cans' },
  ])('shows 2 of the unit typed as $typed as $shown', ({ typed, shown }) => {
    renderRow({ line: milk({ quantity: 2, unitName: typed }) });

    expect(screen.getByLabelText(`Milk, Dairy, 2 ${shown}`)).toBeTruthy();
    expect(screen.getByText(shown)).toBeTruthy();
  });

  // The household overrides the catalog's photo on its own entries.
  it("shows the household's photo, and none with photos off", () => {
    const line = milk({
      photo: { url: 'https://cdn.example.com/our-milk.jpg' },
    });
    const photo = () => screen.queryByTestId(shoppingListTestIDs.itemPhoto(ID));

    const view = renderRow({ line });
    expect(photo()).toHaveProp('source', {
      uri: 'https://cdn.example.com/our-milk.jpg',
    });
    view.unmount();

    renderRow({ line, showImages: false });
    expect(photo()).not.toBeOnTheScreen();
  });

  it('is ticked from its checkbox, which carries its name', () => {
    renderRow();

    fireEvent.press(screen.getByLabelText('Milk'));

    expect(actions.onTogglePurchase).toHaveBeenCalledWith(ID);
  });

  it('is ticked at the tap, whatever becomes of a slide still running', () => {
    const finishes = withTiming.getMockImplementation();
    // A slide still running, as when its cell is recycled or the screen leaves.
    withTiming.mockImplementation(toValue => toValue);
    try {
      renderRow();

      fireEvent.press(screen.getByLabelText('Milk'));

      expect(actions.onTogglePurchase).toHaveBeenCalledWith(ID);
    } finally {
      withTiming.mockImplementation(finishes);
    }
  });

  it('opens on a press, and records an amount on a long-press', () => {
    renderRow();

    fireEvent.press(row());
    fireEvent(row(), 'longPress');

    expect(actions.onItemPress).toHaveBeenCalledWith(ID);
    expect(actions.onTogglePurchase).toHaveBeenCalledWith(ID, {
      withDetails: true,
    });
  });

  it('opens its quantity', () => {
    renderRow();

    fireEvent.press(screen.getByTestId(shoppingListTestIDs.itemQuantity(ID)));

    expect(actions.onQuantityPress).toHaveBeenCalledWith(ID);
  });

  it('is edited and deleted from its swipe', () => {
    renderRow();

    swipe('edit');
    swipe('delete');

    expect(actions.onEdit).toHaveBeenCalledWith(ID);
    expect(actions.onDelete).toHaveBeenCalledWith(ID);
  });

  // The swipe is the gesture library's; its will-open stands for the finger.
  it('tells the List’s tips when it is swiped open', () => {
    const heard: string[] = [];
    const stop = onTutorialEvent(event => heard.push(event));
    renderRow();

    fireEvent(row(), 'swipeableWillOpen', 'right');
    stop();

    expect(heard).toEqual(['list.rowSwiped']);
  });

  it('gives a viewer no checkbox or quantity', () => {
    renderRow({ permissions: VIEWER });

    expect(screen.queryByLabelText('Milk')).not.toBeOnTheScreen();
    expect(
      screen.getByTestId(shoppingListTestIDs.itemQuantity(ID)),
    ).toBeDisabled();
  });

  it('keeps drawing a line deleted under it, as its list slides it out', () => {
    renderOver(milk(), <DeletingRow />);

    swipe('delete');

    expect(screen.getByLabelText('Milk')).toBeOnTheScreen();
  });

  it('draws an empty slot for a line the device does not hold', () => {
    renderRow({ line: null });

    expect(
      screen.queryByTestId(shoppingListTestIDs.itemRow(ID)),
    ).not.toBeOnTheScreen();
  });
});

describe('its price', () => {
  const suggestedPrice = usd(1.25);

  // Per one of the line's unit, so the line costs that times its quantity.
  it('is what the line would cost, beside its category', () => {
    renderRow({ line: milk({ quantity: 2, suggestedPrice }) });

    expect(screen.getByText(/^Dairy · ≈ .*2\.50$/)).toBeTruthy();
  });

  it("says when it is similar products' price, not the line's own", () => {
    renderRow({
      line: milk({ suggestedPrice, suggestedFromSimilar: true }),
    });

    expect(
      screen.getByText(/^Dairy · ≈ .*1\.25, similar products$/),
    ).toBeTruthy();
  });

  it('is not shown with budget and prices turned off', () => {
    renderRow({ line: milk({ suggestedPrice }), showPrices: false });

    expect(screen.queryByText(/≈/)).not.toBeOnTheScreen();
  });

  it('is not shown on a bought line', () => {
    renderRow({
      line: milk({ suggestedPrice, bought: true }),
      isPurchased: true,
    });

    expect(screen.queryByText(/≈/)).not.toBeOnTheScreen();
  });
});

describe('a line waiting to sync', () => {
  /** The row beside the amount sheet its screen opens from it, saving `typed`. */
  function RowWithAmountSheet({ typed }: { typed: string }) {
    const sheet = useQuantityEditModal();
    return (
      <>
        <RowUnderTest onQuantityPress={sheet.openForItem} />
        {sheet.selectedItem ? (
          <Pressable
            onPress={() => {
              void sheet.save(typed, null);
            }}
          >
            <Text>{t('labels.save')}</Text>
          </Pressable>
        ) : null}
      </>
    );
  }

  it('says so, beside it and to a screen reader', async () => {
    // The transport loses the change, so the queue keeps it to send again.
    const server = new EdgeServer().fails(
      UpdateShoppingListItemDocument,
      new NetworkRequestError('Network request failed'),
    );
    renderOnDevice(<RowWithAmountSheet typed="4" />, {
      seed: [
        anAccount({ id: USER_ID }),
        aShoppingList({ id: 'list-1', lines: [milk()] }),
      ],
      link: server.link,
      realLinks: true,
    });

    fireEvent.press(screen.getByTestId(shoppingListTestIDs.itemQuantity(ID)));
    fireEvent.press(screen.getByText(t('labels.save')));
    await server.answered(UpdateShoppingListItemDocument);

    expect(
      screen.getByTestId(shoppingListTestIDs.itemPendingSync(ID)),
    ).toBeTruthy();
    expect(
      screen.getByLabelText(`Milk, ${t('status.syncing')}, 4 pc`),
    ).toBeTruthy();
  });
});

describe('a bought line', () => {
  it('says it is bought, and is put away from its archive', () => {
    renderRow({ line: milk({ bought: true }), isPurchased: true });

    expect(
      screen.getByLabelText(`Milk, ${t('labels.purchased')}, Dairy, 1 pc`),
    ).toBeTruthy();
    fireEvent.press(
      screen.getByTestId(shoppingListTestIDs.itemMoveToPantry(ID)),
    );

    expect(actions.onMoveToPantry).toHaveBeenCalledWith(ID);
  });

  it('shows as stocked once it is in the pantry, and offers to come off the list', () => {
    renderRow({
      line: milk({ stockedAt: '2026-11-01T10:00:00.000Z' }),
      isPurchased: true,
    });

    expect(
      screen.getByTestId(shoppingListTestIDs.itemStocked(ID)),
    ).toBeTruthy();
    expect(
      screen.queryByTestId(shoppingListTestIDs.itemMoveToPantry(ID)),
    ).not.toBeOnTheScreen();
    expect(
      screen.getByLabelText(
        `Milk, ${t('labels.purchased')}, Dairy, 1 pc, ${t(
          'shoppingList.alreadyInPantry',
        )}`,
      ),
    ).toBeTruthy();

    fireEvent.press(screen.getByTestId(shoppingListTestIDs.itemStocked(ID)));
    const [title, , buttons = []] =
      jest.mocked(alertService.alert).mock.calls.at(-1) ?? [];
    expect(title).toBe(t('shoppingList.alreadyInPantry'));
    expect(actions.onDelete).not.toHaveBeenCalled();
    buttons
      .find(({ text }) => text === t('moveToPantry.removeFromShopping'))
      ?.onPress?.();
    expect(actions.onDelete).toHaveBeenCalledWith(ID);
  });

  it('offers a viewer no removal of a stocked line', () => {
    renderRow({
      line: milk({ stockedAt: '2026-11-01T10:00:00.000Z' }),
      isPurchased: true,
      permissions: VIEWER,
    });

    fireEvent.press(screen.getByTestId(shoppingListTestIDs.itemStocked(ID)));

    expect(alertService.alert).toHaveBeenLastCalledWith(
      t('shoppingList.alreadyInPantry'),
    );
  });

  it('keeps its quantity, and opens on a long-press rather than recording', () => {
    renderRow({ line: milk({ bought: true }), isPurchased: true });

    expect(
      screen.getByTestId(shoppingListTestIDs.itemQuantity(ID)),
    ).toBeDisabled();
    fireEvent(row(), 'longPress');

    expect(actions.onItemPress).toHaveBeenCalledWith(ID);
    expect(actions.onTogglePurchase).not.toHaveBeenCalled();
  });
});

// The server reads a line's weight or volume in each unit system; the row
// shows the user's while that reading still describes the line.
describe('the amount in the user’s unit system', () => {
  const pounds = (typed: number, kilograms: number) =>
    milk({
      quantity: typed,
      unit: 'lb',
      amount: {
        value: typed,
        unit: 'lb',
        type: 'WEIGHT',
        metric: { value: kilograms, unit: 'kg' },
      },
    });

  it('reads a line typed in pounds in kilograms for a metric user', () => {
    renderRow({ line: pounds(2, 0.91) });

    expect(screen.getByLabelText('Milk, Dairy, 0.91 kg')).toBeTruthy();
  });

  it('reads it in pounds for an imperial user', () => {
    renderRow({ line: pounds(2, 0.91), readingSystem: UnitSystem.Imperial });

    expect(screen.getByLabelText('Milk, Dairy, 2 lb')).toBeTruthy();
  });

  // A kilogram is a unit nobody halves, as the pantry writes it too.
  it('writes a reading in its unit’s notation, never "1/2 kg"', () => {
    renderRow({ line: pounds(1.1, 0.5) });

    expect(screen.getByLabelText('Milk, Dairy, 0.5 kg')).toBeTruthy();
  });
});

/** Resolves once the tour reports `event` for `featureId`. */
const tourReports = (event: string, featureId: string) =>
  withDeadline(
    done => {
      jest
        .spyOn(Telemetry, 'trackEvent')
        .mockImplementation((name: string, props?: Record<string, unknown>) => {
          if (name === event && props?.feature_id === featureId) done();
        });
      return () => undefined;
    },
    () => `the tour never reported ${event} for ${featureId}`,
  );

/** Tells the tour which tab shows, as the list's tabs do. */
function TabShown({ tab }: { tab: 'shopping' | 'purchased' }) {
  const noteTab = useFirstShopTourContext()?.noteTab;
  React.useEffect(() => noteTab?.(tab), [noteTab, tab]);
  return null;
}

interface Tour {
  unpurchasedCount: number;
  hasPurchasedToMove?: boolean;
  tab?: 'shopping' | 'purchased';
}

/** The row first in its list, under the List's tips. */
function TourRow({
  unpurchasedCount,
  hasPurchasedToMove = false,
  tab = 'shopping',
  ...rowProps
}: Tour & Omit<Row, 'line'>) {
  return (
    <FirstShopTourProvider
      hasList
      unpurchasedCount={unpurchasedCount}
      hasPurchasedToMove={hasPurchasedToMove}
      addButtonRect={{ x: 300, y: 760, width: 56, height: 56 }}
      isPaused={false}
    >
      <TabShown tab={tab} />
      <RowUnderTest {...rowProps} />
    </FirstShopTourProvider>
  );
}

/** A row's rect on the screen, where a tip finds its target. */
const ROW_RECT: LaidOut = { x: 16, y: 120, width: 300, height: 56 };

/**
 * The row under the List's tips, for an account that finished the guide
 * before and has been shown `done`.
 */
function renderTourRow(
  line: ShoppingListLineSeed,
  { done = [], ...tour }: Tour & Row & { done?: readonly string[] },
) {
  const shown = ['shopping_interactive_tutorial', ...done].map(hintKey);
  return renderOver(line, <TourRow {...tour} />, ROW_RECT, [
    anAccount({ id: USER_ID, settings: { tutorialProgressKeys: shown } }),
  ]);
}

/** The first-shop guide, started from Getting started. */
const startGuide = () => tutorialSession.startGuide(GUIDE_TOURS.shop);

// A tip's target that is gone must say so, or the tip spotlights nothing: the
// tour then gives up on it, which is what each test waits for.
describe('the first row under the List’s tips', () => {
  beforeEach(() => {
    useStore.setState({
      user: {
        id: USER_ID,
        email: 'cook@example.com',
        isEmailVerified: true,
        isOnboarded: true,
      },
      isTutorialsEnabled: true,
    });
    tutorialSession.endGuide(GUIDE_TOURS.shop);
    startTutorialSession();
  });

  it('is never the check step’s target once bought', async () => {
    startGuide();
    const gaveUp = tourReports('tour_target_timeout', FIRST_SHOP_STEP.check);

    renderTourRow(milk({ bought: true }), {
      unpurchasedCount: 1,
      isPurchased: true,
      done: [FIRST_SHOP_STEP.add, FIRST_SHOP_STEP.pick],
    });

    await expect(gaveUp).resolves.toBeUndefined();
  });

  it('lets the check step go once it is ticked', async () => {
    startGuide();
    const viewed = tourReports('tour_step_viewed', FIRST_SHOP_STEP.check);
    const view = renderTourRow(milk(), {
      unpurchasedCount: 1,
      done: [FIRST_SHOP_STEP.add, FIRST_SHOP_STEP.pick],
    });
    await viewed;
    const gaveUp = tourReports('tour_target_timeout', FIRST_SHOP_STEP.check);

    view.rerender(<TourRow unpurchasedCount={1} isPurchased />);

    await expect(gaveUp).resolves.toBeUndefined();
  });

  it('lets the put-away step go once it is back on the list', async () => {
    startGuide();
    const viewed = tourReports('tour_step_viewed', FIRST_SHOP_STEP.putAway);
    const view = renderTourRow(milk({ bought: true }), {
      unpurchasedCount: 0,
      hasPurchasedToMove: true,
      tab: 'purchased',
      isPurchased: true,
      done: [FIRST_SHOP_STEP.add, FIRST_SHOP_STEP.pick, FIRST_SHOP_STEP.check],
    });
    await viewed;
    const gaveUp = tourReports('tour_target_timeout', FIRST_SHOP_STEP.putAway);

    view.rerender(
      <TourRow unpurchasedCount={0} hasPurchasedToMove tab="purchased" />,
    );

    await expect(gaveUp).resolves.toBeUndefined();
  });

  it('lets the swipe tip go once it is ticked', async () => {
    tutorialSession.startGuide('list_swipe');
    const viewed = tourReports('tour_step_viewed', 'shopping_list_swipe');
    const view = renderTourRow(milk(), { unpurchasedCount: 3 });
    await viewed;
    const gaveUp = tourReports('tour_target_timeout', 'shopping_list_swipe');

    view.rerender(<TourRow unpurchasedCount={3} isPurchased />);

    await expect(gaveUp).resolves.toBeUndefined();
  });
});
