import { act } from '@testing-library/react-native';
import {
  aPantry,
  aPantryItem,
  aUnit,
  type CountedUnitSeed,
  type PantryItemSeed,
  type UnitSeed,
} from '#/test-utils/builders/pantry';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { theReference } from '#/test-utils/builders/reference';
import { alertService } from '#services/alertService';
import { toastService } from '#services/toastService';
import type { AlertButton } from '#platform/presenters';
import { translateIn } from '#i18n';
import { usePantryItem } from '#entities/pantryItem/pantryItemData';
import { withItsUnit } from '#entities/pantryItem/domain/pantryItem';
import {
  UpdatePantryItemDocument,
  UpdatePantryItemQuantityDocument,
} from '#features/pantry/graphql/pantry.generated';
import {
  ChangePantryItemUnitDocument,
  PantryItemUnitChangePreviewDocument,
} from '#features/pantry/hooks/usePantryUnitChange.generated';
import type { PantryItemFormValues } from '../pantryItemFormConfig';
import {
  usePantryItemFormSubmit,
  type UsePantryItemFormSubmitParams,
} from '../usePantryItemFormSubmit';

const t = translateIn('pantry');

type Params = UsePantryItemFormSubmitParams;

const LITRE: UnitSeed = { symbol: 'L', type: 'VOLUME' };
const KG: UnitSeed = { symbol: 'kg', type: 'WEIGHT' };
const PIECE: UnitSeed = { symbol: 'pc' };
const DOZEN: CountedUnitSeed = { symbol: 'doz', of: 'pc', factor: 12 };

/** A unit's id, as the form holds the one picked. */
const picked = (unit: UnitSeed) => aUnit(unit).id;

/** A unit as a unit change's preview names it: by id. */
const previewUnit = ({ symbol }: UnitSeed) => ({ id: aUnit({ symbol }).id });

/** The units a change moves to, beside the milk's own. */
const CHANGED_TO: readonly UnitSeed[] = [
  KG,
  { symbol: 'stick' },
  { symbol: 'oz', type: 'WEIGHT' },
];

/** Two litres of milk, as the device holds it. */
const milk = (over: Partial<PantryItemSeed> = {}) =>
  aPantryItem({
    id: 'milk',
    name: 'Milk',
    quantity: 2,
    unit: LITRE,
    ...over,
  });

/** The form as it opens on that milk. */
const FORM: PantryItemFormValues = {
  itemName: 'Milk',
  quantityInput: '2',
  unit: 'L',
  storageState: 'AMBIENT',
  condition: 'GOOD',
  location: '',
  notes: '',
  brand: '',
  netWeight: '',
  netWeightUnit: '',
  netWeightUnitId: '',
};

/** A server that takes both writes, queued. */
const taking = () =>
  new EdgeServer()
    .answers(UpdatePantryItemQuantityDocument, {
      updatePantryItemQuantity: null,
    })
    .answers(UpdatePantryItemDocument, { updatePantryItem: null });

/**
 * A server that previews moving `from` as held onto `to`, read at version 7,
 * as an exact route to `after` (or one refused on `refusedField`), makes the
 * change, and takes the writes after it.
 */
const changing = (
  from: { quantity: number; unit: UnitSeed },
  to: UnitSeed,
  {
    after = from.quantity,
    refusedField,
  }: { after?: number; refusedField?: string } = {},
) =>
  taking()
    .answers(PantryItemUnitChangePreviewDocument, {
      pantryItemUnitChangePreview: {
        version: 7,
        method: refusedField ? null : 'CONVERSION',
        isExact: refusedField ? null : true,
        willIgnoreQuantity: false,
        fromUnit: previewUnit(from.unit),
        toUnit: previewUnit(to),
        quantityBefore: {
          value: from.quantity,
          unitId: previewUnit(from.unit).id,
        },
        quantityAfter: refusedField
          ? null
          : { value: after, unitId: previewUnit(to).id },
        batches: [],
        minQuantityAfter: null,
        willDropNetWeight: false,
        willDropPortions: false,
        willDropThresholds: false,
        conflictingPantryItemId: null,
        displayAmountAfter: null,
        refusal: refusedField
          ? { code: 'VALIDATION_FAILED', fieldName: refusedField }
          : null,
      },
    })
    .answers(ChangePantryItemUnitDocument, {
      changePantryItemUnit: { __typename: 'ChangePantryItemUnitPayload' },
    });

/** The milk moved onto kilograms, which the server takes as it is. */
const milkToKg = () => changing({ quantity: 2, unit: LITRE }, KG);

interface Setup extends Partial<Params> {
  stack?: Partial<PantryItemSeed>;
  server?: EdgeServer;
  /** What a typed unit resolves to, by what was typed. */
  units?: Record<string, string>;
  /** The unit the form holds picked: the milk's own unless stated. */
  unitId?: string;
  netWeightUnitId?: string;
}

function renderSave({
  stack,
  server = taking(),
  units = {},
  unitId = picked(LITRE),
  netWeightUnitId = '',
  ...over
}: Setup = {}) {
  const fakes = {
    resolveUnitId: jest.fn(
      async (_id: string | null, typed: string) => units[typed] ?? null,
    ),
    reportFieldError: jest.fn(),
    onSuccess: jest.fn(),
  };
  const { result } = renderHookOnDevice(
    () =>
      usePantryItemFormSubmit({
        itemId: 'milk',
        currentPantryId: 'p1',
        existingPantryItem: withItsUnit(usePantryItem('milk')),
        dirtyFields: {},
        resolveUnitId: fakes.resolveUnitId,
        reportFieldError: fakes.reportFieldError,
        onSuccess: fakes.onSuccess,
        ...over,
      }),
    {
      seed: [
        aPantry({
          id: 'p1',
          locations: [{ id: 'loc-1', name: 'Chest freezer' }],
          items: [milk(stack)],
        }),
        theReference({ units: CHANGED_TO.map(unit => ({ ...aUnit(unit) })) }),
      ],
      link: server.link,
    },
  );
  /** Starts a save, as the Save button does. */
  const start = (values: Partial<PantryItemFormValues> = {}) =>
    result.current.handleSave({
      ...FORM,
      unitId,
      netWeightUnitId,
      ...values,
    });
  return {
    ...fakes,
    server,
    start,
    /** Saves and waits for the outcome. */
    save: async (values: Partial<PantryItemFormValues> = {}) => {
      await act(async () => {
        await start(values);
      });
    },
  };
}

/** Resolves with the next alert, as the user sees it. */
const nextAlert = () =>
  new Promise<{ message?: string; buttons: AlertButton[] }>(resolve => {
    jest
      .spyOn(alertService, 'alert')
      .mockImplementationOnce((_title, message, buttons = []) =>
        resolve({ message, buttons }),
      );
  });
const pressed = (buttons: AlertButton[], style: 'cancel' | 'confirm') =>
  buttons
    .find(button => (style === 'cancel') === (button.style === 'cancel'))
    ?.onPress?.();

/** The operations the server received, oldest first. */
const sent = (server: EdgeServer) =>
  server.received.map(request => request.operation);

beforeEach(() => {
  jest.clearAllMocks();
});

describe('refusing to save', () => {
  it('says so with no pantry, and sends nothing', async () => {
    const form = renderSave({
      currentPantryId: null,
      dirtyFields: { notes: true },
    });

    await form.save({ notes: 'Top shelf' });

    expect(alertService.alert).toHaveBeenCalledWith(
      t('labels.error'),
      t('itemForm.noPantrySelected'),
    );
    expect(form.server.received).toEqual([]);
  });

  it('says so with no stack, and sends nothing', async () => {
    const form = renderSave({
      existingPantryItem: null,
      dirtyFields: { notes: true },
    });

    await form.save({ notes: 'Top shelf' });

    expect(alertService.alert).toHaveBeenCalledWith(
      t('labels.error'),
      t('errors.itemNotFound'),
    );
    expect(form.server.received).toEqual([]);
  });

  it('judges only an amount that changed: an empty stack takes a notes edit', async () => {
    const form = renderSave({
      stack: { quantity: 0 },
      dirtyFields: { notes: true },
    });

    await form.save({ quantityInput: '0', notes: 'Top shelf' });

    expect(alertService.alert).not.toHaveBeenCalled();
    expect(sent(form.server)).toEqual(['UpdatePantryItem']);
  });
});

describe('the amount', () => {
  it('is set in the unit the stack counts in, and the form closes', async () => {
    const form = renderSave({ dirtyFields: { quantityInput: true } });

    await form.save({ quantityInput: '3' });

    expect(form.server.requestsFor(UpdatePantryItemQuantityDocument)).toEqual([
      expect.objectContaining({
        input: {
          id: 'milk',
          quantity: { value: '3', unit: { id: 'unit-L' } },
          version: 1,
        },
      }),
    ]);
    expect(sent(form.server)).not.toContain('PantryItemUnitChangePreview');
    expect(form.onSuccess).toHaveBeenCalledTimes(1);
  });

  // Sent back unedited, the seed would rewrite the stock.
  it('goes as stored when the field holds the seed it rounded', async () => {
    const form = renderSave({
      stack: { quantity: 1.23456 },
      dirtyFields: { quantityInput: true },
    });

    await form.save({ quantityInput: '1.235' });

    expect(form.server.requestsFor(UpdatePantryItemQuantityDocument)).toEqual([
      expect.objectContaining({
        input: expect.objectContaining({
          quantity: { value: '1.23456', unit: { id: 'unit-L' } },
        }),
      }),
    ]);
  });

  it.each<[string, Partial<PantryItemSeed>, Params['dirtyFields']]>([
    // 12 pc reads "1 doz", so the form edits dozens.
    [
      'shown in dozens',
      {
        quantity: 12,
        displayUnit: DOZEN,
        displayAmount: { value: 1, unit: 'doz' },
      },
      {},
    ],
    // 11 pc reads "11 pc"; picking the dozen it can be shown in states the
    // amount in it, and changes no unit.
    [
      'shown in pieces, set in the dozen',
      { quantity: 11, displayUnit: DOZEN },
      { unit: true },
    ],
  ])('of pieces %s is stated in the dozen', async (_case, stack, dirty) => {
    const form = renderSave({
      stack: { unit: PIECE, ...stack },
      unitId: picked(DOZEN),
      dirtyFields: { quantityInput: true, ...dirty },
    });

    await form.save({ unit: 'doz', quantityInput: '1' });

    expect(sent(form.server)).not.toContain('PantryItemUnitChangePreview');
    expect(form.server.requestsFor(UpdatePantryItemQuantityDocument)).toEqual([
      expect.objectContaining({
        input: expect.objectContaining({
          quantity: { value: '1', unit: { id: 'unit-doz' } },
        }),
      }),
    ]);
  });

  it('keeps the form open, saving nothing else, when refused', async () => {
    const form = renderSave({
      server: new EdgeServer().answers(UpdatePantryItemQuantityDocument, {
        updatePantryItemQuantity: {
          __typename: 'ForbiddenError',
          code: 'FORBIDDEN',
          message: 'The server’s own words',
        },
      }),
      dirtyFields: { quantityInput: true, notes: true },
    });

    await form.save({ quantityInput: '3', notes: 'Top shelf' });

    expect(sent(form.server)).toEqual(['UpdatePantryItemQuantity']);
    expect(form.onSuccess).not.toHaveBeenCalled();
  });
});

describe('the other fields', () => {
  it('are saved after the amount, with what was picked, never the unit', async () => {
    const form = renderSave({
      dirtyFields: {
        quantityInput: true,
        notes: true,
        unit: true,
        location: true,
        locationId: true,
        brand: true,
        brandId: true,
      },
    });

    await form.save({
      quantityInput: '3',
      notes: 'Top shelf',
      location: 'Chest freezer',
      locationId: 'loc-1',
      brand: 'Sunrise',
      brandId: 'brand-1',
    });

    expect(sent(form.server)).toEqual([
      'UpdatePantryItemQuantity',
      'UpdatePantryItem',
    ]);
    expect(form.server.requestsFor(UpdatePantryItemDocument)).toEqual([
      expect.objectContaining({
        input: {
          id: 'milk',
          version: 1,
          storage: {
            storageLocation: { id: 'loc-1' },
            storageNotes: 'Top shelf',
          },
          brand: { id: 'brand-1' },
        },
      }),
    ]);
    expect(form.onSuccess).toHaveBeenCalledTimes(1);
  });

  // react-hook-form marks an edited list with a flag per entry.
  it('count an edited list as a change', async () => {
    const form = renderSave({ dirtyFields: { tags: [true, false] } });

    await form.save({ tags: ['dairy'] });

    expect(form.server.requestsFor(UpdatePantryItemDocument)).toEqual([
      expect.objectContaining({
        input: expect.objectContaining({ tags: ['dairy'] }),
      }),
    ]);
  });

  it('keep the form open when refused', async () => {
    const form = renderSave({
      server: new EdgeServer().answers(UpdatePantryItemDocument, {
        updatePantryItem: {
          __typename: 'ValidationError',
          code: 'VALIDATION_FAILED',
          message: 'The server’s own words',
          issues: [],
        },
      }),
      dirtyFields: { notes: true },
    });

    await form.save({ notes: 'Top shelf' });

    expect(sent(form.server)).toEqual(['UpdatePantryItem']);
    expect(form.onSuccess).not.toHaveBeenCalled();
  });

  it('close the form when nothing changed, sending nothing', async () => {
    const form = renderSave();

    await form.save();

    expect(form.onSuccess).toHaveBeenCalledTimes(1);
    expect(form.server.received).toEqual([]);
  });

  it('send a typed net-weight unit by the id it resolves to', async () => {
    const form = renderSave({
      dirtyFields: { netWeight: true },
      units: { oz: 'unit-oz' },
    });

    await form.save({ netWeight: '12', netWeightUnit: 'oz' });

    expect(form.server.requestsFor(UpdatePantryItemDocument)).toEqual([
      expect.objectContaining({
        input: expect.objectContaining({
          packageSize: { value: 12, unit: { id: 'unit-oz' } },
        }),
      }),
    ]);
  });

  it('report a net-weight unit it cannot resolve on its field, saving nothing', async () => {
    const form = renderSave({ dirtyFields: { netWeight: true } });

    await form.save({ netWeight: '12', netWeightUnit: 'ozz' });

    expect(form.reportFieldError).toHaveBeenCalledWith(
      'netWeightUnit',
      t('errors.unknownUnit'),
    );
    expect(form.server.received).toEqual([]);
  });
});

it('says a save failed when a step breaks, and keeps the form open', async () => {
  const form = renderSave({ dirtyFields: { netWeight: true } });
  form.resolveUnitId.mockRejectedValueOnce(new Error('boom'));

  await form.save({ netWeight: '12', netWeightUnit: 'oz' });

  expect(alertService.alert).toHaveBeenCalledWith(
    t('labels.error'),
    t('itemForm.updateFailed'),
  );
  expect(form.onSuccess).not.toHaveBeenCalled();
});

describe('a unit change', () => {
  /** Saves, waits for the change to be asked, and answers it. */
  async function saveAnswering(
    form: ReturnType<typeof renderSave>,
    values: Partial<PantryItemFormValues>,
    answer: 'cancel' | 'confirm' = 'confirm',
  ) {
    const asked = nextAlert();
    const saving = form.start(values);
    const { message, buttons } = await asked;
    await act(async () => {
      pressed(buttons, answer);
      await saving;
    });
    return message;
  }

  // A stack set to "1" holds exactly 1, not the 0.999996 it rounds.
  it('is previewed at the amount the field shows, and closes once made', async () => {
    const form = renderSave({
      server: changing({ quantity: 0.999996, unit: LITRE }, KG, { after: 1 }),
      stack: { quantity: 0.999996 },
      unitId: picked(KG),
      dirtyFields: { unit: true },
    });

    await saveAnswering(form, { unit: 'kg', quantityInput: '1' });

    const setToOne = {
      trackingUnit: { id: 'unit-kg' },
      resolution: 'RECOUNT',
      quantity: { value: 1, unit: { id: 'unit-kg' } },
    };
    expect(
      form.server.requestsFor(PantryItemUnitChangePreviewDocument),
    ).toContainEqual({ input: { id: 'milk', ...setToOne } });
    // Made at the version the confirmed preview read, and nothing else sent.
    expect(form.server.requestsFor(ChangePantryItemUnitDocument)).toEqual([
      {
        input: {
          id: 'milk',
          ...setToOne,
          version: 7,
        },
        batchesFirst: 100,
      },
    ]);
    expect(sent(form.server)).toEqual([
      'PantryItemUnitChangePreview',
      'PantryItemUnitChangePreview',
      'ChangePantryItemUnit',
    ]);
    expect(form.onSuccess).toHaveBeenCalledTimes(1);
  });

  it('offers the net weight as one package when the server asks for it', async () => {
    const form = renderSave({
      server: changing({ quantity: 2, unit: LITRE }, KG, {
        refusedField: 'packageSize',
      }),
      unitId: picked(KG),
      dirtyFields: { unit: true },
      netWeightUnitId: 'unit-oz',
    });

    await form.save({ unit: 'kg', netWeight: '32', netWeightUnit: 'oz' });

    expect(
      form.server.requestsFor(PantryItemUnitChangePreviewDocument),
    ).toContainEqual({
      input: {
        id: 'milk',
        trackingUnit: { id: 'unit-kg' },
        packageSize: { value: 32, unit: { id: 'unit-oz' } },
      },
    });
  });

  it('asks against how the stack reads now', async () => {
    const form = renderSave({
      stack: {
        quantity: 12,
        unit: PIECE,
        displayUnit: DOZEN,
        displayAmount: { value: 1, unit: 'doz' },
      },
      server: changing({ quantity: 12, unit: PIECE }, PIECE),
      unitId: picked(PIECE),
      dirtyFields: { unit: true },
    });

    const asked = await saveAnswering(form, {
      unit: 'pc',
      quantityInput: '12',
    });

    expect(asked).toContain(
      t('unitChange.beforeAfter', { before: '1 doz', after: '12 pc' }),
    );
  });

  it('saves the other edits once made, never the unit itself', async () => {
    const form = renderSave({
      server: milkToKg(),
      unitId: picked(KG),
      dirtyFields: { unit: true, notes: true },
    });

    await saveAnswering(form, { unit: 'kg', notes: 'Top shelf' });

    expect(form.server.requestsFor(UpdatePantryItemDocument)).toEqual([
      expect.objectContaining({
        input: {
          id: 'milk',
          version: 1,
          storage: { storageNotes: 'Top shelf' },
        },
      }),
    ]);
  });

  it('saves nothing else, and keeps the form open, when not made', async () => {
    const form = renderSave({
      server: milkToKg(),
      unitId: picked(KG),
      dirtyFields: { unit: true, notes: true },
    });

    await saveAnswering(form, { unit: 'kg', notes: 'Top shelf' }, 'cancel');

    expect(sent(form.server)).toEqual([
      'PantryItemUnitChangePreview',
      'PantryItemUnitChangePreview',
    ]);
    expect(form.onSuccess).not.toHaveBeenCalled();
  });

  it('resolves a typed unit before changing to it', async () => {
    const form = renderSave({
      server: changing({ quantity: 2, unit: LITRE }, { symbol: 'stick' }),
      unitId: '',
      units: { sticks: 'unit-stick' },
    });

    await saveAnswering(form, { unit: 'sticks' });

    expect(
      form.server.requestsFor(PantryItemUnitChangePreviewDocument),
    ).toContainEqual({
      input: { id: 'milk', trackingUnit: { id: 'unit-stick' } },
    });
  });

  it('reports a typed unit it cannot resolve on its field, sending nothing', async () => {
    const form = renderSave({
      unitId: '',
    });

    await form.save({ unit: 'sticks of' });

    expect(form.reportFieldError).toHaveBeenCalledWith(
      'unit',
      t('errors.unknownUnit'),
    );
    expect(form.server.received).toEqual([]);
  });
});

// The server moves the version on every write and refuses a stale one, so
// the edit locks at the version the amount's answer left.
it('stands an amount and a notes edit made together, with no version conflict', async () => {
  const VERSION = 4;
  const server = new EdgeServer()
    .answers(UpdatePantryItemQuantityDocument, {
      updatePantryItemQuantity: {
        __typename: 'UpdatePantryItemQuantityPayload',
        pantryItem: {
          id: 'milk',
          quantity: { value: 3 },
          version: VERSION + 1,
        },
      },
    })
    .answers(UpdatePantryItemDocument, {
      updatePantryItem: {
        __typename: 'UpdatePantryItemPayload',
        pantryItem: {
          id: 'milk',
          quantity: { value: 3 },
          storageNotes: 'Top shelf',
          version: VERSION + 2,
        },
      },
    });
  const form = renderSave({
    server,
    stack: { version: VERSION },
    dirtyFields: { quantityInput: true, notes: true },
  });

  await form.save({ quantityInput: '3', notes: 'Top shelf' });

  expect(server.requestsFor(UpdatePantryItemQuantityDocument)).toEqual([
    expect.objectContaining({
      input: expect.objectContaining({ version: VERSION }),
    }),
  ]);
  expect(server.requestsFor(UpdatePantryItemDocument)).toEqual([
    expect.objectContaining({
      input: expect.objectContaining({ version: VERSION + 1 }),
    }),
  ]);
  expect(alertService.alert).not.toHaveBeenCalled();
  expect(form.onSuccess).toHaveBeenCalledTimes(1);
});

describe('taking food out of the freezer', () => {
  it.each<{
    why: string;
    from: 'FROZEN' | 'REFRIGERATED';
    to: 'AMBIENT' | 'FROZEN' | 'REFRIGERATED';
    quantity?: number;
    told: boolean;
  }>([
    { why: 'into the fridge', from: 'FROZEN', to: 'REFRIGERATED', told: true },
    { why: 'onto the shelf', from: 'FROZEN', to: 'AMBIENT', told: true },
    { why: 'never frozen', from: 'REFRIGERATED', to: 'AMBIENT', told: false },
    {
      why: 'nothing left',
      from: 'FROZEN',
      to: 'REFRIGERATED',
      quantity: 0,
      told: false,
    },
  ])(
    'says to eat it soon after thawing, $why: $told',
    async ({ from, to, quantity = 2, told }) => {
      const info = jest.spyOn(toastService, 'info').mockImplementation();
      const form = renderSave({
        stack: { storageState: from, quantity },
        dirtyFields: { storageState: true },
      });

      await form.save({ storageState: to });

      expect(form.onSuccess).toHaveBeenCalledTimes(1);
      expect(info.mock.calls).toEqual(
        told
          ? [
              [
                t('freeze.thawed', { name: 'Milk' }),
                { detail: t('freeze.thawedTip') },
              ],
            ]
          : [],
      );
    },
  );
});
