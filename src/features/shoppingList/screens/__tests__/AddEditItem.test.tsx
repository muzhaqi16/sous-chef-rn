import React from 'react';
import {
  act,
  fireEvent,
  screen,
  userEvent,
} from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import { theReference } from '#/test-utils/builders/reference';
import {
  EdgeServer,
  renderOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { reachRead, reachReads } from '#/test-utils/builders/feed';
import { aListLine, aShoppingList } from '#/test-utils/builders/shoppingList';
import { useStore } from '#store';
import { t } from '#i18n';
import { alertService } from '#services/alertService';
import { getDeviceDecimalSeparator } from '#utils/deviceLocale';
import { ErrorCode, Priority, UnitType } from '#graphql/generated/schemaTypes';
import { catalogTestIDs } from '#features/catalog/testIDs';
import {
  AddItemToShoppingListDocument,
  UpdateShoppingListItemDocument,
} from '#features/shoppingList/graphql/shoppingList.generated';
import { shoppingListTestIDs } from '#features/shoppingList/testIDs';
import {
  SHOPPING_ITEM_DEFAULTS,
  shoppingItemSchema,
  type ShoppingItemFormData,
} from '#features/shoppingList/hooks/shoppingItemFormConfig';
import {
  CategorySuggestionsDocument,
  ItemSuggestionsDocument,
  SearchBrandsDocument,
} from '#operations/item/item.generated';
import { SearchUnitsDocument } from '#operations/item/unit.generated';
import { SearchStoresDocument } from '#operations/store/store.generated';
import { AddEditItem } from '../AddEditItem';
import { isRecord } from '#utils/isRecord';
import { messagesFor, notShown } from '#/test-utils/schemaMessages';

jest.mock('#hooks/navigation/useAppNavigation');
// The keypad's decimal separator is the device's.
jest.mock('#utils/deviceLocale', () => ({
  ...jest.requireActual('#utils/deviceLocale'),
  getDeviceDecimalSeparator: jest.fn(() => '.'),
}));

const mockNav = jest
  .requireMock('#hooks/navigation/useAppNavigation')
  .useAppNavigation();

const ADD = shoppingListTestIDs.addItemForm;
const EDIT = shoppingListTestIDs.editItemForm;

/** Litres and grams: the units the device holds, as a fresh preload left them. */
const UNITS = [
  { id: 'unit-l', name: 'liter', symbol: 'L', type: UnitType.Volume },
  { id: 'unit-g', name: 'gram', symbol: 'g', type: UnitType.Weight },
].map(unit => ({
  ...unit,
  localizedSymbolForms: { one: unit.symbol, other: unit.symbol },
  localizedNameForms: { one: unit.name, other: `${unit.name}s` },
}));

/** One litre of milk, at version 4. */
const MILK = aListLine({
  id: 'item1',
  name: 'Milk',
  quantity: 1,
  unitName: 'L',
  version: 4,
});

/**
 * What the pickers find: no catalog item, the units by what was typed,
 * Horizon, and the Corner Shop.
 */
const catalog = () =>
  new EdgeServer()
    .answers(ItemSuggestionsDocument, {
      itemSuggestions: [],
    })
    .answersFrom(SearchUnitsDocument, variables => {
      const query: unknown = variables.query;
      return {
        searchUnits: UNITS.filter(
          unit => typeof query === 'string' && unit.name.startsWith(query),
        ),
      };
    })
    .answers(SearchBrandsDocument, {
      brandsConnection: {
        edges: [{ node: { id: 'brand-horizon', name: 'Horizon' } }],
      },
    })
    .answers(SearchStoresDocument, {
      storesConnection: {
        edges: [{ node: { id: 'store-tj', name: 'Corner Shop' } }],
      },
    })
    .answers(CategorySuggestionsDocument, {
      categorySuggestions: [],
    });

/** The queue takes an add: it answers with its payload null. */
const addTaken = () =>
  catalog().answers(AddItemToShoppingListDocument, {
    addItemsToShoppingList: null,
  });

interface Open {
  server?: EdgeServer;
  /** The line an edit opens, which the device holds; none opens the add form. */
  line?: typeof MILK;
  /** The line an edit opens, which the device does not hold. */
  lineId?: string;
  initialItemName?: string;
  /** The person's change feed runs against the server. */
  feed?: boolean;
}

/** The form as the list opens it, its user's settings held. */
function renderForm({
  server = catalog(),
  line,
  lineId = line?.id,
  initialItemName,
  feed = false,
}: Open = {}) {
  renderOnDevice(
    <AddEditItem
      route={{
        params: lineId
          ? { listId: 'sl1', itemId: lineId, initialItemName }
          : { listId: 'sl1', initialItemName },
      }}
    />,
    {
      seed: [
        anAccount({ id: 'u1', readsIn: 'METRIC', pricesOn: true }),
        aShoppingList({ id: 'sl1', lines: line ? [line] : [] }),
        theReference({ units: UNITS }),
      ],
      link: server.link,
      feed,
    },
  );
  return server;
}

/** Types into a picker's search, waits for its answer, and presses its first row. */
async function pick(
  server: EdgeServer,
  fieldTestID: string,
  search: string,
  document: Parameters<EdgeServer['answered']>[0],
  nth = 1,
) {
  fireEvent.changeText(screen.getByTestId(fieldTestID), search);
  await server.requested(document, nth);
  await server.answered(document, nth);
  fireEvent.press(
    screen.getByTestId(catalogTestIDs.suggestion(fieldTestID, 0)),
  );
}

/** Save, settled as a press settles: the form validates before it submits. */
const save = (ids: typeof ADD) =>
  userEvent.setup().press(screen.getByTestId(ids.submitButton));

/** The line an add sent. */
function sentLine(server: EdgeServer) {
  const [variables] = server.requestsFor(AddItemToShoppingListDocument);
  const input: unknown = variables?.input;
  if (!isRecord(input)) throw new Error('nothing was added');
  const line: unknown = Array.isArray(input.items) ? input.items[0] : undefined;
  if (!isRecord(line)) throw new Error('the add held no line');
  return line;
}

/** Presses `label` on the last alert raised, as the person answers it. */
async function answerAlert(label: string) {
  const [, , buttons] = jest.mocked(alertService.alert).mock.calls.at(-1) ?? [];
  const onPress = buttons?.find(candidate => candidate.text === label)?.onPress;
  if (!onPress) throw new Error(`no ${label} on the last alert`);
  await act(async () => {
    onPress();
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(getDeviceDecimalSeparator).mockReturnValue('.');
  useStore.setState({
    isOnline: true,
    apiReachable: true,
  });
});

describe('an edit', () => {
  it('opens on the line, and saves only what changed, at its version', async () => {
    const server = renderForm({
      server: catalog().holds(UpdateShoppingListItemDocument),
      line: MILK,
    });

    expect(screen.getByTestId(EDIT.nameInput)).toHaveDisplayValue('Milk');
    // A line's name is renamed, not looked up in the catalog.
    expect(
      screen.queryByTestId(catalogTestIDs.autocompleteSearch(EDIT.nameInput)),
    ).not.toBeOnTheScreen();
    fireEvent.changeText(screen.getByTestId(EDIT.nameInput), 'Oat milk');
    await save(EDIT);
    await server.requested(UpdateShoppingListItemDocument);

    expect(server.requestsFor(UpdateShoppingListItemDocument)).toEqual([
      {
        input: {
          id: 'item1',
          version: 4,
          itemName: 'Oat milk',
        },
      },
    ]);
  });

  it('leaves an unchanged line without writing it', async () => {
    const server = renderForm({ line: MILK });

    await save(EDIT);

    expect(mockNav.goBack).toHaveBeenCalled();
    expect(server.requestsFor(UpdateShoppingListItemDocument)).toEqual([]);
  });

  it('leaves once the edit is applied', async () => {
    const server = renderForm({
      server: catalog().answers(UpdateShoppingListItemDocument, {
        updateShoppingListItem: {
          __typename: 'UpdateShoppingListItemPayload',
          shoppingListItem: { id: 'item1', version: 5, itemName: 'Oat milk' },
        },
      }),
      line: MILK,
    });

    fireEvent.changeText(screen.getByTestId(EDIT.nameInput), 'Oat milk');
    await save(EDIT);
    await server.answered(UpdateShoppingListItemDocument);

    expect(mockNav.goBack).toHaveBeenCalledTimes(1);
  });

  // The refusal re-reads the line: what was typed must survive it.
  it('stays on a refusal, keeping what was typed', async () => {
    const server = renderForm({
      server: catalog().answers(UpdateShoppingListItemDocument, {
        updateShoppingListItem: {
          __typename: 'ForbiddenError',
          code: ErrorCode.Forbidden,
          message: 'No item',
        },
      }),
      line: MILK,
    });

    fireEvent.changeText(screen.getByTestId(EDIT.nameInput), 'Oat milk');
    await save(EDIT);
    await server.answered(UpdateShoppingListItemDocument);

    expect(alertService.alert).toHaveBeenCalledTimes(1);
    expect(mockNav.goBack).not.toHaveBeenCalled();
    expect(screen.getByTestId(EDIT.nameInput)).toHaveDisplayValue('Oat milk');
  });

  it('offers Refresh on a version conflict, which leaves the form', async () => {
    const server = renderForm({
      server: catalog().answers(UpdateShoppingListItemDocument, {
        updateShoppingListItem: {
          __typename: 'ConflictError',
          code: ErrorCode.VersionConflict,
          message: 'Stale version',
        },
      }),
      line: MILK,
    });

    fireEvent.changeText(screen.getByTestId(EDIT.nameInput), 'Oat milk');
    await save(EDIT);
    await server.answered(UpdateShoppingListItemDocument);
    await answerAlert(t('labels.refresh'));

    expect(mockNav.goBack).toHaveBeenCalledTimes(1);
  });

  it('offers no Save for a line it does not hold offline, and asks nothing on a retry', async () => {
    useStore.setState({ apiReachable: false });
    const server = renderForm({ lineId: 'item1', feed: true });
    await act(() => Promise.resolve());

    expect(screen.queryByTestId(EDIT.submitButton)).not.toBeOnTheScreen();
    expect(screen.getByTestId('state-offline')).toBeTruthy();
    fireEvent.press(screen.getByText(t('labels.tryAgain')));

    expect(reachReads(server)).toEqual([]);
  });

  it('offers no Save for a line it does not hold, and asks the feed again on a retry', async () => {
    const server = renderForm({ lineId: 'item1', feed: true });
    await reachRead(server);

    expect(screen.queryByTestId(EDIT.submitButton)).not.toBeOnTheScreen();
    fireEvent.press(screen.getByText(t('labels.tryAgain')));

    await reachRead(server, 2);
    expect(reachReads(server)).toHaveLength(2);
  });

  // Held from the list, the line seeds the form before the handed name could.
  it('never takes a name handed to an add', () => {
    renderForm({ line: MILK, initialItemName: 'Eggs' });

    expect(screen.getByTestId(EDIT.nameInput)).toHaveDisplayValue('Milk');
  });
});

describe('an add', () => {
  it('opens on the name it was handed', () => {
    renderForm({ initialItemName: 'Eggs' });

    expect(screen.getByTestId(ADD.nameInput)).toHaveDisplayValue('Eggs');
  });

  it('sends a typed line with all it was given, and leaves', async () => {
    const server = renderForm({ server: addTaken() });

    fireEvent.changeText(screen.getByTestId(ADD.nameInput), 'Oat milk');
    fireEvent.changeText(screen.getByTestId(ADD.quantityInput), '2');
    await pick(server, ADD.unitPicker, 'li', SearchUnitsDocument);
    await pick(server, ADD.brandInput, 'Hor', SearchBrandsDocument);
    fireEvent.changeText(screen.getByTestId(ADD.netWeightInput), '500');
    await pick(server, ADD.netWeightUnitPicker, 'gr', SearchUnitsDocument, 2);
    fireEvent.changeText(screen.getByTestId(ADD.priceInput), '3.50');
    fireEvent.press(screen.getByText(t('shoppingListScreens.priorityHigh')));
    fireEvent.changeText(
      screen.getByPlaceholderText(t('shoppingListScreens.storePlaceholder')),
      'Cor',
    );
    await server.requested(SearchStoresDocument);
    await server.answered(SearchStoresDocument);
    fireEvent.press(screen.getByText('Corner Shop'));
    fireEvent.changeText(
      screen.getByPlaceholderText(t('shoppingListScreens.notesPlaceholder')),
      'the big one',
    );
    await save(ADD);
    await server.answered(AddItemToShoppingListDocument);

    expect(sentLine(server)).toMatchObject({
      item: { inline: { name: 'Oat milk' } },
      quantity: { value: '2', unit: { id: 'unit-l' } },
      brand: { id: 'brand-horizon' },
      packageSize: { value: 500, unit: { id: 'unit-g' } },
      // Per one of the line's unit, the litre it is added in.
      pricing: {
        estimatedPrice: {
          money: { amount: 3.5, currencyCode: 'USD' },
          per: { value: 1, unit: { id: 'unit-l' } },
        },
      },
      priority: Priority.High,
      storePrefs: { preferredStoreId: 'store-tj' },
      notes: 'the big one',
    });
    expect(mockNav.goBack).toHaveBeenCalledTimes(1);
  });

  it('takes a catalog item’s name, unit and category', async () => {
    const server = renderForm({
      server: addTaken().answers(ItemSuggestionsDocument, {
        itemSuggestions: [
          {
            id: 'item-milk',
            name: 'Whole milk',
            defaultUnit: {
              id: 'unit-l',
              name: 'liter',
              symbol: 'L',
              localizedSymbol: 'L',
              localizedSymbolForms: { one: 'L', other: 'L' },
            },
            category: { id: 'cat-dairy', name: 'Dairy' },
          },
        ],
      }),
    });

    await pick(server, ADD.nameInput, 'Whole', ItemSuggestionsDocument);
    expect(screen.getByTestId(ADD.nameInput)).toHaveDisplayValue('Whole milk');
    expect(screen.getByTestId(ADD.unitPicker)).toHaveDisplayValue('L');
    expect(
      screen.getByPlaceholderText(t('labels.eGDairyProduce')),
    ).toHaveDisplayValue('Dairy');
    await save(ADD);
    await server.answered(AddItemToShoppingListDocument);

    expect(sentLine(server)).toMatchObject({
      quantity: { value: '1', unit: { id: 'unit-l' } },
      categoryName: 'Dairy',
    });
  });

  it('sends a comma device’s quantity as the API reads it', async () => {
    jest.mocked(getDeviceDecimalSeparator).mockReturnValue(',');
    const server = renderForm({ server: addTaken() });

    fireEvent.changeText(screen.getByTestId(ADD.nameInput), 'Flour');
    fireEvent.changeText(screen.getByTestId(ADD.quantityInput), '2,5');
    await save(ADD);
    await server.answered(AddItemToShoppingListDocument);

    // A figure naming no unit is in pieces.
    expect(sentLine(server)).toMatchObject({
      quantity: { value: '2.5', unit: { name: 'piece' } },
    });
  });

  // A price is per one of the line's unit, so a priced line names one.
  it('adds a priced line that names no unit in pieces, its price per piece', async () => {
    const server = renderForm({ server: addTaken() });

    fireEvent.changeText(screen.getByTestId(ADD.nameInput), 'Flour');
    fireEvent.changeText(screen.getByTestId(ADD.priceInput), '3.50');
    await save(ADD);
    await server.answered(AddItemToShoppingListDocument);

    expect(sentLine(server)).toMatchObject({
      quantity: { unit: { name: 'piece' } },
      pricing: {
        estimatedPrice: {
          money: { amount: 3.5, currencyCode: 'USD' },
          per: { value: 1, unit: { name: 'piece' } },
        },
      },
    });
  });

  it('asks for no price, and sends none, with prices turned off', async () => {
    const server = addTaken();
    renderOnDevice(<AddEditItem route={{ params: { listId: 'sl1' } }} />, {
      seed: [
        anAccount({ id: 'u1', readsIn: 'METRIC', pricesOn: false }),
        aShoppingList({ id: 'sl1' }),
        theReference({ units: UNITS }),
      ],
      link: server.link,
    });

    expect(screen.queryByTestId(ADD.priceInput)).not.toBeOnTheScreen();
    fireEvent.changeText(screen.getByTestId(ADD.nameInput), 'Flour');
    await save(ADD);
    await server.answered(AddItemToShoppingListDocument);

    expect(sentLine(server)).not.toHaveProperty('pricing');
  });

  it('reports a missing name and quantity on their fields', async () => {
    const server = renderForm({ server: addTaken() });

    fireEvent.changeText(screen.getByTestId(ADD.quantityInput), '');
    await save(ADD);

    expect(screen.getByText(t('errors.itemNameRequired'))).toBeTruthy();
    expect(
      screen.getByText(t('shoppingListScreens.pleaseEnterQuantity')),
    ).toBeTruthy();
    expect(server.requestsFor(AddItemToShoppingListDocument)).toEqual([]);
  });

  it('reports a weight with no unit on the unit', async () => {
    renderForm();

    fireEvent.changeText(screen.getByTestId(ADD.nameInput), 'Flour');
    fireEvent.changeText(screen.getByTestId(ADD.netWeightInput), '500');
    await save(ADD);

    expect(
      screen.getByText(t('labels.pleaseSelectAUnitForTheNetWeight')),
    ).toBeTruthy();
  });

  it('reports a weight unit with no weight on the weight', async () => {
    const server = renderForm();

    fireEvent.changeText(screen.getByTestId(ADD.nameInput), 'Flour');
    await pick(server, ADD.netWeightUnitPicker, 'gr', SearchUnitsDocument);
    await save(ADD);

    expect(screen.getByText(t('errors.field.netWeight'))).toBeTruthy();
  });

  it('stays on a refusal, saying so once', async () => {
    const server = renderForm({
      server: catalog().answers(AddItemToShoppingListDocument, {
        addItemsToShoppingList: {
          __typename: 'ForbiddenError',
          code: ErrorCode.Forbidden,
          message: 'No item',
        },
      }),
    });

    fireEvent.changeText(screen.getByTestId(ADD.nameInput), 'Flour');
    await save(ADD);
    await server.answered(AddItemToShoppingListDocument);

    expect(alertService.alert).toHaveBeenCalledTimes(1);
    expect(mockNav.goBack).not.toHaveBeenCalled();
  });

  it('cannot be saved again while it is saving', async () => {
    const server = renderForm({
      server: catalog().holds(AddItemToShoppingListDocument),
    });

    fireEvent.changeText(screen.getByTestId(ADD.nameInput), 'Flour');
    await save(ADD);
    await server.requested(AddItemToShoppingListDocument);

    expect(screen.getByTestId(ADD.submitButton)).toBeDisabled();
  });

  it('closes without adding', () => {
    renderForm();

    const [close] = screen.getAllByLabelText(t('labels.close'));
    if (!close) throw new Error('no Close');
    fireEvent.press(close);

    expect(mockNav.goBack).toHaveBeenCalled();
  });
});

describe('each entry the schema refuses', () => {
  const CASES: [
    string,
    Partial<ShoppingItemFormData>,
    (server: EdgeServer) => Promise<void> | void,
  ][] = [
    [
      'no name, and the quantity cleared',
      { quantityInput: '' },
      () => {
        fireEvent.changeText(screen.getByTestId(ADD.quantityInput), '');
      },
    ],
    [
      'a weight unit picked with no weight',
      { itemName: 'Milk', netWeightUnit: 'g', netWeightUnitId: 'unit-g' },
      async server => {
        fireEvent.changeText(screen.getByTestId(ADD.nameInput), 'Milk');
        await pick(server, ADD.netWeightUnitPicker, 'gr', SearchUnitsDocument);
      },
    ],
    [
      'a weight with no unit',
      { itemName: 'Milk', netWeight: '500' },
      () => {
        fireEvent.changeText(screen.getByTestId(ADD.nameInput), 'Milk');
        fireEvent.changeText(screen.getByTestId(ADD.netWeightInput), '500');
      },
    ],
    [
      'a price that is no amount',
      { itemName: 'Milk', estimatedPrice: 'abc' },
      () => {
        fireEvent.changeText(screen.getByTestId(ADD.nameInput), 'Milk');
        fireEvent.changeText(screen.getByTestId(ADD.priceInput), 'abc');
      },
    ],
  ];

  it.each(CASES)(
    'shows every message the schema reports: %s',
    async (_entry, entered, enter) => {
      const messages = await messagesFor(shoppingItemSchema, {
        ...SHOPPING_ITEM_DEFAULTS,
        ...entered,
      });
      expect(messages).not.toEqual([]);
      const server = renderForm();

      await enter(server);
      await save(ADD);

      expect(notShown(messages)).toEqual([]);
    },
  );
});
