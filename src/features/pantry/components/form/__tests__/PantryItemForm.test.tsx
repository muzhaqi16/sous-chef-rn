'use no memo';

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
  aPantry,
  aPantryItem,
  aPantryItemBatch,
  type PantryItemSeed,
  type UnitSeed,
} from '#/test-utils/builders/pantry';
import {
  EdgeServer,
  renderOnDevice,
  standInText,
} from '#/test-utils/builders/renderOnDevice';
import { seedDevice } from '#/test-utils/builders/seed';
import type { UnitType } from '#domain/measure';
import { useStore } from '#store';
import { translateIn } from '#i18n';
import { alertService } from '#services/alertService';
import { localizeNumericHint } from '#utils/formatters/number';
import { FieldRendererProvider } from '#components/molecules/fieldRenderers';
import { kitTestIDs } from '#components/testIDs';
import { catalogFieldRenderers } from '#features/catalog/ui/catalogFieldRenderers';
import { catalogTestIDs } from '#features/catalog/testIDs';
import {
  PAGES,
  PAGE_LABEL_KEYS,
  type PageName,
} from '#features/catalog/ui/AddItemForm/fields';
import {
  UpdatePantryItemDocument,
  UpdatePantryItemQuantityDocument,
} from '#features/pantry/graphql/pantry.generated';
import { PantryItemUnitChangePreviewDocument } from '#features/pantry/hooks/usePantryUnitChange.generated';
import { pantryTestIDs } from '#features/pantry/testIDs';
import {
  GetUnitBySymbolDocument,
  SearchUnitsDocument,
} from '#operations/item/unit.generated';
import { inOneBatch } from '#/test-utils/inOneBatch';
import { messagesFor, notShown } from '#/test-utils/schemaMessages';
import { PantryItemForm } from '../PantryItemForm';
import {
  editItemSchema,
  type PantryItemFormValues,
} from '../pantryItemFormConfig';

const t = translateIn('pantry');

/** The stack's detail, which the edit was opened from. */
const DETAIL = {
  name: 'PantryItemDetail',
  params: { itemId: 'item-1' },
} as const;
const detailShows = () =>
  expect(
    screen.getByText(standInText(DETAIL.name, DETAIL.params)),
  ).toBeVisible();

interface NamedUnit {
  id: string;
  name: string;
  symbol: string;
  type: UnitType;
  plural: string;
}

/** A unit as a search or the device's preload names it. */
const named = ({ id, name, symbol, type, plural }: NamedUnit) => ({
  id,
  name,
  symbol,
  type,
  localizedSymbolForms: { one: symbol, other: symbol },
  localizedNameForms: { one: name, other: plural },
});

const KILOGRAM: NamedUnit = {
  id: 'unit-kg',
  name: 'kilogram',
  symbol: 'kg',
  type: 'WEIGHT',
  plural: 'kilograms',
};
const POUND: NamedUnit = {
  id: 'unit-lb',
  name: 'pound',
  symbol: 'lb',
  type: 'WEIGHT',
  plural: 'pounds',
};
const STICK: NamedUnit = {
  id: 'unit-stick',
  name: 'stick',
  symbol: 'stick',
  type: 'COUNT',
  plural: 'sticks',
};

const KG: UnitSeed = { symbol: 'kg', type: 'WEIGHT' };

/** 5 kg of flour, sized by nothing: the stack most tests edit. */
const flour = (over: Partial<PantryItemSeed> = {}) =>
  aPantryItem({ id: 'item-1', name: 'Flour', quantity: 5, unit: KG, ...over });

/** The pantry the form saves to, with its home's freezer. */
const pantryWith = (stack: PantryItemSeed | null) =>
  aPantry({
    id: 'p1',
    selected: true,
    locations: [
      { id: 'loc-freezer', name: 'Garage freezer', temperature: 'FROZEN' },
    ],
    items: stack ? [stack] : [],
  });

/** What the unit search finds: a pound, and a stick. */
const SEARCHED = [POUND, STICK];

let server = new EdgeServer();

interface Render {
  /** The stack the device holds; null for one it does not. */
  stack?: PantryItemSeed | null;
}

/** The form as the edit screen mounts it, with the app's named fields. */
function openForm({ stack = flour() }: Render = {}) {
  server.answersFrom(SearchUnitsDocument, ({ query }) => ({
    searchUnits: SEARCHED.filter(
      unit => typeof query === 'string' && unit.name.startsWith(query),
    ).map(({ id }) => ({ id })),
  }));
  renderOnDevice(
    <FieldRendererProvider renderers={catalogFieldRenderers}>
      <PantryItemForm itemId="item-1" />
    </FieldRendererProvider>,
    {
      seed: [
        anAccount(),
        pantryWith(stack),
        theReference({ units: [KILOGRAM, ...SEARCHED].map(named) }),
      ],
      link: server.link,
      from: DETAIL,
    },
  );
}

const goTo = (page: PageName) =>
  fireEvent.press(
    screen.getByTestId(kitTestIDs.pageIndicator(PAGES.indexOf(page))),
  );

const field = (placeholder: string) => screen.getByPlaceholderText(placeholder);

const saveButton = () => screen.getByTestId(pantryTestIDs.editItemSubmitButton);

const chip = (label: string, selected: boolean) =>
  screen.getByRole('button', { name: label, selected });

/** What the server received of the stack's edit, oldest first. */
const edits = () =>
  server.requestsFor(UpdatePantryItemDocument).map(({ input }) => input);

/**
 * The search is sent from the render its debounce schedules, and `act` holds
 * renders while awaited: the request is awaited outside it, the answer inside.
 */
async function searchAnswered() {
  await server.requested(SearchUnitsDocument);
  await server.answered(SearchUnitsDocument);
}

/** Closes the form: each picker's sheet renders inline in Jest, with its own close, and the screen's comes first. */
const close = () =>
  fireEvent.press(screen.getAllByTestId(kitTestIDs.headerCloseButton)[0]!);

/** Whether leaving has asked to discard what was typed, and how often. */
const discardAsked = () => jest.mocked(alertService.alert).mock.calls.length;

/** Saves, and waits for the stack's edit to be sent. */
async function saveEdit() {
  fireEvent.press(saveButton());
  await server.requested(UpdatePantryItemDocument);
}

/** Types a location and picks the pantry's freezer from the picker. */
function pickFreezer() {
  goTo('Storage');
  fireEvent.changeText(field(t('itemForm.locationPlaceholder')), 'Fre');
  fireEvent.press(screen.getByText('Garage freezer'));
}

beforeEach(() => {
  jest.clearAllMocks();
  server = new EdgeServer();
});

afterEach(() => {
  useStore.setState({ apiReachable: null });
});

describe('opening the form', () => {
  it('closes by going back', () => {
    openForm();

    close();

    expect(discardAsked()).toBe(0);
    detailShows();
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

// A newer copy of the stack can land while the form is open. Re-seeding
// during render updated every mounted field mid-render, which React refuses.
it('re-seeds from a newer copy, keeping what the user typed and the packages a date is for', async () => {
  const dated = { expiresOn: '2099-01-10' };
  const opened = aPantryItemBatch({ id: 'b1', ...dated });
  openForm({ stack: flour({ brand: 'Acme', ...dated, batches: [opened] }) });
  fireEvent.changeText(field(t('itemForm.placeholderItemName')), 'Rye flour');

  act(() =>
    seedDevice(
      pantryWith(
        flour({
          version: 2,
          name: 'Bread flour',
          brand: 'Bakers',
          ...dated,
          batches: [opened, aPantryItemBatch({ id: 'b2', ...dated })],
        }),
      ),
    ),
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

  goTo('Storage');
  fireEvent.press(
    screen.getByLabelText(
      t('a11y.clearField', { label: t('labels.expirationDate') }),
    ),
  );
  await saveEdit();
  expect(edits()).toEqual([
    expect.objectContaining({
      itemName: 'Rye flour',
      expiresOn: null,
      expiresOnBatchIds: ['b1'],
    }),
  ]);
});

describe('where it is kept', () => {
  it("takes a picked location's temperature", () => {
    openForm();

    pickFreezer();

    expect(chip(t('storageState.FROZEN'), true)).toBeTruthy();
  });

  it('saves a picked location as that location', async () => {
    openForm();
    pickFreezer();

    await saveEdit();

    expect(edits()).toEqual([
      expect.objectContaining({
        storage: expect.objectContaining({
          storageLocation: { id: 'loc-freezer' },
        }),
      }),
    ]);
  });

  it('saves a name typed over a pick as that name, after paging away and back', async () => {
    openForm();
    pickFreezer();
    goTo('Basics');
    goTo('Storage');

    fireEvent.changeText(
      field(t('itemForm.locationPlaceholder')),
      'Garage shelf',
    );
    await saveEdit();

    expect(edits()).toEqual([
      expect.objectContaining({
        storage: expect.objectContaining({
          storageLocation: { name: 'Garage shelf' },
        }),
      }),
    ]);
  });

  it('saves a picked storage state', async () => {
    openForm();
    goTo('Storage');

    fireEvent.press(chip(t('storageState.FROZEN'), false));
    await saveEdit();

    expect(edits()).toEqual([
      expect.objectContaining({
        storage: expect.objectContaining({ storageState: 'FROZEN' }),
      }),
    ]);
  });
});

describe('saving', () => {
  it('asks before leaving what was typed, and leaves without asking once the save lands', async () => {
    server.holds(UpdatePantryItemDocument).answers(UpdatePantryItemDocument, {
      updatePantryItem: {
        __typename: 'UpdatePantryItemPayload',
        pantryItem: { id: 'item-1' },
      },
    });
    openForm();
    // Typed as a person types: the form reports what is dirty once its
    // resolver has run.
    await userEvent
      .setup()
      .type(field(t('itemForm.placeholderItemName')), ' (rye)');
    close();
    expect(discardAsked()).toBe(1);

    await saveEdit();

    expect(saveButton()).toBeDisabled();
    await server.release(UpdatePantryItemDocument);
    await server.answered(UpdatePantryItemDocument);
    expect(discardAsked()).toBe(1);
    detailShows();
  });

  it('keeps tags under More options, and saves them as a list', async () => {
    openForm({ stack: flour({ tags: [] }) });
    goTo('Inventory');

    fireEvent.press(
      screen.getByRole('button', { name: t('labels.moreOptions') }),
    );
    const tags = field(t('itemForm.tagsPlaceholder'));
    fireEvent.changeText(tags, ' baking , gluten ');
    fireEvent(tags, 'blur');
    await saveEdit();

    expect(edits()).toEqual([
      expect.objectContaining({ tags: ['baking', 'gluten'] }),
    ]);
  });
});

describe('the quantity', () => {
  it('reports unreadable text on the field, and saves a corrected amount', async () => {
    openForm();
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
    await server.requested(UpdatePantryItemQuantityDocument);
    expect(server.requestsFor(UpdatePantryItemQuantityDocument)).toEqual([
      expect.objectContaining({
        input: expect.objectContaining({
          id: 'item-1',
          quantity: { value: '2', unit: { id: 'unit-kg' } },
        }),
      }),
    ]);
  });

  it('saves the amount in the field when Save follows the typing at once', async () => {
    openForm();
    goTo('Inventory');

    await inOneBatch(() => {
      fireEvent.changeText(
        screen.getByTestId(pantryTestIDs.editItemQuantityInput),
        '2',
      );
      fireEvent.press(saveButton());
    });
    await server.requested(UpdatePantryItemQuantityDocument);

    expect(server.requestsFor(UpdatePantryItemQuantityDocument)).toEqual([
      expect.objectContaining({
        input: expect.objectContaining({
          quantity: { value: '2', unit: { id: 'unit-kg' } },
        }),
      }),
    ]);
  });

  // The seeded amount reaches the schema through the resolver's context.
  it('refuses an amount changed to nothing left, on the field', async () => {
    openForm();
    goTo('Inventory');
    const quantity = screen.getByTestId(pantryTestIDs.editItemQuantityInput);
    const user = userEvent.setup();

    await user.clear(quantity);
    await user.type(quantity, '0');

    expect(screen.getByText(t('errors.invalidQuantity'))).toBeTruthy();
    fireEvent.press(saveButton());
    expect(server.received).toEqual([]);
  });

  it('lets an empty stack save its other fields, keeping its 0', async () => {
    openForm({ stack: flour({ quantity: 0 }) });
    pickFreezer();

    await saveEdit();

    expect(screen.queryByText(t('errors.invalidQuantity'))).toBeNull();
    expect(server.requestsFor(UpdatePantryItemQuantityDocument)).toEqual([]);
  });

  it('previews a change to a known unit typed just before Save', async () => {
    openForm();
    goTo('Inventory');

    await inOneBatch(() => {
      fireEvent.changeText(
        screen.getByTestId(pantryTestIDs.editItemUnitPicker),
        'stick',
      );
      fireEvent.press(saveButton());
    });
    await server.receives(PantryItemUnitChangePreviewDocument);

    expect(
      server.requestsFor(PantryItemUnitChangePreviewDocument),
    ).toContainEqual({
      input: expect.objectContaining({ trackingUnit: { id: 'unit-stick' } }),
    });
  });

  it('previews a change to the unit picked from the search', async () => {
    openForm();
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
    await server.receives(PantryItemUnitChangePreviewDocument);

    expect(
      server.requestsFor(PantryItemUnitChangePreviewDocument),
    ).toContainEqual({
      input: expect.objectContaining({
        id: 'item-1',
        trackingUnit: { id: 'unit-stick' },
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
    server.answers(GetUnitBySymbolDocument, { unitBySymbol: null });
    openForm();
    goTo('Product');
    fireEvent.changeText(field(localizeNumericHint(t('labels.eG145'))), '2');
    fireEvent.changeText(field(t('labels.ozGMl')), 'blorp');
    await searchAnswered();
    goTo('Basics');

    fireEvent.press(saveButton());
    await server.answered(GetUnitBySymbolDocument);

    expect(
      screen.getByRole('tab', {
        name: t(PAGE_LABEL_KEYS.Product),
        selected: true,
      }),
    ).toBeTruthy();
    expect(screen.getByText(t('errors.unknownUnit'))).toBeTruthy();
  });
});

describe('each entry the schema refuses', () => {
  const CASES: [
    string,
    Partial<PantryItemFormValues>,
    () => Promise<void> | void,
  ][] = [
    [
      'the quantity cleared',
      { quantityInput: '' },
      async () => {
        goTo('Inventory');
        await userEvent
          .setup()
          .clear(screen.getByTestId(pantryTestIDs.editItemQuantityInput));
      },
    ],
    [
      'a weight with no unit',
      { quantityInput: '1', netWeight: '500' },
      () => {
        goTo('Product');
        fireEvent.changeText(
          field(localizeNumericHint(t('labels.eG145'))),
          '500',
        );
      },
    ],
    [
      'a weight unit picked with no weight',
      { quantityInput: '1', netWeightUnit: 'lb', netWeightUnitId: 'unit-lb' },
      async () => {
        goTo('Product');
        fireEvent.changeText(field(t('labels.ozGMl')), 'pou');
        await searchAnswered();
        fireEvent.press(screen.getByText('pound'));
      },
    ],
  ];

  it.each(CASES)(
    'shows every message the schema reports: %s',
    async (_entry, entered, enter) => {
      const messages = await messagesFor(editItemSchema, entered);
      expect(messages).not.toEqual([]);
      openForm({ stack: flour({ quantity: 1 }) });

      await enter();
      await userEvent.setup().press(saveButton());

      expect(notShown(messages)).toEqual([]);
    },
  );
});
