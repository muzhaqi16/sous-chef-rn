'use no memo';

import React from 'react';
import { AddItemToShoppingListDocument } from '#features/shoppingList/graphql/shoppingList.generated';

import {
  act,
  fireEvent,
  screen,
  userEvent,
} from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import { aHome } from '#/test-utils/builders/home';
import {
  aPantry,
  aPantryItem,
  type PantryItemSeed,
} from '#/test-utils/builders/pantry';
import {
  EdgeServer,
  renderOnDevice,
  standIn,
  standInText,
} from '#/test-utils/builders/renderOnDevice';
import type { Seed } from '#/test-utils/builders/seed';
import {
  aShoppingList,
  noShoppingLists,
} from '#/test-utils/builders/shoppingList';
import { confirmAlert, lastAlert } from '#/test-utils/alerts';
import { rowActions, takeRowAction } from '#/test-utils/rowActions';
import { nextSaid, saidRecorded } from '#/test-utils/stockMessages';
import { FieldRendererProvider } from '#components/molecules/fieldRenderers';
import { catalogFieldRenderers } from '#features/catalog/ui/catalogFieldRenderers';
import {
  CreatePantryItemUsageDocument,
  DeletePantryItemDocument,
  UpdatePantryItemDocument,
} from '#features/pantry/graphql/pantry.generated';
import { useStore } from '#store';
import { translateIn } from '#i18n';
import { toDateKey } from '#domain/dateKey';
import { EXPIRING_SOON_DAYS } from '#domain/expiry';
import { alertService } from '#services/alertService';
import { toastService } from '#services/toastService';
import { pantryTestIDs } from '#features/pantry/testIDs';
import { usePaginatedShoppingItems } from '#features/shoppingList/hooks/usePaginatedShoppingItems';
import { Text as AppText } from '#components/atoms/Text';
import { lightTheme } from '#theme/themes';
import { FilteredPantryItems } from '../FilteredPantryItems';
import { PantryItemScreen } from '../PantryItemScreen';
import type { FilteredPantryItemsMode } from '#features/pantry/domain/filteredPantryItems';

const t = translateIn('pantry');
const tShoppingList = translateIn('shoppingList');

const day = (offset: number) => {
  const date = new Date();
  date.setDate(date.getDate() + offset);
  return toDateKey(date);
};

/** A stocked, undated stack; its catalog item's id is unlike its own. */
const row = (
  id: string,
  name: string,
  state: Partial<PantryItemSeed> = {},
): PantryItemSeed =>
  aPantryItem({
    id,
    name,
    item: { id: `catalog-${id}` },
    quantity: 1,
    expiresOn: null,
    ...state,
  });

const eggs = row('eggs', 'Eggs', { minQuantity: 1, restockQuantity: 6 });
const rice = row('rice', 'Rice');
const soup = row('soup', 'Soup', { expiresOn: day(0) });
const milk = row('milk', 'Milk', { expiresOn: day(1) });
const yogurt = row('yogurt', 'Yogurt', { expiresOn: day(EXPIRING_SOON_DAYS) });
const salmon = row('salmon', 'Salmon', {
  expiresOn: day(-6),
  stillGoodStepDays: 1,
  stillGoodKind: 'PERISHABLE_ESTIMATE',
});
const emptyJam = row('jam', 'Jam', { quantity: 0, expiresOn: day(1) });

const EVERY_ROW = [eggs, rice, soup, milk, yogurt, salmon, emptyJam];

/** A server that adds to a list whatever it is sent. */
const addsAll = () =>
  new EdgeServer().answers(AddItemToShoppingListDocument, {
    addItemsToShoppingList: {
      __typename: 'AddItemsToShoppingListPayload',
      results: [{ index: 0, didSucceed: true, failure: null }],
    },
  });

const ME = 'user-1';
const FAMILY = { id: 'h1', name: 'Family' };

/** What Groceries lists to buy, by name, as its tab shows it. */
function GroceriesToBuy() {
  const { state } = usePaginatedShoppingItems({ listId: 'list-1' });
  return state.unpurchased.items.map(({ id, itemName }) => (
    <AppText key={id}>{`on Groceries: ${itemName ?? ''}`}</AppText>
  ));
}

/** The edit form, with the app's named fields. */
const EditForm: typeof PantryItemScreen = props => (
  <FieldRendererProvider renderers={catalogFieldRenderers}>
    <PantryItemScreen {...props} />
  </FieldRendererProvider>
);

interface Render {
  mode?: FilteredPantryItemsMode;
  /** The user's role in the home the lists belong to. */
  role?: 'MEMBER' | 'GUEST';
  server?: EdgeServer;
  /** The stacks the pantry holds. */
  held?: readonly PantryItemSeed[];
  lists?: readonly Seed[];
}

/** The screen as the pantry opens it, over the home, its pantry and its lists. */
function renderScreen({
  mode,
  role = 'MEMBER',
  server = addsAll(),
  held = EVERY_ROW,
  lists = [
    aShoppingList({ id: 'list-1', name: 'Groceries', home: FAMILY }),
    aShoppingList({ id: 'list-2', name: 'Weekend', home: FAMILY }),
  ],
}: Render = {}) {
  renderOnDevice(
    <>
      <FilteredPantryItems route={{ params: mode ? { mode } : undefined }} />
      <GroceriesToBuy />
    </>,
    {
      route: { name: 'FilteredPantryItems', params: mode && { mode } },
      screens: { PantryItemDetail: standIn, PantryItem: EditForm },
      seed: [
        anAccount(),
        aHome({ id: 'h1', name: 'Home', role, pantries: ['p1'] }),
        aPantry({ id: 'p1', homeId: 'h1', items: held, selected: true }),
        ...lists,
      ],
      link: server.link,
    },
  );
  return server;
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
    .queryAllByLabelText(addLabel(), { exact: false })
    .filter(cart => cart.props.testID !== pantryTestIDs.addAllLowStockButton);

beforeEach(() => {
  jest.clearAllMocks();
  useStore.setState({
    selectedShoppingListId: 'list-1',
    isOnline: true,
    apiReachable: true,
  });
});

describe('which rows each view lists', () => {
  it('opens on low stock when no view is named', async () => {
    openScreen();

    expect(names()).toEqual(['Eggs']);
  });

  // Not the `isLowStockAlertEnabled` notification opt-in.
  it('lists as low only what is at or under its minimum, never all that ran out', async () => {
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

  it.each<[number, FilteredPantryItemsMode]>([
    [-1, 'expiring'],
    [-2, 'expired'],
  ])('lists a guess %i days from its date under %s', (days, mode) => {
    const guess = row('milk', 'Milk', {
      expiresOn: day(days),
      expiryKind: 'PERISHABLE_ESTIMATE',
    });
    openScreen({ mode, held: [guess] });

    expect(names()).toEqual(['Milk']);
  });

  it('says all is stocked when nothing held is low', async () => {
    openScreen({ mode: 'lowStock', held: [rice] });

    expect(screen.getByText(t('filteredPantry.lowStockEmpty'))).toBeTruthy();
  });
});

describe('a row', () => {
  /** Saves the sheet or the form that is open. */
  const save = () =>
    userEvent.setup().press(screen.getByLabelText(t('labels.save')));

  it('opens its detail', async () => {
    openScreen();

    fireEvent.press(screen.getByText('Eggs'));

    expect(
      screen.getByText(standInText('PantryItemDetail', { itemId: 'eggs' })),
    ).toBeVisible();
  });

  it.each<[string, Render, string, string[]]>([
    [
      'what is low',
      { mode: 'lowStock' },
      'Eggs',
      ['consume', 'waste', 'restock', 'edit', 'delete'],
    ],
    [
      'what has expired, and to say it is still good',
      { mode: 'expired' },
      'Salmon',
      ['stillGood', 'consume', 'waste', 'restock', 'edit', 'delete'],
    ],
    ['a guest nothing', { mode: 'expired', role: 'GUEST' }, 'Salmon', []],
  ])('offers the jobs of the pantry’s own rows: %s', (_, at, name, offered) => {
    openScreen(at);

    expect(rowActions(name)).toEqual(offered);
  });

  it.each([
    ['consume', 'Salmon: none left | Used 1 pc · Now under Out of stock'],
    ['waste', 'Salmon: none left | Threw out 1 pc · Now under Out of stock'],
  ])(
    'leaves the list once all of it goes by %s, saying so',
    async (job, said) => {
      const server = openScreen({ mode: 'expired' });

      takeRowAction('Salmon', job);
      await save();
      await server.receives(CreatePantryItemUsageDocument);

      expect(saidRecorded()).toEqual([said]);
      expect(screen.queryByText('Salmon')).not.toBeOnTheScreen();
      expect(screen.getByText(t('filteredPantry.expiredEmpty'))).toBeVisible();
    },
  );

  it('leaves the list when it is deleted, which asks first and says so after', async () => {
    const server = openScreen({
      mode: 'expired',
      server: new EdgeServer().answers(DeletePantryItemDocument, {
        deletePantryItem: {
          __typename: 'DeletePantryItemPayload',
          pantryItem: { id: 'salmon' },
        },
      }),
    });

    takeRowAction('Salmon', 'delete');
    expect(lastAlert()).toMatchObject({
      title: t('labels.deleteNamed', { name: 'Salmon' }),
      body: t('deleteItem.takes'),
    });
    expect(screen.getByText('Salmon')).toBeVisible();
    expect(server.requestsFor(DeletePantryItemDocument)).toEqual([]);

    confirmAlert();
    await server.answered(DeletePantryItemDocument);

    expect(screen.queryByText('Salmon')).not.toBeOnTheScreen();
    expect(saidRecorded()).toEqual(['Deleted Salmon']);
  });

  // The page that holds what put it on the list, so the fix is one press away.
  it.each<[FilteredPantryItemsMode, string, string, () => void]>([
    [
      'expired',
      'Salmon',
      t('filteredPantry.expiredEmpty'),
      () =>
        fireEvent.press(
          screen.getByLabelText(
            t('a11y.clearField', { label: t('labels.expirationDate') }),
          ),
        ),
    ],
    [
      'lowStock',
      'Eggs',
      t('filteredPantry.lowStockEmpty'),
      () => fireEvent.changeText(screen.getByDisplayValue('1'), '0'),
    ],
  ])(
    'leaves the %s list when its edit puts right what it is there for',
    async (mode, name, none, correct) => {
      openScreen({
        mode,
        server: new EdgeServer().answers(UpdatePantryItemDocument, {
          updatePantryItem: null,
        }),
      });
      const said = nextSaid();

      takeRowAction(name, 'edit');
      correct();
      await save();
      await act(() => said);

      expect(saidRecorded()).toEqual([t('itemForm.saved', { name })]);
      expect(screen.queryByText(name)).not.toBeOnTheScreen();
      expect(screen.getByText(none)).toBeVisible();
    },
  );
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
  it('adds what a row is short of to the chosen list as its catalog item, named as the row shows it', async () => {
    const server = openScreen({
      server: addsAll().holds(AddItemToShoppingListDocument),
    });

    fireEvent.press(rowCarts()[0]!);
    await server.receives(AddItemToShoppingListDocument);

    expect(server.requestsFor(AddItemToShoppingListDocument)).toEqual([
      {
        input: {
          shoppingListId: 'list-1',
          items: [
            expect.objectContaining({
              item: { itemId: 'catalog-eggs' },
              quantity: { value: 5, unit: { id: 'unit-pc' } },
            }),
          ],
        },
      },
    ]);
    // Held until the server answers, it is listed as the row names it.
    expect(screen.getByText('on Groceries: Eggs')).toBeVisible();
    const said = nextSaid();
    await server.release(AddItemToShoppingListDocument);
    await act(() => said);
    expect(saidRecorded()).toEqual([
      t('toasts.addedItemsToList', { count: 1, listName: 'Groceries' }),
    ]);
  });

  it.each([
    ['none is chosen', null],
    ['the chosen one is archived', 'list-old'],
    ['the chosen one is completed', 'list-done'],
    ['the chosen one is not on the device', 'list-9'],
  ])('adds to the default list, naming it, when %s', async (_when, chosen) => {
    useStore.setState({ selectedShoppingListId: chosen });
    const list = (id: string, name: string, over: object = {}) =>
      aShoppingList({ id, name, home: FAMILY, ...over });
    const server = openScreen({
      lists: [
        list('list-old', 'Old', { status: 'ARCHIVED' }),
        list('list-done', 'Done', { status: 'COMPLETED' }),
        list('list-1', 'Groceries'),
        list('list-2', 'Weekend', { isDefault: true }),
      ],
    });
    const said = nextSaid();

    fireEvent.press(rowCarts()[0]!);
    await act(() => said);

    expect(server.requestsFor(AddItemToShoppingListDocument)).toEqual([
      { input: expect.objectContaining({ shoppingListId: 'list-2' }) },
    ]);
    expect(saidRecorded()).toEqual([
      t('toasts.addedItemsToList', { count: 1, listName: 'Weekend' }),
    ]);
  });

  it('asks for a list to add to when there is none', async () => {
    const server = openScreen({ lists: [noShoppingLists] });

    fireEvent.press(rowCarts()[0]!);

    expect(
      screen.getByText(tShoppingList('shoppingListPicker.newList')),
    ).toBeVisible();
    expect(server.requestsFor(AddItemToShoppingListDocument)).toEqual([]);
  });

  it.each([
    ['a row', () => rowCarts()[0]!],
    ['all of them', headerCart],
  ])(
    'says the lists are loading when %s is added before they are read',
    (_which, cart) => {
      // The feed has yet to read the person's lists.
      openScreen({ lists: [] });

      fireEvent.press(cart());

      expect(toastService.info).toHaveBeenCalledWith(
        tShoppingList('shoppingListPicker.loadingLists'),
      );
      expect(
        screen.queryByText(tShoppingList('shoppingListPicker.newList')),
      ).toBeNull();
    },
  );

  it('says why when the list refuses the add', async () => {
    const server = openScreen({
      server: new EdgeServer().answers(AddItemToShoppingListDocument, {
        addItemsToShoppingList: {
          __typename: 'ForbiddenError',
          code: 'FORBIDDEN',
          message: 'Not yours',
        },
      }),
    });

    fireEvent.press(rowCarts()[0]!);
    await server.answered(AddItemToShoppingListDocument);

    expect(alertService.alert).toHaveBeenCalledWith(
      t('labels.error'),
      t('errors.codes.forbidden'),
    );
  });

  const takesNothing = (listName: string) =>
    tShoppingList('shoppingListPicker.noAddPermission', { listName });

  it('tells a guest of the chosen list why a row can’t add to it', async () => {
    const server = openScreen({ role: 'GUEST' });
    const [cart] = rowCarts();

    expect(cart).toBeDisabled();
    fireEvent.press(cart!);

    expect(toastService.info).toHaveBeenCalledWith(takesNothing('Groceries'));
    expect(server.requestsFor(AddItemToShoppingListDocument)).toEqual([]);
  });

  it.each([
    ['the chosen list', 'list-1'],
    ['another list', 'list-2'],
  ])(
    'adds from the header to a list the person picks, and says in its row why %s takes nothing',
    async (_which, chosen) => {
      useStore.setState({ selectedShoppingListId: chosen });
      const server = openScreen({
        role: 'GUEST',
        lists: [
          aShoppingList({ id: 'list-1', name: 'Groceries', home: FAMILY }),
          aShoppingList({
            id: 'list-2',
            name: 'Weekend',
            owner: { id: ME, name: 'Sam' },
          }),
        ],
      });

      fireEvent.press(headerCart());
      fireEvent.press(
        screen.getByText(tShoppingList('shoppingListPicker.cantAddHere')),
      );
      expect(server.requestsFor(AddItemToShoppingListDocument)).toEqual([]);

      const said = nextSaid();
      fireEvent.press(screen.getByText('Weekend'));
      await act(() => said);

      expect(server.requestsFor(AddItemToShoppingListDocument)).toEqual([
        { input: expect.objectContaining({ shoppingListId: 'list-2' }) },
      ]);
    },
  );

  it('adds from the header every row the view shows, and no other, in one request, each named as it shows', async () => {
    useStore.setState({ selectedShoppingListId: null });
    // Held: until the server answers, each is listed as its row names it.
    const server = openScreen({
      mode: 'expiring',
      server: addsAll().holds(AddItemToShoppingListDocument),
    });

    fireEvent.press(headerCart());
    fireEvent.press(screen.getByText('Groceries'));
    await server.receives(AddItemToShoppingListDocument);

    expect(server.requestsFor(AddItemToShoppingListDocument)).toEqual([
      {
        input: {
          shoppingListId: 'list-1',
          items: ['catalog-soup', 'catalog-milk', 'catalog-yogurt'].map(
            itemId => expect.objectContaining({ item: { itemId } }),
          ),
        },
      },
    ]);
    for (const name of ['Soup', 'Milk', 'Yogurt']) {
      expect(screen.getByText(`on Groceries: ${name}`)).toBeVisible();
    }
    await server.release(AddItemToShoppingListDocument);
  });

  it('names a new list after the view', async () => {
    openScreen({ mode: 'lowStock' });

    fireEvent.press(headerCart());
    fireEvent.press(
      screen.getByText(tShoppingList('shoppingListPicker.newList')),
    );

    expect(
      screen.getByPlaceholderText(
        tShoppingList('shoppingListPicker.newListNamePlaceholder'),
      ),
    ).toHaveDisplayValue(t('filteredPantry.lowStockTitle'));
  });

  it('asks for a new list name on the field when there is none', async () => {
    openScreen({ mode: 'lowStock' });

    fireEvent.press(headerCart());
    fireEvent.press(
      screen.getByText(tShoppingList('shoppingListPicker.newList')),
    );
    fireEvent.changeText(
      screen.getByPlaceholderText(
        tShoppingList('shoppingListPicker.newListNamePlaceholder'),
      ),
      '   ',
    );
    await userEvent.setup().press(
      screen.getByRole('button', {
        name: tShoppingList('shoppingListPicker.createAndAddIngredients'),
      }),
    );

    expect(screen.getByText(t('errors.listNameEmpty'))).toBeOnTheScreen();
    const name = tShoppingList('shoppingListPicker.newListNamePlaceholder');
    const field = screen.getByLabelText(new RegExp(`^${name}.*Error: `));
    expect(field).toHaveStyle({ borderColor: lightTheme.colors.error });
    expect(jest.mocked(toastService.error)).not.toHaveBeenCalled();
  });

  it('names a new list afresh each time naming opens', async () => {
    openScreen({ mode: 'lowStock' });

    fireEvent.press(headerCart());
    fireEvent.press(
      screen.getByText(tShoppingList('shoppingListPicker.newList')),
    );
    fireEvent.changeText(
      screen.getByPlaceholderText(
        tShoppingList('shoppingListPicker.newListNamePlaceholder'),
      ),
      'Draft',
    );
    fireEvent.press(screen.getByText(t('labels.cancel')));
    fireEvent.press(
      screen.getByText(tShoppingList('shoppingListPicker.newList')),
    );

    expect(
      screen.getByPlaceholderText(
        tShoppingList('shoppingListPicker.newListNamePlaceholder'),
      ),
    ).toHaveDisplayValue(t('filteredPantry.lowStockTitle'));
  });
});
