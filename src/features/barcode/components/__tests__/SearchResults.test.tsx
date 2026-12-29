import React from 'react';
import {
  act,
  fireEvent,
  screen,
  userEvent,
} from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import { aHome } from '#/test-utils/builders/home';
import { theReference } from '#/test-utils/builders/reference';
import { aPantry, aPantryItem } from '#/test-utils/builders/pantry';
import {
  EdgeServer,
  renderOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import type { Seed } from '#/test-utils/builders/seed';
import { aShoppingList } from '#/test-utils/builders/shoppingList';
import { saidRecorded } from '#/test-utils/stockMessages';
import type { UnitType } from '#domain/measure';
import type { ScannedItem } from '#features/barcode/domain/scannedItem';
import { barcodeTestIDs } from '#features/barcode/testIDs';
import { CreatePantryItemDocument } from '#features/pantry/graphql/pantry.generated';
import { AddBrandToListDocument } from '#features/profile/hooks/useBrandLists.generated';
import { AddItemToShoppingListDocument } from '#features/shoppingList/graphql/shoppingList.generated';
import { kitTestIDs } from '#components/testIDs';
import { translateIn } from '#i18n';
import { GetUnitBySymbolDocument } from '#operations/item/unit.generated';
import { alertService } from '#services/alertService';
import { toastService } from '#services/toastService';
import { useStore } from '#store';
import { todayKey } from '#utils/dateUtils';
import { isRecord } from '#utils/isRecord';
import { SearchResults, type SearchResultsProps } from '../SearchResults';

const t = translateIn('barcode');

/** The counting units the device holds: a scan is counted in a piece. */
const COUNT: UnitType = 'COUNT';
const PIECE = { id: 'unit-pc', name: 'piece', symbol: 'pc', type: COUNT };
const CAN = { id: 'unit-can', name: 'can', symbol: 'can', type: COUNT };

/** One package counted in a piece, sized by the record: what a scan adds. */
const ONE_PACKAGE = { packages: { count: 1, unit: { id: 'unit-pc' } } };

const MILK: ScannedItem = {
  id: 'item-1',
  conceptIds: [],
  name: 'Organic Milk',
  upc: '123456',
  netWeight: 1,
  canEdit: false,
  canSuggest: true,
};

/** The record an Open Food Facts scan names, with no size of its own. */
const OFF_MILK: ScannedItem = {
  ...MILK,
  source: 'OPENFOODFACTS',
  netWeight: undefined,
  variationId: 'off-1',
};

const PROPS: SearchResultsProps = {
  item: MILK,
  onScanAnother: jest.fn(),
  source: 'pantry',
  pantryId: 'pantry-1',
};

const reading = (
  value: number,
  symbol: string,
  type: 'WEIGHT' | 'VOLUME' = 'WEIGHT',
) => ({ value, unitId: `unit-${symbol}`, symbol, type });

/** A server that creates each stack the scan adds, under the id it was sent. */
const stocking = () =>
  new EdgeServer().answersFrom(CreatePantryItemDocument, ({ input }) => ({
    createPantryItem: {
      __typename: 'CreatePantryItemPayload',
      pantryItem: {
        __typename: 'PantryItem',
        id: isRecord(input) ? String(input.id) : '',
      },
    },
  }));

const refusingOn = (path: string) =>
  new EdgeServer().answers(CreatePantryItemDocument, {
    createPantryItem: {
      __typename: 'ValidationError',
      code: 'VALIDATION_FAILED',
      disposition: 'FAIL',
      message: 'refused',
      issues: [{ path }],
    },
  });

interface Visit {
  props?: Partial<SearchResultsProps>;
  server?: EdgeServer;
  seed?: Seed[];
}

/** The scan's card, over a device holding the pantry it adds to. */
function openResults({
  props = {},
  server = new EdgeServer(),
  seed = [aPantry({ id: 'pantry-1' }), theReference({ units: [PIECE] })],
}: Visit = {}) {
  const view = renderOnDevice(<SearchResults {...PROPS} {...props} />, {
    seed,
    link: server.link,
  });
  return { ...view, server };
}

const addLabel = {
  pantry: () => t('addItemSheet.addToPantry'),
  shoppingList: () => t('labels.addToShoppingList'),
};

/** Presses the add, as the person does. */
const pressAdd = async (label = addLabel.pantry()) => {
  await userEvent.setup().press(screen.getByText(label));
};

/** What the first pantry add sent, once it was sent. */
const sentAdd = async (server: EdgeServer) => {
  await server.receives(CreatePantryItemDocument);
  const [sent] = server.requestsFor(CreatePantryItemDocument);
  if (!isRecord(sent?.input)) throw new Error('nothing was added');
  return sent.input;
};

const typeInto = (testID: string, text: string) => {
  fireEvent.changeText(screen.getByTestId(testID), text);
};

const openAmount = () => {
  fireEvent.press(screen.getByTestId(barcodeTestIDs.scanAmountSummary));
};

beforeEach(() => {
  jest.clearAllMocks();
  useStore.setState({
    pendingPantryScrollToTop: false,
    isOnline: true,
    apiReachable: true,
  });
});

describe('a scan', () => {
  it.each([
    ['pantry', 'pantry-1', undefined, addLabel.pantry],
    ['shoppingList', undefined, 'list-1', addLabel.shoppingList],
  ] as const)(
    'from the %s shows the product and offers the add there',
    (source, pantryId, shoppingListId, label) => {
      openResults({ props: { source, pantryId, shoppingListId } });

      expect(screen.getByText('Organic Milk')).toBeTruthy();
      expect(screen.getByText(label())).toBeTruthy();
    },
  );

  // `scan/result` is deep-linkable, so a link can land here with nowhere to add.
  it('offers no add with nowhere to add to', () => {
    openResults({ props: { source: undefined } });

    expect(screen.queryByText(addLabel.pantry())).not.toBeOnTheScreen();
    expect(screen.getByText('Organic Milk')).toBeTruthy();
  });
});

describe('a pantry add', () => {
  // A 1.89 L carton is ONE container, counted as one; its size belongs to the
  // record the add names, and a size sent beside it would read as an edit.
  it('adds one counted package naming the record, and no size of its own', async () => {
    const { server } = openResults({
      props: {
        item: {
          ...MILK,
          variationId: 'esm-1',
          netWeight: 1.89,
          displayUnit: { id: 'unit-litre', name: 'litre', symbol: 'L' },
        },
      },
    });

    await pressAdd();

    const sent = await sentAdd(server);
    expect(sent.stockAmount).toEqual(ONE_PACKAGE);
    expect(sent.item).toEqual({ variationId: 'esm-1' });
    for (const key of ['packageSize', 'unit', 'consumeUnit']) {
      expect(sent).not.toHaveProperty(key);
    }
    expect(sent.measurementProfile).toBeUndefined();
  });

  // A date left blank is the server's to estimate from the shelf life, as of
  // the day of the add.
  it('names the item when the scan found no record, and leaves the date to the server', async () => {
    const { server } = openResults();

    await pressAdd();

    const sent = await sentAdd(server);
    expect(sent.item).toEqual({ id: 'item-1' });
    expect(sent.today).toBe(todayKey());
    expect(sent.expiresOn).toBeUndefined();
  });

  it('sends the date the label states, picked without opening the amount', async () => {
    const { server } = openResults();
    const user = userEvent.setup();

    await user.press(screen.getByText(t('instructions.expiryOptional')));
    await user.press(
      screen.getByTestId(
        `${kitTestIDs.datePickerCalendar(
          barcodeTestIDs.scanExpiry,
        )}.day_${todayKey()}`,
      ),
    );
    expect(screen.queryByTestId(barcodeTestIDs.scanAmountQuantity)).toBeNull();
    await pressAdd();

    expect((await sentAdd(server)).expiresOn).toBe(todayKey());
  });

  // The first sync can land the units while the card is open.
  it('adds in one tap when the units load after the card opened', async () => {
    const { server } = openResults({ seed: [aPantry({ id: 'pantry-1' })] });

    act(() => theReference({ units: [PIECE] }).land());
    await pressAdd();

    expect((await sentAdd(server)).stockAmount).toEqual(ONE_PACKAGE);
  });

  it('sends a package size the person changed', async () => {
    const { server } = openResults({
      props: {
        item: {
          ...MILK,
          variationId: 'esm-1',
          netWeightKind: 'PACKAGE',
          packageSize: {
            value: 1360.78,
            unitId: 'unit-g',
            metric: reading(1.36, 'kg'),
            imperial: reading(3, 'lb'),
          },
        },
      },
    });

    // No settings held: the API's own fallback, metric.
    expect(screen.getByText('1 pc of 1.36 kg')).toBeTruthy();
    openAmount();
    typeInto(barcodeTestIDs.scanAmountSize, '2');
    await pressAdd();

    expect((await sentAdd(server)).stockAmount).toEqual({
      packages: {
        count: 1,
        unit: { id: 'unit-pc' },
        size: { value: 2, unit: { id: 'unit-kg' } },
      },
    });
  });

  // A "6 x 250mL" six-pack adds as 6 cans of 250 ml, never one 1500 mL package.
  it('adds a six-pack as its six cans, each one can’s size', async () => {
    const { server } = openResults({
      props: {
        item: {
          ...MILK,
          variationId: 'esm-six',
          packageSize: {
            value: 1500,
            unitId: 'unit-ml',
            metric: reading(1.5, 'L', 'VOLUME'),
            imperial: reading(50.72, 'fl oz', 'VOLUME'),
          },
          packs: {
            count: 6,
            each: {
              value: 250,
              unitId: 'unit-ml',
              metric: reading(250, 'ml', 'VOLUME'),
              imperial: reading(8.45, 'fl oz', 'VOLUME'),
            },
            container: {
              id: 'unit-can',
              symbol: 'can',
            },
          },
        },
      },
    });

    expect(screen.getByText('6 cans of 250 ml')).toBeTruthy();
    await pressAdd();

    expect((await sentAdd(server)).stockAmount).toEqual({
      packages: {
        count: 6,
        unit: { id: 'unit-can' },
        size: { value: 250, unit: { id: 'unit-ml' } },
      },
    });
  });

  it('adds nothing while the amount is invalid, and opens it to show why', async () => {
    const { server } = openResults();

    openAmount();
    typeInto(barcodeTestIDs.scanAmountQuantity, '1 1/2');
    typeInto(barcodeTestIDs.scanAmountSize, '5');
    await pressAdd();

    expect(screen.getByText(t('packageSize.wholePackages'))).toBeTruthy();
    expect(server.requestsFor(CreatePantryItemDocument)).toEqual([]);
  });

  it('moves on once added, only once however often it is pressed', async () => {
    const onScanAnother = jest.fn();
    const { server } = openResults({
      props: { onScanAnother },
      server: stocking(),
    });

    await pressAdd();
    await server.answered(CreatePantryItemDocument);
    await userEvent.setup().press(screen.getByText(t('labels.added')));

    expect(onScanAnother).toHaveBeenCalledTimes(1);
    expect(useStore.getState().pendingPantryScrollToTop).toBe(true);
    expect(server.requestsFor(CreatePantryItemDocument)).toHaveLength(1);
    expect(saidRecorded()).toEqual([
      "Organic Milk: 1 pc | Added to your pantry · We'll estimate its date",
    ]);
  });

  // The pantry holds it the moment it is added, before the server answers: a
  // scan of it again joins what was added, in the unit the server will name.
  it('is held at once, before the server answers', async () => {
    const { server } = openResults();

    await pressAdd();
    await server.receives(CreatePantryItemDocument);
    screen.rerender(<SearchResults key="again" {...PROPS} />);

    expect(
      screen.getByText(
        t('barcode.amount.joinsHeld', { amount: '1 pc', held: '1 pc' }),
      ),
    ).toBeTruthy();
  });
});

// What each one holds may be typed rather than picked: the text names a unit.
describe('a pantry add with a unit typed, not picked', () => {
  const typeEachHolds = (size: string, unit: string) => {
    openAmount();
    typeInto(barcodeTestIDs.scanAmountSize, size);
    typeInto(barcodeTestIDs.scanAmountSizeUnit, unit);
  };

  // A count inside a package is what it is used by: 12 cans a case.
  it('counts each package in the unit a typed plural names', async () => {
    const { server } = openResults({
      seed: [
        aPantry({ id: 'pantry-1' }),
        theReference({ units: [PIECE, CAN] }),
      ],
    });

    typeEachHolds('12', 'cans');
    await pressAdd();

    expect(await sentAdd(server)).toMatchObject({
      stockAmount: ONE_PACKAGE,
      measurementProfile: {
        portionUnit: { id: 'unit-can' },
        portionsPerTrackingUnit: 12,
      },
    });
  });

  it('asks the API for a spelling the device does not hold', async () => {
    // The device holds the can under its own symbol only.
    const { server } = openResults({
      seed: [
        aPantry({ id: 'pantry-1' }),
        theReference({ units: [PIECE, CAN] }),
      ],
      server: new EdgeServer().answers(GetUnitBySymbolDocument, {
        unitBySymbol: { id: CAN.id },
      }),
    });

    typeEachHolds('12', 'lattine');
    await pressAdd();

    expect(await sentAdd(server)).toMatchObject({
      measurementProfile: { portionUnit: { id: 'unit-can' } },
    });
    expect(server.requestsFor(GetUnitBySymbolDocument)).toEqual([
      { symbol: 'lattine' },
    ]);
  });

  it('adds nothing for text naming no unit, and says so on the field', async () => {
    const { server } = openResults({
      server: new EdgeServer().answers(GetUnitBySymbolDocument, {
        unitBySymbol: null,
      }),
    });

    typeEachHolds('12', 'flurb');
    await pressAdd();
    await server.answered(GetUnitBySymbolDocument);

    expect(screen.getByText(t('packageSize.unitRequired'))).toBeTruthy();
    expect(server.requestsFor(CreatePantryItemDocument)).toEqual([]);
  });
});

describe('a pantry add that cannot go', () => {
  it('says what it is missing with no pantry to add to, and sends nothing', async () => {
    const { server } = openResults({ props: { pantryId: undefined } });

    await pressAdd();

    expect(alertService.alert).toHaveBeenCalledWith(
      t('labels.error'),
      t('errors.missingRequiredInfo'),
    );
    expect(server.requestsFor(CreatePantryItemDocument)).toEqual([]);
  });

  // Each path as the API names the part of the amount it refused.
  it.each([
    [
      'stockAmount.packages.size',
      () => t('errors.field.stockAmountPackagesSize'),
    ],
    ['packageSize.unit', () => t('errors.field.unit')],
    [
      'stockAmount.measured.unit',
      () => t('errors.field.stockAmountMeasuredUnit'),
    ],
    [
      'stockAmount.measured.value',
      () => t('errors.field.stockAmountMeasuredValue'),
    ],
    ['trackingUnit', () => t('errors.field.trackingUnit')],
  ])(
    'shows a refusal on %s on its amount field, opened, and no alert',
    async (path, says) => {
      const onScanAnother = jest.fn();
      const { server } = openResults({
        props: { item: OFF_MILK, onScanAnother },
        server: refusingOn(path),
      });

      await pressAdd();
      await server.answered(CreatePantryItemDocument);

      expect(screen.getByText(says())).toBeTruthy();
      expect(screen.getByTestId(barcodeTestIDs.scanAmountSize)).toBeTruthy();
      expect(alertService.alert).not.toHaveBeenCalled();
      expect(onScanAnother).not.toHaveBeenCalled();
      expect(screen.getByText(addLabel.pantry())).toBeTruthy();
    },
  );

  it('alerts a refusal no amount field can show, naming the input', async () => {
    const { server } = openResults({
      props: { item: OFF_MILK },
      server: refusingOn('stockAmount'),
    });

    await pressAdd();
    await server.answered(CreatePantryItemDocument);

    expect(alertService.alert).toHaveBeenCalledTimes(1);
    expect(alertService.alert).toHaveBeenCalledWith(
      t('labels.error'),
      t('errors.field.stockAmount'),
    );
  });
});

describe('a product from Open Food Facts', () => {
  // The size is the person's to add if they know it; unasked, the API counts
  // an unsized package in a counted stack.
  it('adds one counted package without asking for the size it lacks', async () => {
    const { server } = openResults({ props: { item: OFF_MILK } });

    expect(screen.getByText('1 pc')).toBeTruthy();
    await pressAdd();

    const sent = await sentAdd(server);
    expect(sent.stockAmount).toEqual(ONE_PACKAGE);
    expect(sent.item).toEqual({ variationId: 'off-1' });
  });

  it('adds in one tap when the record states its pack size', async () => {
    const { server } = openResults({
      props: {
        item: { ...OFF_MILK, netWeight: 16, netWeightKind: 'PACKAGE' },
      },
    });

    await pressAdd();

    expect((await sentAdd(server)).stockAmount).toEqual(ONE_PACKAGE);
  });
});

describe('a list add', () => {
  const LIST: Partial<SearchResultsProps> = {
    source: 'shoppingList',
    shoppingListId: 'list-1',
    pantryId: undefined,
  };
  const onTheList = () =>
    new EdgeServer().answers(AddItemToShoppingListDocument, {
      addItemsToShoppingList: {
        __typename: 'AddItemsToShoppingListPayload',
        results: [],
      },
    });

  it('offers that the food is gone when the pantry still holds some', async () => {
    const home = { id: 'home-1', name: 'Home' };
    const { server } = openResults({
      props: LIST,
      server: onTheList(),
      seed: [
        aHome({ ...home, pantries: ['pantry-1'] }),
        aPantry({
          id: 'pantry-1',
          homeId: home.id,
          selected: true,
          items: [aPantryItem({ id: 'stack-1', item: { id: MILK.id } })],
        }),
        aShoppingList({ id: 'list-1', home }),
        theReference({ units: [PIECE] }),
      ],
    });

    await pressAdd(addLabel.shoppingList());
    await server.answered(AddItemToShoppingListDocument);

    expect(toastService.success).toHaveBeenCalledWith(
      t('addItemSheet.added', { name: MILK.name }),
      expect.objectContaining({
        action: expect.objectContaining({
          label: translateIn('pantry')('pantryScreen.stockCheckGone'),
        }),
      }),
    );
  });

  // The record carries the pack's brand and size to the line.
  it("names the record, and neither brand nor size of the scan's", async () => {
    const { server } = openResults({
      props: {
        ...LIST,
        item: {
          ...MILK,
          variationId: 'esm-1',
          brandId: 'brand-pack',
          brandName: 'Pack Brand',
          displayUnit: { id: 'unit-litre', name: 'litre', symbol: 'L' },
        },
      },
      seed: [aShoppingList({ id: 'list-1' }), theReference({ units: [PIECE] })],
    });

    await pressAdd(addLabel.shoppingList());
    await server.receives(AddItemToShoppingListDocument);

    const [sent] = server.requestsFor(AddItemToShoppingListDocument);
    const items = isRecord(sent?.input) ? sent.input.items : null;
    const [line] = Array.isArray(items) ? items : [];
    if (!isRecord(line)) throw new Error('no line was sent');
    expect(line.item).toEqual({ variationId: 'esm-1' });
    expect(line.brand).toBeUndefined();
    expect(line.netWeight).toBeUndefined();
  });

  // With no preferred unit the API counts the one: in the unit the item is
  // sold in, else a piece.
  it.each([
    [
      "names no amount for one with no preferred unit, the API's to count",
      MILK,
      undefined,
    ],
    [
      'names one of its preferred unit',
      { ...MILK, preferredUnit: CAN },
      { value: 1, unit: { id: CAN.id } },
    ],
  ])('adds it: %s', async (_name, item, quantity) => {
    const { server } = openResults({
      props: { ...LIST, item },
      server: onTheList(),
      seed: [
        aShoppingList({ id: 'list-1' }),
        theReference({ units: [PIECE, CAN] }),
      ],
    });

    await pressAdd(addLabel.shoppingList());
    await server.receives(AddItemToShoppingListDocument);

    const [sent] = server.requestsFor(AddItemToShoppingListDocument);
    const items = isRecord(sent?.input) ? sent.input.items : null;
    const [line] = Array.isArray(items) ? items : [];
    if (!isRecord(line)) throw new Error('no line was sent');
    expect(line.quantity).toEqual(quantity);
  });

  it('moves on once added', async () => {
    const onScanAnother = jest.fn();
    const { server } = openResults({
      props: { ...LIST, onScanAnother },
      server: onTheList(),
      seed: [aShoppingList({ id: 'list-1' }), theReference({ units: [PIECE] })],
    });

    await pressAdd(addLabel.shoppingList());
    await server.answered(AddItemToShoppingListDocument);

    expect(onScanAnother).toHaveBeenCalledTimes(1);
  });
});

describe('the scanned brand', () => {
  it("is put on one of the person's lists", async () => {
    const { server } = openResults({
      props: {
        item: { ...MILK, brandId: 'brand-pack', brandName: 'Pack Brand' },
      },
      server: new EdgeServer().holds(AddBrandToListDocument),
      seed: [
        anAccount({ brandLists: [{ id: 'list-avoid', name: 'Avoid' }] }),
        aPantry({ id: 'pantry-1' }),
        theReference({ units: [PIECE] }),
      ],
    });
    const user = userEvent.setup();

    await user.press(screen.getByTestId(barcodeTestIDs.addBrandToList));
    await user.press(screen.getByText('Avoid'));
    await server.receives(AddBrandToListDocument);

    const [sent] = server.requestsFor(AddBrandToListDocument);
    expect(sent?.input).toMatchObject({
      brandListId: 'list-avoid',
      brandId: 'brand-pack',
    });
  });
});

// Opened from a cold scanner, the pantry's rows land after the card: what an
// add joins follows them, and an amount typed meanwhile stays.
describe('pantry rows that land after it opened', () => {
  it('are followed, keeping the typed amount', async () => {
    openResults({ seed: [theReference({ units: [PIECE] })] });
    openAmount();
    typeInto(barcodeTestIDs.scanAmountQuantity, '3');

    act(() => {
      aPantry({
        id: 'pantry-1',
        items: [
          aPantryItem({ id: 'stack-milk', item: { id: MILK.id }, quantity: 2 }),
        ],
      }).land();
    });
    await act(async () => undefined);

    expect(
      screen.getByTestId(barcodeTestIDs.scanAmountQuantity).props.value,
    ).toBe('3');
  });
});
