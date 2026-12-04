'use no memo';

import React from 'react';
import { AddItemToShoppingListDocument } from '#features/shoppingList/graphql/shoppingList.generated';

import { fireEvent, screen, userEvent } from '@testing-library/react-native';
import type { ApolloCache } from '@apollo/client';
import { makeCache } from '#apollo/cache';
import { pantryQueryVariables } from '#features/pantry/hooks/usePantryQuery';
import { holdHomes } from '#/test-utils/fixtures/homeRows';
import {
  type MockDataFor,
  recordMock,
  renderWithApollo,
  seedQuery,
} from '#/test-utils/apolloMockProvider';
import { operationLog } from '#/test-utils/operationLog';
import { homesData } from '#/test-utils/fixtures/homeFixtures';
import { isRecord } from '#utils/isRecord';
import { useStore } from '#store';
import { t } from '#i18n';
import { toDateKey, todayKey } from '#utils/dateUtils';
import { EXPIRING_SOON_DAYS } from '#domain/expiry';
import { ErrorCode, MembershipRole } from '#graphql/generated/schemaTypes';
import { alertService } from '#services/alertService';
import { toastService } from '#services/toastService';
import { GetHomesDocument } from '#operations/home/home.generated';
import { GetPantryDocument } from '#features/pantry/graphql/pantry.generated';
import {
  homeShoppingList,
  holdListsInReplica,
  landLists,
} from '#/test-utils/fixtures/shoppingListFixtures';
import { pantryTestIDs } from '#features/pantry/testIDs';
import {
  FilteredPantryItems,
  type FilteredPantryItemsMode,
} from '../FilteredPantryItems';

// The day stays fixed: the hook's midnight timer re-arms itself.
jest.mock('#hooks/app/useToday', () => ({
  useToday: () => jest.requireActual('#utils/dateUtils').todayKey(),
}));
jest.mock('#hooks/navigation/useAppNavigation');
// Navigation is the boundary: with no navigator, the screen is focused while
// mounted.
jest.mock('@react-navigation/native', () => {
  const { useEffect: useMountEffect } = jest.requireActual('react');
  return {
    ...jest.requireActual('@react-navigation/native'),
    useFocusEffect: (effect: () => undefined | (() => void)) =>
      useMountEffect(effect, [effect]),
  };
});

const mockNav = jest
  .requireMock('#hooks/navigation/useAppNavigation')
  .useAppNavigation();

type PantryAnswer = MockDataFor<typeof GetPantryDocument>;
type Row = NonNullable<
  NonNullable<
    NonNullable<NonNullable<PantryAnswer['pantry']>['itemsConnection']>['edges']
  >[number]['node']
>;

const day = (offset: number) => {
  const date = new Date();
  date.setDate(date.getDate() + offset);
  return toDateKey(date);
};

/** A stocked, undated row; its catalog item's id is unlike its own. */
const row = (id: string, itemName: string, state: Row = {}): Row => ({
  __typename: 'PantryItem',
  id,
  pantryId: 'p1',
  itemId: `catalog-${id}`,
  itemName,
  quantity: 1,
  isLowStock: false,
  expiresOn: null,
  ...state,
});

const eggs = row('eggs', 'Eggs', { isLowStock: true });
const rice = row('rice', 'Rice');
const soup = row('soup', 'Soup', { expiresOn: day(0) });
const milk = row('milk', 'Milk', { expiresOn: day(1) });
const yogurt = row('yogurt', 'Yogurt', { expiresOn: day(EXPIRING_SOON_DAYS) });
const salmon = row('salmon', 'Salmon', { expiresOn: day(-6) });
const emptyJam = row('jam', 'Jam', { quantity: 0, expiresOn: day(1) });

const EVERY_ROW = [eggs, rice, soup, milk, yogurt, salmon, emptyJam];

/** The pantry the feed has read in full, holding `rows`. */
function holdPantry(cache: ApolloCache, rows: readonly Row[]) {
  holdHomes([{ id: 'h1', name: 'Home', pantries: ['p1'] }]);
  seedQuery(cache, {
    query: GetPantryDocument,
    variables: pantryQueryVariables('p1', todayKey()),
    data: {
      pantry: {
        id: 'p1',
        homeId: 'h1',
        home: { __typename: 'Home', id: 'h1' },
        itemsConnection: {
          edges: rows.map(node => ({ node })),
          pageInfo: { hasNextPage: false, endCursor: null },
        },
      },
    },
  });
}

const addLands = () =>
  recordMock(AddItemToShoppingListDocument, {
    data: {
      addItemsToShoppingList: {
        __typename: 'AddItemsToShoppingListPayload',
        results: [{ index: 0, success: true, failure: null }],
      },
    },
  });

let log = operationLog();

holdListsInReplica();

interface Render {
  mode?: FilteredPantryItemsMode;
  /** The user's role in the home the lists belong to. */
  role?: MembershipRole;
  /** Answers that take precedence over the ones every visit gets. */
  answers?: ReturnType<typeof recordMock>[];
  /** The stacks the pantry holds. */
  held?: readonly Row[];
}

/** The screen as the pantry opens it, over homes the app has already read. */
function renderScreen({
  mode,
  role = MembershipRole.Member,
  answers = [],
  held = EVERY_ROW,
}: Render = {}) {
  landLists([
    homeShoppingList('list-1', 'Groceries', { role }),
    homeShoppingList('list-2', 'Weekend', { role }),
  ]);
  const cache = makeCache();
  seedQuery(cache, {
    query: GetHomesDocument,
    data: homesData([{ id: 'h1', pantries: [{ id: 'p1' }] }]),
  });
  holdPantry(cache, held);
  renderWithApollo(
    <FilteredPantryItems route={{ params: mode ? { mode } : undefined }} />,
    {
      cache,
      links: [log.link],
      operationMocks: [...answers.map(answer => answer.mock), addLands().mock],
    },
  );
}

/** The screen over its held rows, which it reads as it mounts. */
const openScreen = renderScreen;

const names = () =>
  screen
    .getAllByText(/^(Eggs|Rice|Soup|Milk|Yogurt|Salmon|Jam)$/)
    .map(node => node.props.children);

const addLabel = () => t('labels.addToShoppingList');
const headerCart = () => screen.getByTestId(pantryTestIDs.addAllLowStockButton);
/** The carts on the rows, not the header's. */
const rowCarts = () =>
  screen
    .queryAllByLabelText(addLabel())
    .filter(cart => cart.props.testID !== pantryTestIDs.addAllLowStockButton);

beforeEach(() => {
  jest.clearAllMocks();
  log = operationLog();
  useStore.setState({
    user: {
      id: 'user-1',
      email: 'member@example.com',
      emailVerified: true,
      onBoarded: true,
    },
    selectedHomeId: 'h1',
    selectedPantryId: 'p1',
    isHomeSelectionReady: true,
    selectedShoppingListId: 'list-1',
    isOnline: true,
    apiReachable: true,
  });
});

describe('which rows each view lists', () => {
  it('opens on low stock when no view is named', async () => {
    openScreen();

    expect(screen.getByText(t('filteredPantry.lowStockTitle'))).toBeTruthy();
  });

  // What the badge counts, not the `lowStockAlert` notification opt-in.
  it('lists low stock as the badge counts it', async () => {
    openScreen({ mode: 'lowStock' });

    expect(names()).toEqual(['Eggs']);
  });

  it('lists the stocked rows due within the window', async () => {
    openScreen({ mode: 'expiring' });

    expect(names().sort()).toEqual(['Milk', 'Soup', 'Yogurt']);
  });

  it('lists what expires soonest first', async () => {
    openScreen({ mode: 'expiring' });

    expect(names()).toEqual(['Soup', 'Milk', 'Yogurt']);
  });

  it('lists as expired only what is past its date', async () => {
    openScreen({ mode: 'expired' });

    expect(names()).toEqual(['Salmon']);
  });

  it('says all is stocked when nothing held is low', async () => {
    openScreen({ mode: 'lowStock', held: [rice] });

    expect(screen.getByText(t('filteredPantry.lowStockEmpty'))).toBeTruthy();
  });
});

describe('a row', () => {
  it('opens its detail', async () => {
    openScreen();

    fireEvent.press(screen.getByText('Eggs'));

    expect(mockNav.toPantryItemDetail).toHaveBeenCalledWith({
      itemId: 'eggs',
    });
  });
});

describe('the cart', () => {
  it.each<FilteredPantryItemsMode>(['lowStock', 'expiring', 'expired'])(
    'is offered on every row in %s',
    async mode => {
      openScreen({ mode });

      expect(rowCarts()).toHaveLength(names().length);
      expect(headerCart()).toBeTruthy();
    },
  );

  // `item: { itemId }` is resolved as a catalog item: the row's own id is
  // refused, for every user, every time.
  it('adds a row to the chosen list as its catalog item', async () => {
    const add = addLands();
    openScreen({ answers: [add] });

    fireEvent.press(rowCarts()[0]!);
    await log.landed(AddItemToShoppingListDocument);

    expect(add.fired).toEqual([
      {
        input: {
          shoppingListId: 'list-1',
          items: [
            expect.objectContaining({ item: { itemId: 'catalog-eggs' } }),
          ],
        },
      },
    ]);
  });

  it('asks which list to add to when none is chosen', async () => {
    useStore.setState({ selectedShoppingListId: null });
    const add = addLands();
    openScreen({ answers: [add] });

    fireEvent.press(rowCarts()[0]!);
    fireEvent.press(screen.getByText('Weekend'));
    await log.landed(AddItemToShoppingListDocument);

    expect(add.fired).toEqual([
      {
        input: expect.objectContaining({ shoppingListId: 'list-2' }),
      },
    ]);
  });

  it('says so when the list refuses the add', async () => {
    openScreen({
      answers: [
        recordMock(AddItemToShoppingListDocument, {
          data: {
            addItemsToShoppingList: {
              __typename: 'ForbiddenError',
              code: ErrorCode.Forbidden,
              message: 'Not yours',
            },
          },
        }),
      ],
    });

    fireEvent.press(rowCarts()[0]!);
    await log.landed(AddItemToShoppingListDocument);

    expect(alertService.alert).toHaveBeenCalledWith(
      t('labels.error'),
      t('filteredPantry.addToShoppingFailed'),
    );
  });

  it('is withheld from a guest of the chosen list', async () => {
    openScreen({ role: MembershipRole.Guest });

    expect(screen.queryByLabelText(addLabel())).not.toBeOnTheScreen();
  });

  // Unknown is not a refusal: the cart is what asks which list.
  it('is offered while the chosen list is not on the device', async () => {
    useStore.setState({ selectedShoppingListId: 'list-9' });
    openScreen();

    expect(rowCarts()).toHaveLength(1);
  });

  it('adds from the header every row the view shows, and no other', async () => {
    useStore.setState({ selectedShoppingListId: null });
    const add = addLands();
    openScreen({ mode: 'expiring', answers: [add] });

    fireEvent.press(headerCart());
    fireEvent.press(screen.getByText('Weekend'));
    await log.landed(AddItemToShoppingListDocument, 3);

    const added = add.fired.flatMap(vars =>
      isRecord(vars.input) && Array.isArray(vars.input.items)
        ? vars.input.items.map((item: unknown) =>
            isRecord(item) && isRecord(item.item) ? item.item.itemId : null,
          )
        : [],
    );
    expect(added).toEqual(['catalog-soup', 'catalog-milk', 'catalog-yogurt']);
  });

  it('names a new list after the view', async () => {
    openScreen({ mode: 'lowStock' });

    fireEvent.press(headerCart());
    fireEvent.press(screen.getByText(t('shoppingListPicker.newList')));

    expect(
      screen.getByPlaceholderText(
        t('shoppingListPicker.newListNamePlaceholder'),
      ),
    ).toHaveDisplayValue(t('filteredPantry.lowStockTitle'));
  });

  it('asks for a new list name on the field when there is none', async () => {
    openScreen({ mode: 'lowStock' });

    fireEvent.press(headerCart());
    fireEvent.press(screen.getByText(t('shoppingListPicker.newList')));
    fireEvent.changeText(
      screen.getByPlaceholderText(
        t('shoppingListPicker.newListNamePlaceholder'),
      ),
      '   ',
    );
    await userEvent.setup().press(
      screen.getByRole('button', {
        name: t('shoppingListPicker.createAndAddIngredients'),
      }),
    );

    expect(screen.getByText(t('errors.listNameEmpty'))).toBeOnTheScreen();
    expect(jest.mocked(toastService.error)).not.toHaveBeenCalled();
  });

  it('names a new list afresh each time naming opens', async () => {
    openScreen({ mode: 'lowStock' });

    fireEvent.press(headerCart());
    fireEvent.press(screen.getByText(t('shoppingListPicker.newList')));
    fireEvent.changeText(
      screen.getByPlaceholderText(
        t('shoppingListPicker.newListNamePlaceholder'),
      ),
      'Draft',
    );
    fireEvent.press(screen.getByText(t('labels.cancel')));
    fireEvent.press(screen.getByText(t('shoppingListPicker.newList')));

    expect(
      screen.getByPlaceholderText(
        t('shoppingListPicker.newListNamePlaceholder'),
      ),
    ).toHaveDisplayValue(t('filteredPantry.lowStockTitle'));
  });
});
