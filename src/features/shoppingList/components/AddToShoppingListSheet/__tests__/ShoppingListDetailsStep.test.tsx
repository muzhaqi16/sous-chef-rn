import React from 'react';
import { TextInput } from 'react-native';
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
import { aShoppingList } from '#/test-utils/builders/shoppingList';
import { withDeadline } from '#/test-utils/cacheWaits';
import { hardwareBack } from '#/test-utils/hardwareBack';
import { inOneBatch } from '#/test-utils/inOneBatch';
import { useStore } from '#store';
import { translateIn } from '#i18n';
import { alertService } from '#services/alertService';
import { ErrorCode, Priority, UnitType } from '#graphql/generated/schemaTypes';
import { catalogTestIDs } from '#features/catalog/testIDs';
import { AddItemToShoppingListDocument } from '#features/shoppingList/graphql/shoppingList.generated';
import { shoppingListTestIDs } from '#features/shoppingList/testIDs';
import {
  CategorySuggestionsDocument,
  SearchBrandsDocument,
} from '#operations/item/item.generated';
import {
  GetUnitBySymbolDocument,
  SearchUnitsDocument,
} from '#operations/item/unit.generated';
import { PIECE_REF } from '#entities/unit/domain/unit';
import { SearchStoresDocument } from '#operations/store/store.generated';
import { Sheet } from '#components/templates/Sheet';
import { ShoppingListDetailsStep } from '../ShoppingListDetailsStep';
import { isRecord } from '#utils/isRecord';

const t = translateIn('shoppingList');
const tCatalog = translateIn('catalog');

const NAME = shoppingListTestIDs.addSheetNameInput;
const QUANTITY = shoppingListTestIDs.addSheetQuantityInput;
const UNIT = shoppingListTestIDs.addSheetUnitPicker;

/** Litres and grams: the units the device holds, as a fresh preload left them. */
const UNITS = [
  { id: 'unit-l', name: 'liter', symbol: 'L', type: UnitType.Volume },
  { id: 'unit-g', name: 'gram', symbol: 'g', type: UnitType.Weight },
].map(unit => ({
  ...unit,
  localizedSymbolForms: { one: unit.symbol, other: unit.symbol },
  localizedNameForms: { one: unit.name, other: `${unit.name}s` },
}));

/** What the pickers find: the units by what was typed, Horizon, and the Corner Shop. */
const catalog = () =>
  new EdgeServer()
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

interface Step {
  server?: EdgeServer;
  /** Whether the person turned prices on; on unless stated. */
  pricesOn?: boolean;
  prefilledItemName?: string;
  onClose?: () => void;
  onSuccess?: () => void;
}

/** The step as the add sheet opens it, on list-1. */
function renderStep({
  server = catalog(),
  pricesOn = true,
  prefilledItemName,
  onClose = jest.fn(),
  onSuccess = jest.fn(),
}: Step = {}) {
  // In its sheet, as the add sheet hosts it: the sheet asks before a close.
  renderOnDevice(
    <Sheet
      visible
      headerFromContent
      onDismiss={() => undefined}
      snapPoints={['90%']}
    >
      <ShoppingListDetailsStep
        shoppingListId="list-1"
        prefilledItemName={prefilledItemName}
        leading="close"
        onClose={onClose}
        onSuccess={onSuccess}
      />
    </Sheet>,
    {
      seed: [
        anAccount({ id: 'u1', readsIn: 'METRIC', pricesOn }),
        aShoppingList({ id: 'list-1' }),
        theReference({ units: UNITS }),
      ],
      link: server.link,
    },
  );
  return server;
}

/** The line an add sent. */
function sentLine(server: EdgeServer) {
  const [variables] = server.requestsFor(AddItemToShoppingListDocument);
  const input: unknown = variables?.input;
  if (!isRecord(input)) throw new Error('nothing was added');
  const line: unknown = Array.isArray(input.items) ? input.items[0] : undefined;
  if (!isRecord(line)) throw new Error('the add held no line');
  return line;
}

/** Add, settled as a press settles: the form validates before it submits. */
const add = () =>
  userEvent
    .setup()
    .press(screen.getByTestId(shoppingListTestIDs.addSheetSubmitButton));

/** Types into a picker's search, waits for its answer, and picks `row`. */
async function pick(
  search: ReturnType<typeof screen.getByTestId>,
  text: string,
  server: EdgeServer,
  document: Parameters<EdgeServer['answered']>[0],
  row: string,
  nth = 1,
) {
  fireEvent.changeText(search, text);
  await server.requested(document, nth);
  await server.answered(document, nth);
  fireEvent.press(screen.getAllByText(row).at(-1) ?? screen.getByText(row));
}

beforeEach(() => {
  jest.clearAllMocks();
});

describe('the details step', () => {
  it('opens on the name searched for, as a plain field', () => {
    renderStep({ prefilledItemName: 'Vanilla ice cream' });

    fireEvent.changeText(screen.getByTestId(NAME), 'Vanilla ice cream bar');

    expect(screen.getByTestId(NAME).props.value).toBe('Vanilla ice cream bar');
    expect(
      screen.queryByTestId(catalogTestIDs.autocompleteSearch(NAME)),
    ).toBeNull();
  });

  it('asks for the name, category, amount and package size, then the rest', () => {
    renderStep();

    const tree = JSON.stringify(screen.toJSON());
    const at = [
      t('labels.itemName'),
      t('labels.category'),
      t('labels.quantity'),
      t('labels.unit'),
      t('labels.netWeight'),
      t('labels.brand'),
      t('labels.notes'),
    ].map(label => tree.indexOf(`"${label}`));
    expect(at).not.toContain(-1);
    expect(at).toEqual([...at].sort((a, b) => a - b));
  });

  it('adds a line with all it was given, and closes', async () => {
    const onSuccess = jest.fn();
    const server = renderStep({ server: addTaken(), onSuccess });

    fireEvent.changeText(screen.getByTestId(NAME), 'Oat milk');
    fireEvent.changeText(screen.getByTestId(QUANTITY), '2');
    fireEvent.changeText(screen.getByTestId(UNIT), 'li');
    await server.requested(SearchUnitsDocument);
    await server.answered(SearchUnitsDocument);
    // The weight unit's picker lists the same search: the unit's own first row.
    fireEvent.press(screen.getByTestId(catalogTestIDs.suggestion(UNIT, 0)));
    await pick(
      screen.getByPlaceholderText(t('shoppingListScreens.brandPlaceholder')),
      'Hor',
      server,
      SearchBrandsDocument,
      'Horizon',
    );
    fireEvent.changeText(screen.getByPlaceholderText('e.g., 500'), '500');
    const [, weightUnitSearch] = screen.getAllByPlaceholderText(
      t('labels.pcsKgEtc'),
    );
    if (!weightUnitSearch) throw new Error('no weight unit search');
    await pick(weightUnitSearch, 'gr', server, SearchUnitsDocument, 'gram', 2);
    fireEvent.changeText(screen.getByPlaceholderText('e.g., 4.99'), '3.50');
    fireEvent.press(screen.getByText(t('shoppingListScreens.priorityHigh')));
    await pick(
      screen.getByPlaceholderText(tCatalog('storePicker.example')),
      'Cor',
      server,
      SearchStoresDocument,
      'Corner Shop',
    );
    fireEvent.changeText(
      screen.getByPlaceholderText('Any special notes...'),
      'the big one',
    );
    fireEvent.changeText(
      screen.getByPlaceholderText(t('labels.eGDairyProduce')),
      'Dairy',
    );
    await add();
    await server.answered(AddItemToShoppingListDocument);

    expect(sentLine(server)).toMatchObject({
      item: { inline: { name: 'Oat milk' } },
      quantity: { value: '2', unit: { id: 'unit-l' } },
      brand: { id: 'brand-horizon' },
      packageSize: { value: 500, unit: { id: 'unit-g' } },
      // Per one of the line's unit, the litre it is added in.
      pricing: {
        unitPrice: {
          money: { amount: '3.5', currencyCode: 'USD' },
          per: { value: 1, unit: { id: 'unit-l' } },
        },
      },
      priority: Priority.High,
      storePrefs: { preferredStoreId: 'store-tj' },
      notes: 'the big one',
      categoryName: 'Dairy',
    });
    expect(onSuccess).toHaveBeenCalledTimes(1);
  });

  it('adds what is in the fields when Save follows the typing at once', async () => {
    const server = renderStep({ server: addTaken() });

    await inOneBatch(() => {
      fireEvent.changeText(screen.getByTestId(NAME), 'Oat milk');
      fireEvent.changeText(screen.getByTestId(QUANTITY), '2');
      fireEvent.press(
        screen.getByTestId(shoppingListTestIDs.addSheetSubmitButton),
      );
    });
    await server.answered(AddItemToShoppingListDocument);

    expect(sentLine(server)).toMatchObject({
      item: { inline: { name: 'Oat milk' } },
      quantity: { value: '2' },
    });
  });

  it('sends a unit typed as the unit it names, by id', async () => {
    const server = renderStep({
      server: addTaken(),
      prefilledItemName: 'Rice',
    });

    fireEvent.changeText(screen.getByTestId(QUANTITY), '500');
    fireEvent.changeText(screen.getByTestId(UNIT), 'grams');
    await add();
    await server.answered(AddItemToShoppingListDocument);

    expect(sentLine(server)).toMatchObject({
      quantity: { value: '500', unit: { id: 'unit-g' } },
      unitLabel: 'grams',
    });
  });

  // The API refuses a unit by a word no unit has: the line keeps the word.
  it('counts a unit word no unit has in pieces, under the word', async () => {
    const server = renderStep({
      server: addTaken().answers(GetUnitBySymbolDocument, {
        unitBySymbol: null,
      }),
      prefilledItemName: 'Cilantro',
    });

    fireEvent.changeText(screen.getByTestId(QUANTITY), '2');
    fireEvent.changeText(screen.getByTestId(UNIT), 'bunches');
    await add();
    await server.answered(AddItemToShoppingListDocument);

    expect(sentLine(server)).toMatchObject({
      quantity: { value: '2', unit: PIECE_REF },
      unitLabel: 'bunches',
    });
  });

  it('sends a brand typed rather than picked by its name', async () => {
    const server = renderStep({
      server: addTaken(),
      prefilledItemName: 'Oats',
    });

    fireEvent.changeText(
      screen.getByPlaceholderText(t('shoppingListScreens.brandPlaceholder')),
      ' Quaker ',
    );
    await add();
    await server.answered(AddItemToShoppingListDocument);

    expect(sentLine(server)).toMatchObject({ brand: { name: 'Quaker' } });
  });

  // The switch is the account's, so another device can turn it off mid-form.
  it('asks for no price, and sends none typed, once prices are off', async () => {
    const server = renderStep({
      server: addTaken(),
      prefilledItemName: 'Bananas',
    });
    fireEvent.changeText(screen.getByPlaceholderText('e.g., 4.99'), '3.50');

    await act(async () => {
      useStore.setState({ isBudgetAndPricesEnabled: false });
    });

    expect(
      screen.queryByText(t('shoppingListScreens.estimatedPrice')),
    ).not.toBeOnTheScreen();
    await add();
    await server.answered(AddItemToShoppingListDocument);

    expect(sentLine(server)).not.toHaveProperty('pricing');
  });

  it('stays open with what was typed when the add is refused', async () => {
    const onSuccess = jest.fn();
    const server = renderStep({
      server: catalog().answers(AddItemToShoppingListDocument, {
        addItemsToShoppingList: {
          __typename: 'ForbiddenError',
          code: ErrorCode.Forbidden,
          message: 'No',
        },
      }),
      onSuccess,
      prefilledItemName: 'Bananas',
    });

    await add();
    await server.answered(AddItemToShoppingListDocument);

    expect(onSuccess).not.toHaveBeenCalled();
    expect(screen.getByTestId(NAME).props.value).toBe('Bananas');
  });
});

describe('the return key', () => {
  /**
   * The input a focus call was made on (the spy's `this`), by what tells the
   * inputs apart: a failed match prints these, never the whole input.
   */
  const fieldOf = (input: unknown) => {
    const props: unknown = isRecord(input) ? input.props : undefined;
    return isRecord(props)
      ? { testID: props.testID, placeholder: props.placeholder }
      : null;
  };

  /** Presses return on `field`, resolved once another input takes focus. */
  const pressReturn = (field: ReturnType<typeof screen.getByTestId>) => {
    const focus = jest.spyOn(TextInput.prototype, 'focus');
    const focused = withDeadline(
      done => {
        focus.mockImplementation(() => done());
        return () => undefined;
      },
      () => 'nothing took focus',
    );
    fireEvent(field, 'submitEditing');
    return focused.then(() => fieldOf(focus.mock.contexts.at(-1)));
  };

  it('moves through the typed fields in order', async () => {
    renderStep();

    await expect(pressReturn(screen.getByTestId(NAME))).resolves.toMatchObject({
      testID: QUANTITY,
    });
    await expect(
      pressReturn(screen.getByTestId(QUANTITY)),
    ).resolves.toMatchObject({ placeholder: 'e.g., 500' });
    await expect(
      pressReturn(screen.getByPlaceholderText('e.g., 500')),
    ).resolves.toMatchObject({ placeholder: 'e.g., 4.99' });
    await expect(
      pressReturn(screen.getByPlaceholderText('e.g., 4.99')),
    ).resolves.toMatchObject({ placeholder: 'Any special notes...' });
  });

  it('skips the price on the way to Notes with prices turned off', async () => {
    renderStep({ pricesOn: false });

    await expect(
      pressReturn(screen.getByPlaceholderText('e.g., 500')),
    ).resolves.toMatchObject({ placeholder: 'Any special notes...' });
  });

  it('focuses the name when an add fails on it', async () => {
    const focus = jest.spyOn(TextInput.prototype, 'focus');
    const server = renderStep({ server: addTaken() });

    await add();

    expect(server.requestsFor(AddItemToShoppingListDocument)).toEqual([]);
    expect(focus.mock.contexts.map(fieldOf)).toContainEqual(
      expect.objectContaining({ testID: NAME }),
    );
  });
});

describe('Cancel', () => {
  it('closes an untouched form at once', () => {
    const onClose = jest.fn();
    renderStep({ onClose, prefilledItemName: 'Bananas' });

    fireEvent.press(
      screen.getByTestId(shoppingListTestIDs.addSheetCancelButton),
    );

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(alertService.alert).not.toHaveBeenCalled();
  });

  it('asks before dropping what was typed', async () => {
    const onClose = jest.fn();
    renderStep({ onClose });

    await userEvent.setup().type(screen.getByTestId(NAME), 'Bananas');
    fireEvent.press(
      screen.getByTestId(shoppingListTestIDs.addSheetCancelButton),
    );

    expect(onClose).not.toHaveBeenCalled();
    expect(alertService.alert).toHaveBeenCalledWith(
      t('confirmations.discardChangesTitle'),
      t('confirmations.discardChanges'),
      expect.any(Array),
    );
  });

  it("asks on Android's Back too while input would be lost", async () => {
    const back = hardwareBack();
    renderStep();

    await userEvent.setup().type(screen.getByTestId(NAME), 'Bananas');

    expect(back.press()).toBe(true);
    expect(alertService.alert).toHaveBeenCalledWith(
      t('confirmations.discardChangesTitle'),
      t('confirmations.discardChanges'),
      expect.any(Array),
    );
  });
});

afterEach(() => {
  jest.restoreAllMocks();
});
