import React from 'react';
import { TextInput } from 'react-native';

import {
  act,
  fireEvent,
  screen,
  userEvent,
  waitFor,
} from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import { aPantry } from '#/test-utils/builders/pantry';
import type { Seed } from '#/test-utils/builders/seed';
import { aDeviceProfile } from '#/test-utils/builders/deviceProfile';
import { theReference } from '#/test-utils/builders/reference';
import {
  EdgeServer,
  renderOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { useStore } from '#store';
import { translateIn } from '#i18n';
import { requirePlatform } from '#platform/install';
import {
  StorageState,
  StorageType,
  UnitType,
} from '#graphql/generated/schemaTypes';
import { alertService } from '#services/alertService';
import { CreatePantryItemDocument } from '#features/pantry/graphql/pantry.generated';
import {
  GetUnitBySymbolDocument,
  SearchUnitsDocument,
} from '#operations/item/unit.generated';
import { pantryTestIDs } from '#features/pantry/testIDs';
import type { StorageLocationOption } from '#features/catalog/hooks/useStorageLocationAutocomplete';
import { AUTOCOMPLETE_QUIET_MS } from '#features/catalog/hooks/useAutocompleteSearch';
import { Sheet } from '#components/templates/Sheet';
import type { AddPantryItemFormData } from '#features/pantry/types';
import { focusedInputs } from '#/test-utils/focusedInputs';
import { messagesFor, notShown } from '#/test-utils/schemaMessages';
import { AddDetailsSheet } from '../AddDetailsSheet';
import {
  addPantryItemDefaults,
  addPantryItemSchema,
} from '#features/pantry/utils/addPantryItemFormConfig';

const t = translateIn('pantry');

type Props = React.ComponentProps<typeof AddDetailsSheet>;

const unit = (id: string, name: string, symbol: string, type: UnitType) => ({
  id,
  name,
  symbol,
  type,
  localizedSymbolForms: { one: symbol, other: symbol },
  localizedNameForms: { one: name, other: name },
});

/** What the unit search finds: cans and packs to count by, ounces to size them. */
const SEARCHED = [
  unit('can', 'can', 'can', UnitType.Count),
  unit('pack', 'pack', 'pack', UnitType.Count),
  unit('oz', 'ounce', 'oz', UnitType.Weight),
];

const location = (
  id: string,
  name: string,
  temperature: StorageState | null,
): StorageLocationOption => ({
  id,
  name,
  type: StorageType.Cabinet,
  isDefault: false,
  storageState: temperature,
});
const LOCATIONS = [
  location('loc-freezer', 'Chest freezer', StorageState.Frozen),
  location('loc-shelf', 'Garage shelf', StorageState.None),
];

let server = new EdgeServer();

const onClose = jest.fn();
const onSuccess = jest.fn();

function renderSheet(over: Partial<Props> = {}, seed: Seed[] = []) {
  server.answersFrom(SearchUnitsDocument, ({ query }) => ({
    searchUnits: SEARCHED.filter(
      searched => typeof query === 'string' && searched.name.startsWith(query),
    ).map(({ id }) => ({ id })),
  }));
  // In its sheet, as the add sheet hosts it: the sheet asks before a close.
  return renderOnDevice(
    <Sheet
      visible
      headerFromContent
      onDismiss={() => undefined}
      snapPoints={['90%']}
    >
      <AddDetailsSheet
        pantryId="pantry-1"
        storageLocations={LOCATIONS}
        leading="close"
        onClose={onClose}
        onSuccess={onSuccess}
        {...over}
      />
    </Sheet>,
    {
      seed: [
        aPantry({ id: 'pantry-1' }),
        theReference({ units: SEARCHED }),
        ...seed,
      ],
      link: server.link,
    },
  );
}

/** The add the server was sent, held unanswered. */
async function sentAdd() {
  await server.receives(CreatePantryItemDocument);
  return server.requestsFor(CreatePantryItemDocument)[0];
}

const tab = (title: string) => screen.getByRole('tab', { name: title });
const submit = () =>
  userEvent
    .setup()
    .press(screen.getByTestId(pantryTestIDs.addDetailsSubmitButton));

let searches = 0;

/** Types a unit into a unit field and picks it from the search. */
async function pickUnit(fieldTestID: string, typed: string, name: string) {
  searches += 1;
  fireEvent.changeText(screen.getByTestId(fieldTestID), typed);
  await act(() => jest.advanceTimersByTimeAsync(AUTOCOMPLETE_QUIET_MS));
  // Outside `act`: the debounced term sends its search once `act` lets go.
  await server.requested(SearchUnitsDocument, searches);
  await server.answered(SearchUnitsDocument, searches);
  // Through `userEvent`, whose act settles the validation the pick starts.
  await userEvent.setup().press(screen.getByText(name));
}

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  server = new EdgeServer().holds(CreatePantryItemDocument);
  searches = 0;
  useStore.setState({
    isOnline: true,
    apiReachable: true,
  });
});

afterEach(() => {
  jest.useRealTimers();
});

describe('the sheet', () => {
  it('starts on the main page of four', () => {
    renderSheet();

    expect(screen.getByText(t('addToPantry.addItemDetails'))).toBeTruthy();
    expect(
      tab(t('addToPantry.pageMain')).props.accessibilityState,
    ).toMatchObject({ selected: true });
    for (const title of [
      t('labels.details'),
      t('labels.storage'),
      t('addToPantry.pageStock'),
    ]) {
      expect(tab(title)).toBeTruthy();
    }
  });

  it('moves to a page from its tab', () => {
    renderSheet();

    fireEvent.press(tab(t('labels.storage')));

    expect(tab(t('labels.storage')).props.accessibilityState).toMatchObject({
      selected: true,
    });
  });

  it('carries in the name that was searched for', () => {
    renderSheet({ prefilledItemName: 'Olive Oil' });

    expect(
      screen.getByTestId(pantryTestIDs.addDetailsNameInput),
    ).toHaveDisplayValue('Olive Oil');
  });
});

describe('the return key', () => {
  /**
   * Presses return on `field`, resolved once another input takes focus:
   * react-hook-form's `setFocus` focuses on a timer of its own.
   */
  const pressReturn = async (field: ReturnType<typeof screen.getByTestId>) => {
    const focus = jest
      .spyOn(TextInput.prototype, 'focus')
      .mockImplementation(() => undefined);
    const before = focus.mock.calls.length;
    fireEvent(field, 'submitEditing');
    await waitFor(() =>
      expect(focus.mock.calls.length).toBeGreaterThan(before),
    );
    return focusedInputs().at(-1);
  };

  it('moves from Item Name to Brand, then to Category', async () => {
    renderSheet();

    await expect(
      pressReturn(screen.getByTestId(pantryTestIDs.addDetailsNameInput)),
    ).resolves.toMatchObject({
      placeholder: t('addToPantry.brandPlaceholder'),
    });
    await expect(
      pressReturn(
        screen.getByPlaceholderText(t('addToPantry.brandPlaceholder')),
      ),
    ).resolves.toMatchObject({ placeholder: t('labels.eGDairyProduce') });
  });
});

describe('adding', () => {
  it('focuses Item Name when the add is refused for it', async () => {
    renderSheet();

    await submit();

    expect(focusedInputs()).toContainEqual(
      expect.objectContaining({ testID: pantryTestIDs.addDetailsNameInput }),
    );
  });

  it('refuses an unnamed item on its field, from any page, and says so aloud', async () => {
    const announce = jest.spyOn(requirePlatform('screenReader'), 'announce');
    renderSheet();
    fireEvent.press(tab(t('addToPantry.pageStock')));

    await submit();

    expect(screen.getByText(t('errors.itemNameRequired'))).toBeTruthy();
    expect(
      tab(t('addToPantry.pageMain')).props.accessibilityState,
    ).toMatchObject({ selected: true });
    expect(announce).toHaveBeenCalledWith(t('errors.itemNameRequired'));
    expect(server.requestsFor(CreatePantryItemDocument)).toEqual([]);
    announce.mockRestore();
  });

  it('says it is adding while the item is created, and reports success once it lands', async () => {
    server.answers(CreatePantryItemDocument, {
      createPantryItem: {
        __typename: 'CreatePantryItemPayload',
        pantryItem: { id: 'stack-1' },
      },
    });
    renderSheet({ prefilledItemName: 'Olive Oil' });

    await submit();
    const sent = await sentAdd();

    expect(
      screen.getByTestId(pantryTestIDs.addDetailsSubmitButton),
    ).toBeDisabled();
    expect(sent).toMatchObject({
      input: { item: { inline: { name: 'Olive Oil' } } },
    });

    await server.release(CreatePantryItemDocument);
    expect(onSuccess).toHaveBeenCalledTimes(1);
  });
});

describe('without an account', () => {
  it('asks for a category the phone knows, on its field, then adds', async () => {
    renderSheet({ prefilledItemName: 'Oats' }, [
      aDeviceProfile(),
      theReference({
        units: SEARCHED,
        categories: [{ id: 'cat-1', name: 'Breakfast', type: 'GENERAL' }],
      }),
    ]);
    const category = () =>
      screen.getByPlaceholderText(t('labels.eGDairyProduce'));
    fireEvent.changeText(category(), 'Zzfood');

    await submit();

    expect(screen.getByText(t('errors.unknownCategory'))).toBeTruthy();

    fireEvent.changeText(category(), 'breakfast');
    await submit();

    expect(await sentAdd()).toMatchObject({
      input: { item: { inline: { category: { name: 'breakfast' } } } },
    });
  });
});

describe('a quantity that is no amount', () => {
  it('is reported on Add, until it reads as one', async () => {
    renderSheet({ prefilledItemName: 'Oats' });
    fireEvent.press(tab(t('labels.details')));
    const user = userEvent.setup();
    const quantity = screen.getByTestId(pantryTestIDs.addDetailsQuantityInput);

    await user.clear(quantity);
    await user.type(quantity, 'abc');
    expect(screen.queryByText(t('errors.invalidQuantity'))).toBeNull();

    await user.press(screen.getByTestId(pantryTestIDs.addDetailsSubmitButton));
    expect(screen.getByText(t('errors.invalidQuantity'))).toBeTruthy();

    await user.clear(quantity);
    await user.type(quantity, '2');
    expect(screen.queryByText(t('errors.invalidQuantity'))).toBeNull();
  });
});

describe('cancelling', () => {
  it('closes an untouched form at once', () => {
    renderSheet();

    fireEvent.press(screen.getByTestId(pantryTestIDs.addDetailsCancelButton));

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(alertService.alert).not.toHaveBeenCalled();
  });

  it('asks before dropping what was typed', async () => {
    renderSheet();
    await userEvent
      .setup()
      .type(screen.getByTestId(pantryTestIDs.addDetailsNameInput), 'Oats');

    fireEvent.press(screen.getByTestId(pantryTestIDs.addDetailsCancelButton));

    expect(onClose).not.toHaveBeenCalled();
    expect(alertService.alert).toHaveBeenCalledWith(
      t('confirmations.discardChangesTitle'),
      t('confirmations.discardChanges'),
      expect.any(Array),
    );
  });
});

describe('what one package holds', () => {
  const SIZE_UNIT_REQUIRED = () => t('packageSize.unitRequired');

  /** Counts the item in cans, which asks what one holds. */
  const countInCans = async () => {
    fireEvent.press(tab(t('labels.details')));
    await pickUnit(pantryTestIDs.addDetailsUnitPicker, 'can', 'can');
  };

  it('shows a picked size unit as its symbol, as every unit field does', async () => {
    renderSheet({ prefilledItemName: 'Tuna' });
    await countInCans();
    fireEvent.changeText(
      screen.getByTestId(pantryTestIDs.addDetailsSizeInput),
      '5',
    );
    await pickUnit(pantryTestIDs.addDetailsSizeUnitPicker, 'oun', 'ounce');

    expect(
      screen.getByTestId(pantryTestIDs.addDetailsSizeUnitPicker).props.value,
    ).toBe('oz');
  });

  it('is asked of a count, and not of an item measured by weight', async () => {
    renderSheet({ prefilledItemName: 'Flour' });
    fireEvent.press(tab(t('labels.details')));
    expect(screen.getByTestId(pantryTestIDs.addDetailsSizeInput)).toBeTruthy();

    await pickUnit(pantryTestIDs.addDetailsUnitPicker, 'oun', 'ounce');

    expect(screen.queryByTestId(pantryTestIDs.addDetailsSizeInput)).toBeNull();
    expect(
      screen.getByTestId(pantryTestIDs.addDetailsUnitPicker).props.value,
    ).toBe('oz');
  });

  it('asks for the size’s unit on its field, once a size is typed', async () => {
    renderSheet({ prefilledItemName: 'Tuna' });
    await countInCans();

    fireEvent.changeText(
      screen.getByTestId(pantryTestIDs.addDetailsSizeInput),
      '5',
    );
    expect(screen.queryByText(SIZE_UNIT_REQUIRED())).toBeNull();
    await submit();

    expect(screen.getByText(SIZE_UNIT_REQUIRED())).toBeTruthy();
  });

  it('says nothing while the size’s unit is being typed', async () => {
    renderSheet({ prefilledItemName: 'Tuna' });
    await countInCans();

    fireEvent.changeText(
      screen.getByTestId(pantryTestIDs.addDetailsSizeInput),
      '5',
    );
    await userEvent
      .setup()
      .type(screen.getByTestId(pantryTestIDs.addDetailsSizeUnitPicker), 'ou');

    expect(screen.queryByText(SIZE_UNIT_REQUIRED())).toBeNull();
  });

  it('clears that message once the size’s unit is picked', async () => {
    renderSheet({ prefilledItemName: 'Tuna' });
    await countInCans();
    fireEvent.changeText(
      screen.getByTestId(pantryTestIDs.addDetailsSizeInput),
      '5',
    );
    await submit();
    expect(screen.getByText(SIZE_UNIT_REQUIRED())).toBeTruthy();

    await pickUnit(pantryTestIDs.addDetailsSizeUnitPicker, 'oun', 'ounce');

    expect(screen.queryByText(SIZE_UNIT_REQUIRED())).toBeNull();
  });

  it('drops that message once the size is cleared', async () => {
    renderSheet({ prefilledItemName: 'Tuna' });
    await countInCans();
    fireEvent.changeText(
      screen.getByTestId(pantryTestIDs.addDetailsSizeInput),
      '5',
    );
    await submit();
    expect(screen.getByText(SIZE_UNIT_REQUIRED())).toBeTruthy();

    await userEvent
      .setup()
      .clear(screen.getByTestId(pantryTestIDs.addDetailsSizeInput));

    expect(screen.queryByText(SIZE_UNIT_REQUIRED())).toBeNull();
  });

  it('sends the size in the unit it was picked in', async () => {
    renderSheet({ prefilledItemName: 'Tuna' });
    await countInCans();
    fireEvent.changeText(
      screen.getByTestId(pantryTestIDs.addDetailsSizeInput),
      '5',
    );
    await pickUnit(pantryTestIDs.addDetailsSizeUnitPicker, 'oun', 'ounce');

    await submit();

    expect(await sentAdd()).toMatchObject({
      input: { packageSize: { value: 5, unit: { id: 'oz' } } },
    });
  });

  it('sends a count inside a count as portions of it', async () => {
    renderSheet({ prefilledItemName: 'Soda' });
    fireEvent.press(tab(t('labels.details')));
    await pickUnit(pantryTestIDs.addDetailsUnitPicker, 'pa', 'pack');
    fireEvent.changeText(
      screen.getByTestId(pantryTestIDs.addDetailsSizeInput),
      '6',
    );
    await pickUnit(pantryTestIDs.addDetailsSizeUnitPicker, 'can', 'can');

    await submit();

    expect(await sentAdd()).toMatchObject({
      input: {
        measurementProfile: {
          portionUnit: { id: 'can' },
          portionsPerTrackingUnit: 6,
        },
      },
    });
  });
});

it('refuses a stock-up level under the alert, until the alert is lowered', async () => {
  renderSheet();
  fireEvent.changeText(
    screen.getByTestId(pantryTestIDs.addDetailsNameInput),
    'Milk',
  );
  fireEvent.press(tab(t('labels.stock')));
  const alertAt = screen.getByPlaceholderText(t('labels.eG2'));
  fireEvent.changeText(alertAt, '5');
  fireEvent.changeText(screen.getByPlaceholderText(t('labels.eG6')), '2');

  await submit();
  expect(screen.getByText(t('itemForm.stockUpBelowAlert'))).toBeVisible();
  expect(server.requestsFor(CreatePantryItemDocument)).toEqual([]);

  const user = userEvent.setup();
  await user.clear(alertAt);
  await user.type(alertAt, '1');
  expect(screen.queryByText(t('itemForm.stockUpBelowAlert'))).toBeNull();
});

describe('units typed, not picked', () => {
  it('sends a count and what each holds in the held units their text names', async () => {
    renderSheet({ prefilledItemName: 'Soda' }, [
      theReference({
        units: [
          { id: 'pack', name: 'pack', symbol: 'pack', type: UnitType.Count },
          { id: 'can', name: 'can', symbol: 'can', type: UnitType.Count },
        ],
      }),
    ]);
    fireEvent.press(tab(t('labels.details')));
    fireEvent.changeText(
      screen.getByTestId(pantryTestIDs.addDetailsUnitPicker),
      'packs',
    );
    // A count asks what each one holds as soon as its text names one.
    fireEvent.changeText(
      screen.getByTestId(pantryTestIDs.addDetailsSizeInput),
      '8',
    );
    fireEvent.changeText(
      screen.getByTestId(pantryTestIDs.addDetailsSizeUnitPicker),
      'cans',
    );

    await submit();

    expect(await sentAdd()).toMatchObject({
      input: {
        stockAmount: { measured: { unit: { id: 'pack' } } },
        measurementProfile: {
          portionUnit: { id: 'can' },
          portionsPerTrackingUnit: 8,
        },
      },
    });
  });

  // The API refuses a unit by a word no unit has.
  it('says a unit nobody can name is not one it knows, and sends nothing', async () => {
    server.answers(GetUnitBySymbolDocument, { unitBySymbol: null });
    renderSheet({ prefilledItemName: 'Cilantro' });
    fireEvent.press(tab(t('labels.details')));
    fireEvent.changeText(
      screen.getByTestId(pantryTestIDs.addDetailsUnitPicker),
      'flagon',
    );

    await submit();
    // The check runs once the API has been asked for the unit.
    await server.answered(GetUnitBySymbolDocument);

    expect(screen.getByText(t('errors.unknownUnit'))).toBeOnTheScreen();
    expect(server.requestsFor(CreatePantryItemDocument)).toEqual([]);
  });

  it('drops that message once the unit is cleared', async () => {
    server.answers(GetUnitBySymbolDocument, { unitBySymbol: null });
    renderSheet({ prefilledItemName: 'Cilantro' });
    fireEvent.press(tab(t('labels.details')));
    const field = screen.getByTestId(pantryTestIDs.addDetailsUnitPicker);
    fireEvent.changeText(field, 'flagon');
    await submit();
    await server.answered(GetUnitBySymbolDocument);
    expect(screen.getByText(t('errors.unknownUnit'))).toBeOnTheScreen();

    await userEvent.setup().clear(field);

    expect(screen.queryByText(t('errors.unknownUnit'))).toBeNull();
  });
});

describe('where it is kept', () => {
  const chosen = (name: string) =>
    screen.getByRole('radio', { name, checked: true });
  const stateChosen = (state: StorageState) =>
    chosen(t(`storageState.${state}`));

  /** Types a location and picks it from the pantry's. */
  const pickLocation = (typed: string, name: string) => {
    fireEvent.press(tab(t('labels.storage')));
    fireEvent.changeText(
      screen.getByPlaceholderText(t('addToPantry.storageLocationPlaceholder')),
      typed,
    );
    fireEvent.press(screen.getByText(name));
  };

  it("is the food's usual place until a location with its own temperature is picked", () => {
    renderSheet();
    expect(
      chosen(translateIn('catalog')('storageStateControl.usual')),
    ).toBeTruthy();

    pickLocation('Chest', 'Chest freezer');

    expect(stateChosen(StorageState.Frozen)).toBeTruthy();
  });

  it('leaves the chosen state alone for a location with no temperature control', () => {
    renderSheet();
    pickLocation('Chest', 'Chest freezer');

    pickLocation('Gar', 'Garage shelf');

    expect(stateChosen(StorageState.Frozen)).toBeTruthy();
  });

  // Typing reached the form only after a pause, so a location saved straight
  // after typing it was dropped.
  it('keeps a location typed and saved at once', async () => {
    renderSheet({ prefilledItemName: 'Oats' });
    fireEvent.press(tab(t('labels.storage')));
    fireEvent.changeText(
      screen.getByPlaceholderText(t('addToPantry.storageLocationPlaceholder')),
      'Attic',
    );

    await submit();

    expect(await sentAdd()).toMatchObject({
      input: { storage: { storageLocation: { name: 'Attic' } } },
    });
  });

  it('sends a new location by its name, not the last one picked', async () => {
    renderSheet({ prefilledItemName: 'Oats' });
    pickLocation('Chest', 'Chest freezer');
    fireEvent.changeText(
      screen.getByPlaceholderText(t('addToPantry.storageLocationPlaceholder')),
      'Attic',
    );
    fireEvent.press(screen.getByText(t('labels.addNamed', { name: 'Attic' })));

    await submit();

    expect(await sentAdd()).toMatchObject({
      input: { storage: { storageLocation: { name: 'Attic' } } },
    });
  });
});

describe('each entry the schema refuses', () => {
  const name = (typed: string) =>
    fireEvent.changeText(
      screen.getByTestId(pantryTestIDs.addDetailsNameInput),
      typed,
    );
  const onDetails = (testID: string, typed: string) => {
    fireEvent.press(tab(t('labels.details')));
    fireEvent.changeText(screen.getByTestId(testID), typed);
  };

  const CASES: [
    string,
    Partial<AddPantryItemFormData>,
    () => Promise<void> | void,
  ][] = [
    [
      'no name, and the quantity cleared',
      { itemName: '', quantityInput: '' },
      () => onDetails(pantryTestIDs.addDetailsQuantityInput, ''),
    ],
    [
      'a size with no unit',
      { itemName: 'Milk', sizeInput: '500' },
      () => {
        name('Milk');
        onDetails(pantryTestIDs.addDetailsSizeInput, '500');
      },
    ],
    [
      'a size of 0',
      { itemName: 'Milk', sizeInput: '0' },
      () => {
        name('Milk');
        onDetails(pantryTestIDs.addDetailsSizeInput, '0');
      },
    ],
    [
      'a cost that is no amount',
      { itemName: 'Milk', costPerUnit: '4.99.' },
      () => {
        name('Milk');
        fireEvent.changeText(
          screen.getByPlaceholderText(t('addToPantry.costPlaceholder')),
          '4.99.',
        );
      },
    ],
    [
      'part of a package that states its size',
      {
        itemName: 'Milk',
        quantityInput: '1.5',
        sizeInput: '5',
        sizeUnitDisplay: 'oz',
        sizeUnitId: 'oz',
        sizeUnitType: 'WEIGHT',
      },
      async () => {
        name('Milk');
        onDetails(pantryTestIDs.addDetailsQuantityInput, '1.5');
        onDetails(pantryTestIDs.addDetailsSizeInput, '5');
        await pickUnit(pantryTestIDs.addDetailsSizeUnitPicker, 'oun', 'ounce');
      },
    ],
  ];

  it.each(CASES)(
    'shows every message the schema reports: %s',
    async (_entry, entered, enter) => {
      const messages = await messagesFor(addPantryItemSchema, {
        ...addPantryItemDefaults(''),
        ...entered,
      });
      expect(messages).not.toEqual([]);
      renderSheet({}, [anAccount({ pricesOn: true })]);

      await enter();
      await submit();

      expect(notShown(messages)).toEqual([]);
    },
  );
});
