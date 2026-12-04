'use no memo';

import React from 'react';
import type { InMemoryCache } from '@apollo/client';

import {
  act,
  fireEvent,
  screen,
  userEvent,
} from '@testing-library/react-native';
import { makeCache } from '#apollo/cache';
import {
  landListSeed,
  type MockDataFor,
  type MockPart,
  recordMock,
  renderWithApollo,
} from '#/test-utils/apolloMockProvider';
import { operationLog } from '#/test-utils/operationLog';
import { writeUnitSystemSettings } from '#/test-utils/fixtures/userSettingsFixtures';
import { asAbbreviation } from '#/test-utils/fixtures/unitLabels';
import { heldStack, landPantry } from '#/test-utils/fixtures/pantryFixtures';
import { holdListsInReplica } from '#/test-utils/fixtures/shoppingListFixtures';
import { useStore } from '#store';
import { t } from '#i18n';
import { fromDateKey } from '#utils/dateUtils';
import { formatMonthDayYear } from '#utils/formatters/date';
import { localizeNumericHint } from '#utils/formatters/number';
import {
  ItemCondition,
  StorageState,
  StorageType,
  UnitSystem,
  UnitType,
} from '#graphql/generated/schemaTypes';
import { FieldRendererProvider } from '#components/molecules/fieldRenderers';
import { kitTestIDs } from '#components/testIDs';
import { catalogFieldRenderers } from '#features/catalog/ui/catalogFieldRenderers';
import { catalogTestIDs } from '#features/catalog/testIDs';
import {
  PAGES,
  PAGE_LABEL_KEYS,
  type PageName,
} from '#features/catalog/ui/AddItemForm/fields';
import { GetHomeDocument } from '#features/home/screens/useHomeDetailManagement.generated';
import {
  UpdatePantryItemDocument,
  UpdatePantryItemQuantityDocument,
} from '#features/pantry/graphql/pantry.generated';
import { PreviewPantryItemUnitChangeDocument } from '#features/pantry/hooks/usePantryUnitChange.generated';
import { conditionLabelKey } from '#features/pantry/utils/itemEnumLabels';
import { pantryTestIDs } from '#features/pantry/testIDs';
import {
  GetUnitBySymbolDocument,
  SearchUnitsDocument,
} from '#operations/item/unit.generated';
import type { Unmasked } from '@apollo/client';
import type { PantryItemForm_PantryItemFragment } from '../PantryItemForm.generated';
import { PantryItemForm } from '../PantryItemForm';

// The day stays fixed: the hook's midnight timer re-arms itself.
jest.mock('#hooks/app/useToday', () => ({
  useToday: () => jest.requireActual('#utils/dateUtils').todayKey(),
}));
jest.mock('#hooks/navigation/useAppNavigation');

const mockNav = jest
  .requireMock('#hooks/navigation/useAppNavigation')
  .useAppNavigation();

type Stack = MockPart<Unmasked<PantryItemForm_PantryItemFragment>>;

const KILOGRAM = asAbbreviation({
  __typename: 'Unit',
  id: 'unit-kg',
  name: 'kilogram',
  symbol: 'kg',
  type: UnitType.Weight,
});

/** Units the device holds, as a fresh preload left them. */
const HELD_UNITS = [
  { ...KILOGRAM, localizedNameForms: { one: 'kilogram', other: 'kilograms' } },
  {
    ...asAbbreviation({
      id: 'unit-lb',
      name: 'pound',
      symbol: 'lb',
      type: UnitType.Weight,
    }),
    localizedNameForms: { one: 'pound', other: 'pounds' },
  },
];

type SearchedUnit = NonNullable<
  MockDataFor<typeof SearchUnitsDocument>['searchUnits']
>[number];

/** What the unit search finds: the held pound, and a stick the device lacks. */
const SEARCHED: SearchedUnit[] = [
  {
    ...asAbbreviation({
      __typename: 'Unit',
      id: 'unit-lb',
      name: 'pound',
      symbol: 'lb',
      type: UnitType.Weight,
    }),
    localizedNameForms: {
      __typename: 'PluralForms',
      one: 'pound',
      other: 'pounds',
    },
  },
  {
    ...asAbbreviation({
      __typename: 'Unit',
      id: 'unit-stick',
      name: 'stick',
      symbol: 'stick',
      type: UnitType.Count,
    }),
    localizedNameForms: {
      __typename: 'PluralForms',
      one: 'stick',
      other: 'sticks',
    },
  },
];

const searchable = (
  query: unknown,
): MockDataFor<typeof SearchUnitsDocument> => ({
  searchUnits: SEARCHED.filter(
    unit => typeof query === 'string' && !!unit.name?.startsWith(query),
  ),
});

/** 5 kg of flour, sized by nothing: the stack most tests edit. */
const flour: Stack = {
  id: 'item-1',
  itemName: 'Flour',
  quantity: 5,
  unit: KILOGRAM,
  displayUnit: null,
  netWeight: null,
  netWeightUnit: null,
  storageState: StorageState.Ambient,
};

/** The stack as the device holds it, the pending write included. */
const saved = () => heldStack('item-1');

/** The feed has read `stack` into pantry p1. */
const landStack = (stack: Stack) =>
  landListSeed([{ ...stack, __typename: 'PantryItem', pantryId: 'p1' }]);

let log = operationLog();

interface Render {
  /** The stack the device holds; null for one it does not. */
  stack?: Stack | null;
  /** Answers that take precedence over the reads every open makes. */
  answers?: ReturnType<typeof recordMock>[];
  cache?: InMemoryCache;
  system?: UnitSystem;
  onSuccess?: () => void;
}

/** The form as the edit screen mounts it, with the app's named fields. */
function renderForm({
  stack = flour,
  answers = [],
  cache = makeCache(),
  system = UnitSystem.Metric,
  onSuccess,
}: Render = {}) {
  writeUnitSystemSettings(cache, system, system);
  if (stack) landStack(stack);
  landPantry({
    id: 'p1',
    storageLocations: [
      {
        id: 'loc-freezer',
        name: 'Freezer',
        type: StorageType.Freezer,
        temperature: StorageState.Frozen,
      },
    ],
  });
  renderWithApollo(
    <FieldRendererProvider renderers={catalogFieldRenderers}>
      <PantryItemForm itemId="item-1" onSuccess={onSuccess} />
    </FieldRendererProvider>,
    {
      cache,
      links: [log.link],
      operationMocks: [
        ...answers.map(answer => answer.mock),
        recordMock(GetHomeDocument, { data: { home: { id: 'h1' } } }).mock,
        recordMock(SearchUnitsDocument, {
          dataFor: ({ query }) => searchable(query),
        }).mock,
      ],
    },
  );
  return cache;
}

/** The form over the stack and the locations the device holds. */
const openForm = renderForm;

const goTo = (page: PageName) =>
  fireEvent.press(
    screen.getByTestId(kitTestIDs.pageIndicator(PAGES.indexOf(page))),
  );

const field = (placeholder: string) => screen.getByPlaceholderText(placeholder);

const saveButton = () => screen.getByTestId(pantryTestIDs.editItemSubmitButton);

const chip = (label: string, selected: boolean) =>
  screen.getByRole('button', { name: label, selected });

/**
 * The search is sent from the render its debounce schedules, and `act` holds
 * renders while awaited: the request is awaited outside it, the answer inside.
 */
async function searchAnswered() {
  await log.requested(SearchUnitsDocument);
  await log.landed(SearchUnitsDocument);
}

/** A save the server accepts, once released. */
const heldUpdate = () =>
  recordMock(UpdatePantryItemDocument, {
    held: true,
    data: {
      updatePantryItem: {
        __typename: 'UpdatePantryItemPayload',
        pantryItem: { id: 'item-1' },
      },
    },
  });

/** Types a location and picks the pantry's freezer from the picker. */
function pickFreezer() {
  goTo('Storage');
  fireEvent.changeText(field(t('itemForm.locationPlaceholder')), 'Fre');
  fireEvent.press(screen.getByText('Freezer'));
}

holdListsInReplica();

beforeEach(() => {
  jest.clearAllMocks();
  log = operationLog();
  useStore.setState({
    selectedHomeId: 'h1',
    selectedPantryId: 'p1',
    isOnline: true,
    apiReachable: true,
    cachedUnits: HELD_UNITS,
    lastUnitsFetchedAt: Date.now(),
  });
});

describe('opening the form', () => {
  it('closes by going back', () => {
    openForm();

    // Each picker's sheet renders inline in Jest, with its own close; the
    // screen's comes first.
    fireEvent.press(screen.getAllByTestId(kitTestIDs.headerCloseButton)[0]!);

    expect(mockNav.goBack).toHaveBeenCalledTimes(1);
  });

  describe('offline', () => {
    beforeEach(() => useStore.setState({ apiReachable: false }));

    it('opens a held stack, with Save', () => {
      openForm();

      expect(field(t('itemForm.placeholderItemName'))).toHaveDisplayValue(
        'Flour',
      );
      expect(saveButton()).toBeEnabled();
    });

    it('says a stack the device does not hold is not available, with no Save', () => {
      openForm({ stack: null });

      expect(screen.getByTestId(kitTestIDs.stateOffline)).toBeTruthy();
      expect(screen.queryByText(t('errors.itemNotFound'))).toBeNull();
      expect(
        screen.queryByTestId(pantryTestIDs.editItemSubmitButton),
      ).toBeNull();
    });
  });
});

describe('the stack the form opens on', () => {
  it('names it and its brand', async () => {
    openForm({ stack: { ...flour, brand: { name: 'Acme' } } });

    expect(field(t('itemForm.placeholderItemName'))).toHaveDisplayValue(
      'Flour',
    );
    expect(field(t('itemForm.placeholderBrand'))).toHaveDisplayValue('Acme');
  });

  // The quantity takes a cooking fraction; the decimal-pad fields have no `/`.
  it('states its amounts as each field reads them', async () => {
    openForm({
      stack: {
        ...flour,
        quantity: 1.33333334,
        minQuantity: 0.33333334,
        restockQuantity: 177.4412,
      },
    });
    goTo('Inventory');

    expect(
      screen.getByTestId(pantryTestIDs.editItemQuantityInput),
    ).toHaveDisplayValue('1 1/3');
    expect(field(t('labels.eG2'))).toHaveDisplayValue('0.333');
    expect(field(t('labels.eG6'))).toHaveDisplayValue('177.441');
    expect(
      screen.getByTestId(pantryTestIDs.editItemUnitPicker),
    ).toHaveDisplayValue('kg');
  });

  it('shows where and how it is kept, and when it expires', async () => {
    openForm({
      stack: {
        ...flour,
        storageState: StorageState.Frozen,
        condition: ItemCondition.Fair,
        storageLocation: { name: 'Chest freezer' },
        expiresOn: '2026-12-01',
        storageNotes: 'Double-bagged',
      },
    });
    goTo('Storage');

    expect(chip(t('storageState.FROZEN'), true)).toBeTruthy();
    expect(chip(t(conditionLabelKey(ItemCondition.Fair)), true)).toBeTruthy();
    expect(field(t('itemForm.locationPlaceholder'))).toHaveDisplayValue(
      'Chest freezer',
    );
    expect(
      screen.getByText(formatMonthDayYear(fromDateKey('2026-12-01'))),
    ).toBeTruthy();
    expect(field(t('labels.anyAdditionalNotes'))).toHaveDisplayValue(
      'Double-bagged',
    );
  });

  // A newer copy of the stack can land while the form is open. Re-seeding
  // during render updated every mounted field mid-render, which React refuses.
  it('re-seeds from a newer copy, keeping what the user typed', () => {
    openForm({ stack: { ...flour, brand: { name: 'Acme' } } });
    fireEvent.changeText(field(t('itemForm.placeholderItemName')), 'Rye flour');

    act(() =>
      landStack({
        ...flour,
        version: 2,
        itemName: 'Bread flour',
        brand: { name: 'Bakers' },
      }),
    );

    expect(field(t('itemForm.placeholderItemName'))).toHaveDisplayValue(
      'Rye flour',
    );
    expect(field(t('itemForm.placeholderBrand'))).toHaveDisplayValue('Bakers');
    const renderPhaseUpdates = jest
      .mocked(console.error)
      .mock.calls.filter(([message]) =>
        String(message).includes('Cannot update a component'),
      );
    expect(renderPhaseUpdates).toEqual([]);
  });
});

// The size opens as stored, never as a reading rounds it, so a form saved with
// the size untouched leaves it as it was.
describe('the package size', () => {
  // A honey whose size the stack stores as 1360.78 g.
  const honey: Stack = {
    ...flour,
    unit: { ...KILOGRAM, id: 'unit-jar' },
    netWeight: 1360.78,
    netWeightUnit: asAbbreviation({
      __typename: 'Unit',
      id: 'unit-g',
      name: 'gram',
      symbol: 'g',
    }),
  };

  it.each([UnitSystem.Imperial, UnitSystem.Metric])(
    'opens a %s user on the stored 1360.78 g',
    async system => {
      openForm({ stack: honey, system });
      goTo('Product');

      expect(field(localizeNumericHint(t('labels.eG145')))).toHaveDisplayValue(
        '1360.78',
      );
      expect(field(t('labels.ozGMl'))).toHaveDisplayValue('g');
    },
  );
});

describe('where it is kept', () => {
  it("takes a picked location's temperature", async () => {
    openForm();

    pickFreezer();

    expect(chip(t('storageState.FROZEN'), true)).toBeTruthy();
  });

  it('saves a picked location as that location', async () => {
    const update = heldUpdate();
    openForm({ answers: [update] });
    pickFreezer();

    fireEvent.press(saveButton());
    await log.requested(UpdatePantryItemDocument);

    expect(saved()?.storageLocation).toMatchObject({
      id: 'loc-freezer',
      name: 'Freezer',
      type: StorageType.Freezer,
    });
  });

  it('saves a picked storage state', async () => {
    const update = heldUpdate();
    openForm({ answers: [update] });
    goTo('Storage');

    fireEvent.press(chip(t('storageState.FROZEN'), false));
    fireEvent.press(saveButton());
    await log.requested(UpdatePantryItemDocument);

    expect(saved()?.storageState).toBe(StorageState.Frozen);
  });
});

describe('saving', () => {
  it('holds Save while the save is in flight, and reports success once it lands', async () => {
    const onSuccess = jest.fn();
    const update = heldUpdate();
    openForm({ answers: [update], onSuccess });
    fireEvent.changeText(field(t('itemForm.placeholderItemName')), 'Rye flour');

    fireEvent.press(saveButton());
    await log.requested(UpdatePantryItemDocument);

    expect(saveButton()).toBeDisabled();
    expect(onSuccess).not.toHaveBeenCalled();

    update.release();
    await log.landed(UpdatePantryItemDocument);
    expect(onSuccess).toHaveBeenCalledTimes(1);
    expect(saveButton()).toBeEnabled();
  });

  it('keeps tags under More options, and saves them as a list', async () => {
    const update = heldUpdate();
    openForm({
      stack: { ...flour, tags: [] },
      answers: [update],
    });
    goTo('Inventory');

    fireEvent.press(
      screen.getByRole('button', { name: t('labels.moreOptions') }),
    );
    const tags = field(t('itemForm.tagsPlaceholder'));
    fireEvent.changeText(tags, ' baking , gluten ');
    fireEvent(tags, 'blur');
    fireEvent.press(saveButton());
    await log.requested(UpdatePantryItemDocument);

    expect(saved()?.tags).toEqual(['baking', 'gluten']);
  });
});

describe('the quantity', () => {
  it('reports unreadable text on the field, and saves a corrected amount', async () => {
    const update = recordMock(UpdatePantryItemQuantityDocument, {
      held: true,
      data: {
        updatePantryItemQuantity: {
          __typename: 'UpdatePantryItemQuantityPayload',
          pantryItem: { id: 'item-1' },
        },
      },
    });
    openForm({ answers: [update] });
    goTo('Inventory');
    const quantity = screen.getByTestId(pantryTestIDs.editItemQuantityInput);
    const user = userEvent.setup();

    await user.clear(quantity);
    await user.type(quantity, 'abc');
    expect(screen.getByText(t('errors.invalidQuantity'))).toBeTruthy();

    await user.clear(quantity);
    await user.type(quantity, '2');
    expect(screen.queryByText(t('errors.invalidQuantity'))).toBeNull();

    fireEvent.press(saveButton());
    await log.requested(UpdatePantryItemQuantityDocument);
    expect(saved()?.quantity).toBe(2);
  });

  // The seeded amount reaches the schema through the resolver's context.
  it('refuses an amount changed to nothing left, on the field', async () => {
    const update = recordMock(UpdatePantryItemQuantityDocument, {
      held: true,
    });
    openForm({ answers: [update] });
    goTo('Inventory');
    const quantity = screen.getByTestId(pantryTestIDs.editItemQuantityInput);
    const user = userEvent.setup();

    await user.clear(quantity);
    await user.type(quantity, '0');

    expect(screen.getByText(t('errors.invalidQuantity'))).toBeTruthy();
    fireEvent.press(saveButton());
    expect(update.fired).toEqual([]);
  });

  it('lets an empty stack save its other fields, keeping its 0', async () => {
    const update = heldUpdate();
    openForm({ stack: { ...flour, quantity: 0 }, answers: [update] });
    pickFreezer();

    fireEvent.press(saveButton());
    await log.requested(UpdatePantryItemDocument);

    expect(screen.queryByText(t('errors.invalidQuantity'))).toBeNull();
  });

  // The device does not hold a stick, so only the pick says which unit it is.
  it('previews a change to the unit picked from the search', async () => {
    const preview = recordMock(PreviewPantryItemUnitChangeDocument, {
      held: true,
    });
    openForm({ answers: [preview] });
    goTo('Inventory');

    fireEvent.changeText(
      screen.getByTestId(pantryTestIDs.editItemUnitPicker),
      'stick',
    );
    await searchAnswered();
    fireEvent.press(
      screen.getByTestId(
        catalogTestIDs.suggestion(pantryTestIDs.editItemUnitPicker, 0),
      ),
    );
    fireEvent.press(saveButton());
    await act(async () => {
      await log.requested(PreviewPantryItemUnitChangeDocument);
    });

    expect(preview.fired).toContainEqual({
      input: expect.objectContaining({
        id: 'item-1',
        unitId: 'unit-stick',
      }),
    });
  });
});

describe('the net weight', () => {
  it('asks for the unit of a typed weight until one is picked', async () => {
    openForm();
    goTo('Product');

    await userEvent
      .setup()
      .type(field(localizeNumericHint(t('labels.eG145'))), '1');
    expect(
      screen.getByText(t('labels.pleaseSelectAUnitForTheNetWeight')),
    ).toBeTruthy();

    fireEvent.changeText(field(t('labels.ozGMl')), 'pou');
    await searchAnswered();
    fireEvent.press(screen.getByText('pound'));

    expect(
      screen.queryByText(t('labels.pleaseSelectAUnitForTheNetWeight')),
    ).toBeNull();
  });

  it('reports a unit the API does not know on its field, from any page', async () => {
    openForm({
      answers: [
        recordMock(GetUnitBySymbolDocument, { data: { unitBySymbol: null } }),
      ],
    });
    goTo('Product');
    fireEvent.changeText(field(localizeNumericHint(t('labels.eG145'))), '2');
    fireEvent.changeText(field(t('labels.ozGMl')), 'blorp');
    await searchAnswered();
    goTo('Basics');

    fireEvent.press(saveButton());
    await log.landed(GetUnitBySymbolDocument);

    expect(
      screen.getByRole('tab', {
        name: t(PAGE_LABEL_KEYS.Product),
        selected: true,
      }),
    ).toBeTruthy();
    expect(
      screen.getByText(t('itemForm.unknownUnit', { unit: 'blorp' })),
    ).toBeTruthy();
  });
});
