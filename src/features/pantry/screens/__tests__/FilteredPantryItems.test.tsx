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
import { aShoppingList } from '#/test-utils/builders/shoppingList';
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
}

/** The screen as the pantry opens it, over the home, its pantry and its lists. */
function renderScreen({
  mode,
  role = 'MEMBER',
  server = addsAll(),
  held = EVERY_ROW,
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
        aShoppingList({ id: 'list-1', name: 'Groceries', home: FAMILY }),
        aShoppingList({ id: 'list-2', name: 'Weekend', home: FAMILY }),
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
    .queryAllByLabelText(addLabel())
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
    await server.release(AddItemToShoppingListDocument);
  });

  it('asks which list to add to when none is chosen', async () => {
    useStore.setState({ selectedShoppingListId: null });
    const server = openScreen();

    fireEvent.press(rowCarts()[0]!);
    fireEvent.press(screen.getByText('Weekend'));
    await server.answered(AddItemToShoppingListDocument);

    expect(server.requestsFor(AddItemToShoppingListDocument)).toEqual([
      {
        input: expect.objectContaining({ shoppingListId: 'list-2' }),
      },
    ]);
  });

  it('says so when the list refuses the add', async () => {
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
      t('filteredPantry.addToShoppingFailed'),
    );
  });

  it('is withheld from a guest of the chosen list', async () => {
    openScreen({ role: 'GUEST' });

    expect(screen.queryByLabelText(addLabel())).not.toBeOnTheScreen();
  });

  // Unknown is not a refusal: the cart is what asks which list.
  it('is offered while the chosen list is not on the device', async () => {
    useStore.setState({ selectedShoppingListId: 'list-9' });
    openScreen();

    expect(rowCarts()).toHaveLength(1);
  });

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
