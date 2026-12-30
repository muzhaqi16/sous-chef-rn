import { act } from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import { aPantry } from '#/test-utils/builders/pantry';
import { aDeviceProfile } from '#/test-utils/builders/deviceProfile';
import { theKitchenUnits, theReference } from '#/test-utils/builders/reference';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import {
  usePantryItemDetail,
  usePantryItemsIn,
} from '#entities/pantryItem/pantryItemData';
import { CreatePantryItemDocument } from '#features/pantry/graphql/pantry.generated';
import { addPantryItemDefaults } from '#features/pantry/components/modals/AddToPantrySheet/addPantryItemFormConfig';
import type { AddPantryItemFormData } from '#features/pantry/types';
import { translateIn } from '#i18n';
import { alertService } from '#services/alertService';
import { todayKey } from '#utils/dateUtils';
import { usePantryItemSubmission } from '../usePantryItemSubmission';

const t = translateIn('pantry');

const PANTRY_ID = 'pantry-1';

/** `value` in the form's cups, as a write states an amount. */
const inCups = (value: number) => ({ value, unit: { id: 'unit-cup' } });

/** Two of milk in a picked unit: the form as the sheet hands it over valid. */
const form = (
  over: Partial<AddPantryItemFormData> = {},
): AddPantryItemFormData => ({
  ...addPantryItemDefaults('Milk'),
  quantityInput: '2',
  unit: 'cups',
  unitId: 'unit-cup',
  ...over,
});

/** Each one holds four pieces. */
const FOUR_PIECES: Partial<AddPantryItemFormData> = {
  unitType: 'COUNT',
  sizeInput: '4',
  sizeUnitId: 'unit-pc',
  sizeUnitType: 'COUNT',
};

const answered = () =>
  new EdgeServer().answers(CreatePantryItemDocument, {
    createPantryItem: {
      __typename: 'CreatePantryItemPayload',
      pantryItem: { id: 'pi-new', version: 1, pantryId: PANTRY_ID },
    },
  });

const onSuccess = jest.fn();

beforeEach(() => {
  jest.clearAllMocks();
});

/**
 * The add, over a pantry with one location to pick, beside the stacks the
 * pantry shows; prices on unless said.
 */
function renderSubmission(
  server: EdgeServer,
  {
    pantryId = PANTRY_ID,
    pricesOn = true,
  }: { pantryId?: string | null; pricesOn?: boolean } = {},
) {
  const { result } = renderHookOnDevice(
    () => ({
      shown: usePantryItemsIn(PANTRY_ID),
      submission: usePantryItemSubmission({
        pantryId: pantryId ?? undefined,
        onSuccess,
      }),
    }),
    {
      seed: [
        anAccount({ pricesOn }),
        aPantry({
          id: PANTRY_ID,
          locations: [
            { id: 'loc-1', name: 'Chest freezer', temperature: 'FROZEN' },
          ],
        }),
        // The units the form's adds are stated in.
        theReference({
          units: [
            { id: 'unit-cup', symbol: 'cup', type: 'VOLUME' },
            { id: 'unit-case', symbol: 'case', type: 'COUNT' },
            { id: 'unit-can', symbol: 'can', type: 'COUNT' },
            { id: 'unit-pc', symbol: 'pc', type: 'COUNT' },
            { id: 'unit-g', symbol: 'g', type: 'WEIGHT' },
            { id: 'unit-lb', symbol: 'lb', type: 'WEIGHT' },
          ],
        }),
      ],
      link: server.link,
    },
  );
  /** Submits the form and waits for the add to settle. */
  const confirm = (values: AddPantryItemFormData) =>
    act(async () => {
      await result.current.submission.handleConfirm(values);
    });
  /** Submits the form and waits only until the add is sent. */
  const submit = (values: AddPantryItemFormData) =>
    act(async () => {
      void result.current.submission.handleConfirm(values);
      await server.receives(CreatePantryItemDocument);
    });
  const added = () => {
    const [stack] = result.current.shown ?? [];
    if (!stack) throw new Error('the add showed no stack');
    return stack;
  };
  return { added, confirm, submit };
}

/** What a submitted form sends as the create's input. */
async function sent(values: AddPantryItemFormData, pricesOn = true) {
  const server = answered();
  await renderSubmission(server, { pricesOn }).confirm(values);
  const requests = server.requestsFor(CreatePantryItemDocument);
  expect(requests).toHaveLength(1);
  return requests[0]?.input;
}

describe('what is sent', () => {
  it.each<[string, Partial<AddPantryItemFormData>, Record<string, unknown>]>([
    [
      'the amount, in the unit picked, for the pantry, today',
      { quantityInput: '1 1/2' },
      {
        pantryId: PANTRY_ID,
        stockAmount: { measured: { value: 1.5, unit: { id: 'unit-cup' } } },
        today: todayKey(),
      },
    ],
    [
      'a whole count with no unit as that many packages, which the server counts in the item’s own unit',
      { unit: '', unitId: null },
      { stockAmount: { packages: { count: 2 } } },
    ],
    [
      'a fraction with no unit in pieces',
      { quantityInput: '1 1/2', unit: '', unitId: null },
      { stockAmount: { measured: { value: 1.5, unit: { symbol: 'pc' } } } },
    ],
    [
      'the item by its trimmed name, brand and category',
      { itemName: ' Milk ', brand: ' Organic Valley ', category: 'Dairy' },
      {
        item: {
          inline: {
            name: 'Milk',
            brandName: 'Organic Valley',
            category: { name: 'Dairy' },
          },
        },
      },
    ],
    [
      'no brand for one of spaces',
      { brand: '  ' },
      { item: { inline: { brandName: undefined } } },
    ],
    [
      'how it is kept',
      { storageState: 'FROZEN', condition: 'FAIR' },
      { storage: { storageState: 'FROZEN', condition: 'FAIR' } },
    ],
    [
      'no place when none was picked, for the server to keep it where that food usually is',
      {},
      { storage: { storageState: undefined, condition: 'GOOD' } },
    ],
    [
      'a picked location by its id',
      { selectedStorageLocationId: 'loc-1', storageLocation: 'Chest freezer' },
      { storage: { storageLocation: { id: 'loc-1' } } },
    ],
    [
      'a typed location by its name',
      { storageLocation: 'Top shelf' },
      { storage: { storageLocation: { name: 'Top shelf' } } },
    ],
    [
      'trimmed notes',
      { storageNotes: ' Keep cool ' },
      { storage: { storageNotes: 'Keep cool' } },
    ],
    [
      'the expiry picked, as that day',
      { expirationDate: new Date(2026, 5, 15, 23, 30) },
      { expiresOn: '2026-06-15' },
    ],
    [
      'each tag once trimmed, and no empty one',
      { tags: ' dairy, organic ,, ' },
      { tags: ['dairy', 'organic'] },
    ],
    [
      'both thresholds',
      { minQuantity: '1', restockQuantity: '5' },
      { thresholds: { minQuantity: inCups(1), restockQuantity: inCups(5) } },
    ],
    [
      'a restock amount alone',
      { restockQuantity: '5' },
      { thresholds: { minQuantity: undefined, restockQuantity: inCups(5) } },
    ],
    [
      'a measure inside a package as its size',
      { sizeInput: '500', sizeUnitId: 'unit-g', sizeUnitType: 'WEIGHT' },
      { packageSize: { value: 500, unit: { id: 'unit-g' } } },
    ],
    [
      'a count inside a package as what it is used by',
      {
        unitId: 'unit-case',
        unitType: 'COUNT',
        sizeInput: '10',
        sizeUnitId: 'unit-can',
        sizeUnitType: 'COUNT',
      },
      {
        packageSize: undefined,
        measurementProfile: {
          portionUnit: { id: 'unit-can' },
          portionsPerTrackingUnit: 10,
        },
      },
    ],
    [
      'packs of pieces as the pieces they hold',
      { unit: '', unitId: null, ...FOUR_PIECES },
      {
        stockAmount: { measured: { value: 8, unit: { id: 'unit-pc' } } },
        packageSize: undefined,
        measurementProfile: undefined,
      },
    ],
    [
      'a level typed in packs as the pieces they hold',
      { unit: '', unitId: null, ...FOUR_PIECES, minQuantity: '1' },
      {
        thresholds: {
          minQuantity: { value: 4, unit: { id: 'unit-pc' } },
          restockQuantity: undefined,
        },
      },
    ],
    [
      'nothing inside an amount in a measure',
      {
        unitType: 'WEIGHT',
        sizeInput: '5',
        sizeUnitId: 'unit-lb',
        sizeUnitType: 'WEIGHT',
      },
      { packageSize: undefined, measurementProfile: undefined },
    ],
  ])('%s', async (_what, over, expected) => {
    const input = await sent(form(over));
    // A field expected undefined is not sent at all.
    for (const [field, value] of Object.entries(expected)) {
      if (value === undefined) expect(input).not.toHaveProperty(field);
      else expect(input).toMatchObject({ [field]: value });
    }
  });
});

describe('what was paid', () => {
  it.each<[string, boolean, Partial<AddPantryItemFormData>]>([
    ['a plain add', true, {}],
    ['a cost of nothing', true, { costPerUnit: '0' }],
    ['a cost with prices off', false, { costPerUnit: '4.99' }],
  ])('is not stated for %s', async (_what, pricesOn, over) => {
    expect(await sent(form(over), pricesOn)).not.toHaveProperty('purchase');
  });

  it.each<[string, boolean, Partial<AddPantryItemFormData>, object]>([
    [
      'the cost typed, with prices on',
      true,
      { costPerUnit: '4.99' },
      {
        // The price of one of the unit the amount is in.
        unitPrice: {
          money: { amount: '4.99', currencyCode: 'USD' },
          per: inCups(1),
        },
        acquisitionMethod: 'PURCHASED',
      },
    ],
    [
      'what a pack cost, shared by the pieces it holds',
      true,
      { ...FOUR_PIECES, unit: '', unitId: null, costPerUnit: '5' },
      {
        unitPrice: {
          money: { amount: '1.25', currencyCode: 'USD' },
          per: { value: 1, unit: { id: 'unit-pc' } },
        },
        acquisitionMethod: 'PURCHASED',
      },
    ],
    [
      'only the store picked, with prices off',
      false,
      { costPerUnit: '4.99', storeId: 'store-1' },
      { storeId: 'store-1', acquisitionMethod: 'PURCHASED' },
    ],
    [
      'how it came, when not bought',
      true,
      { acquisitionMethod: 'GIFTED' },
      { acquisitionMethod: 'GIFTED' },
    ],
  ])('states %s', async (_what, pricesOn, over, purchase) => {
    expect(await sent(form(over), pricesOn)).toEqual(
      expect.objectContaining({ purchase }),
    );
  });
});

describe('the stack, without an account', () => {
  it('keeps every detail the form states', async () => {
    const { result } = renderHookOnDevice(
      () => {
        const [added] = usePantryItemsIn(PANTRY_ID) ?? [];
        return {
          stack: usePantryItemDetail(added?.id ?? null),
          submission: usePantryItemSubmission({
            pantryId: PANTRY_ID,
            onSuccess,
          }),
        };
      },
      {
        seed: [
          aDeviceProfile(),
          aPantry({ id: PANTRY_ID }),
          theKitchenUnits(),
          theReference({
            categories: [{ id: 'cat-sauces', name: 'Sauces', type: 'GENERAL' }],
          }),
        ],
        realLinks: true,
      },
    );

    await act(async () => {
      await result.current.submission.handleConfirm(
        form({
          itemName: 'Tomato sauce',
          unit: '',
          unitId: null,
          sizeInput: '750',
          sizeUnitDisplay: 'g',
          sizeUnitId: 'unit-g',
          sizeUnitType: 'WEIGHT',
          brand: 'Acme',
          category: 'sauces',
          storageLocation: 'Cellar',
          storeId: 'store-1',
          storeName: 'Corner shop',
        }),
      );
    });

    // With no unit named and no server to pick one, two of them are two pieces.
    expect(result.current.stack).toMatchObject({
      name: 'Tomato sauce',
      quantity: 2,
      unit: { id: 'unit-pc' },
      netWeight: 750,
      netWeightUnit: { id: 'unit-g' },
      remainingNetWeight: 1500,
      brandName: 'Acme',
      storageLocationName: 'Cellar',
      storeName: 'Corner shop',
      catalogItem: { categoryName: 'Sauces' },
    });
    expect(onSuccess).toHaveBeenCalled();
  });
});

describe('the stack, before the server answers', () => {
  it('shows what the form states beyond the input', async () => {
    const server = answered().holds(CreatePantryItemDocument);
    const { added, submit } = renderSubmission(server);

    await submit(
      form({
        expirationDate: new Date(2026, 5, 15),
        storageNotes: ' Keep cool ',
        tags: 'dairy, organic',
        minQuantity: '1',
        restockQuantity: '5',
      }),
    );

    expect(added()).toMatchObject({
      unit: { id: 'unit-cup' },
      expiresOn: '2026-06-15',
      storageNotes: 'Keep cool',
      tags: ['dairy', 'organic'],
      minQuantity: 1,
      restockQuantity: 5,
    });
  });

  it.each([
    [
      'a picked location as the pantry names it',
      { selectedStorageLocationId: 'loc-1', storageLocation: 'Chest freezer' },
      'Chest freezer',
    ],
    ['a typed location by its name', { storageLocation: ' Garage ' }, 'Garage'],
  ])('shows %s', async (_what, over, name) => {
    const server = answered().holds(CreatePantryItemDocument);
    const { added, submit } = renderSubmission(server);

    await submit(form(over));

    expect(added().storageLocationName).toBe(name);
  });
});

describe('the outcome', () => {
  it('closes the form once the item is added', async () => {
    await renderSubmission(answered()).confirm(form());

    expect(onSuccess).toHaveBeenCalledTimes(1);
  });

  it('says why a refusal was refused, and keeps the form open', async () => {
    const server = new EdgeServer().answers(CreatePantryItemDocument, {
      createPantryItem: {
        __typename: 'ValidationError',
        code: 'VALIDATION_FAILED',
        message: 'The server’s own words',
        issues: [{ path: 'shelfLife' }],
      },
    });

    await renderSubmission(server).confirm(form());

    expect(alertService.alert).toHaveBeenCalledWith(
      t('labels.error'),
      t('errors.addItemFailed'),
    );
    expect(onSuccess).not.toHaveBeenCalled();
  });

  it('sends nothing with no pantry', async () => {
    const server = answered();

    await renderSubmission(server, { pantryId: null }).confirm(form());

    expect(server.requestsFor(CreatePantryItemDocument)).toEqual([]);
    expect(onSuccess).not.toHaveBeenCalled();
  });
});
