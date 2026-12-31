import { createNativeStackNavigator } from '@react-navigation/native-stack';
import {
  act,
  fireEvent,
  renderHook,
  screen,
  userEvent,
  within,
} from '@testing-library/react-native';
import { aPantry, type PantryItemSeed } from '#/test-utils/builders/pantry';
import type { HomeMemberSeed } from '#/test-utils/builders/home';
import type { ProductSeed } from '#/test-utils/builders/product';
import {
  EdgeServer,
  queueDrained,
  renderScreenOnDevice,
  settled,
  standIn,
  standInText,
} from '#/test-utils/builders/renderOnDevice';
import type { Seed } from '#/test-utils/builders/seed';
import { counted } from '#/test-utils/countedEvents';
import { holds, saidRecorded } from '#/test-utils/stockMessages';
import { kitTestIDs } from '#components/testIDs';
import { usePantryItemsIn } from '#entities/pantryItem/pantryItemData';
import { ItemByLookupDocument } from '#features/barcode/hooks/useSearchResults.generated';
import { barcodeTestIDs } from '#features/barcode/testIDs';
import { addPackage } from '#features/pantry/domain/scanList';
import { CreatePantryItemDocument } from '#features/pantry/graphql/pantry.generated';
import { changeScanList } from '#features/pantry/store/scanListStore';
import { translateIn } from '#i18n';
import { navigationRef } from '#services/NavigationService';
import { GetUnitBySymbolDocument } from '#operations/item/unit.generated';
import { alertService } from '#services/alertService';
import { toastService } from '#services/toastService';
import { useStore } from '#store';
import { todayKey } from '#utils/dateUtils';
import {
  addRequests,
  addsSent,
  aKitchen,
  anApiKnowing,
  codesLookedUp,
  JAM_CODE,
  KITCHEN_UNITS,
  PANTRY_ID,
  SIX_PACK,
  TOMATO_CODE,
  TOMATOES,
} from '../../__tests__/helpers/scannedShelf';
import { barcodeScreens } from '../registration';

const t = translateIn('barcode');

const BEANS_CODE = '4000000000017';
const WATER_CODE = '4000000000024';
const BEANS: ProductSeed = {
  id: 'item-beans',
  name: 'Beans',
  record: { id: 'record-beans' },
};
const SHELF = { [TOMATO_CODE]: TOMATOES, [BEANS_CODE]: BEANS };

/** The pantry, where a saved list leaves to. */
const PANTRY = standInText('Home', { screen: 'Pantry' });

/** The id a barcode's row has had since its first scan. */
const rowId = (code: string) => `row-${code}`;

/** The packages the camera counted for the pantry, by their barcodes. */
const scanned = (...codes: string[]) => {
  act(() => {
    codes.forEach(value =>
      changeScanList(PANTRY_ID, list =>
        addPackage(list, { value, format: 'ean-13' }, rowId(value)),
      ),
    );
  });
};

interface Visit {
  server?: EdgeServer;
  seed?: readonly Seed[];
  /** Saves wait in the app's queue, as on a device. */
  realLinks?: boolean;
}

/**
 * The confirmation, opened from the pantry on what was scanned before; its
 * camera is a stand-in, as is the product's page.
 */
async function openReview({
  server = anApiKnowing(SHELF),
  seed = aKitchen(),
  realLinks,
}: Visit = {}) {
  const view = renderScreenOnDevice(
    createNativeStackNavigator({
      screens: {
        BarcodeScanner: standIn,
        ScanReview: barcodeScreens.ScanReview,
        SearchResults: standIn,
      },
    }),
    {
      name: 'Barcode',
      params: { screen: 'ScanReview', params: { pantryId: PANTRY_ID } },
    },
    { from: { name: 'Home' }, seed, link: server.link, realLinks },
  );
  await act(async () => undefined);
  return { ...view, server };
}

/** As `openReview`, once `lookups` have been answered. */
const openFound = async (lookups: number, visit?: Visit) => {
  const opened = await openReview(visit);
  await opened.server.answered(ItemByLookupDocument, lookups);
  return opened;
};

const goOffline = () => {
  act(() => {
    useStore.setState({ isOnline: false, apiReachable: false });
  });
};
const comeBackOnline = () => {
  act(() => {
    useStore.setState({ isOnline: true, apiReachable: true });
  });
};

const press = async (testID: string) => {
  await userEvent.setup().press(screen.getByTestId(testID));
};
const type = (testID: string, text: string) => {
  fireEvent.changeText(screen.getByTestId(testID), text);
};
const row = (code: string) =>
  within(screen.getByTestId(barcodeTestIDs.scannedRow(rowId(code))));
const setCount = (code: string, count: string) =>
  type(barcodeTestIDs.scannedRowCount(rowId(code)), count);
const countOf = (code: string): unknown =>
  screen.getByTestId(barcodeTestIDs.scannedRowCount(rowId(code))).props.value;

/** Opens a product's own sheet, by the name its row shows. */
const openProduct = async (name: string) => {
  await userEvent.setup().press(screen.getByText(name));
};
/** Closes the sheet on what was changed in it. */
const keep = async () => {
  await press(barcodeTestIDs.scannedProductSave);
  await act(async () => undefined);
};
const putIn = async (control: string, place: string) => {
  await userEvent
    .setup()
    .press(within(screen.getByTestId(control)).getByText(place));
};

/** Adds the list to the pantry: one product by itself, several in one request. */
const save = async (server: EdgeServer, products: number) => {
  const sent = addRequests(server).length;
  await press(barcodeTestIDs.scanSave);
  await settled();
  expect(
    addRequests(server)
      .slice(sent)
      .map(stacks => stacks.length),
  ).toEqual([products]);
};

/** One package of the product a barcode was found as, under its row's id. */
const onePackageOf = (code: string, { record }: ProductSeed) =>
  expect.objectContaining({
    id: rowId(code),
    item: { variationId: record?.id },
    stockAmount: { packages: { count: 1, unit: { id: 'unit-pc' } } },
  });

beforeEach(() => {
  jest.clearAllMocks();
  useStore.setState({
    pendingPantryScrollToTop: false,
    isOnline: true,
    apiReachable: true,
  });
});

describe('a list with nothing to correct', () => {
  // A size belongs to the record the add names, and one sent beside it would
  // read as the person's; a date left blank is the server's to estimate.
  it('is added in one press, each product by its record alone', async () => {
    scanned(TOMATO_CODE, BEANS_CODE, TOMATO_CODE, TOMATO_CODE);
    const { server } = await openFound(2);
    expect(row(TOMATO_CODE).getByText('400 g')).toBeVisible();
    expect(screen.getByText(t('scanList.add', { count: 4 }))).toBeVisible();

    await save(server, 2);

    const [tomatoes, beans] = addsSent(server);
    expect(tomatoes).toMatchObject({
      id: rowId(TOMATO_CODE),
      pantryId: PANTRY_ID,
      item: { variationId: 'record-tomatoes' },
      stockAmount: { packages: { count: 3, unit: { id: 'unit-pc' } } },
      today: todayKey(),
    });
    for (const unasked of ['expiresOn', 'storage', 'measurementProfile']) {
      expect(tomatoes?.[unasked]).toBeUndefined();
    }
    expect(beans).toEqual(onePackageOf(BEANS_CODE, BEANS));
    expect(screen.getByText(PANTRY)).toBeVisible();
    expect(useStore.getState().pendingPantryScrollToTop).toBe(true);
    expect(saidRecorded()).toEqual([t('scanList.saved', { count: 2 })]);
    expect(counted('scan_list_saved')).toEqual([
      { packages: 4, corrected: 0, unnamed: 0 },
    ]);
  });

  it('says of a single product what any add says', async () => {
    scanned(TOMATO_CODE);
    const { server } = await openFound(1);

    await save(server, 1);

    expect(saidRecorded()).toEqual([
      expect.stringMatching(/^Tomatoes: 1 pc \| Added to your pantry/),
    ]);
  });

  // A "6 x 250 ml" pack is six cans of 250 ml, never one of 1500 ml.
  it('adds two packs of six as twelve, each one piece’s size', async () => {
    scanned(TOMATO_CODE, TOMATO_CODE);
    const { server } = await openFound(1, {
      server: anApiKnowing({ [TOMATO_CODE]: SIX_PACK }),
    });

    await save(server, 1);

    expect(addsSent(server)).toMatchObject([
      {
        stockAmount: {
          packages: {
            count: 12,
            unit: { id: 'unit-can' },
            size: { value: 250, unit: { id: 'unit-ml' } },
          },
        },
      },
    ]);
  });

  it('adds one no record is known for by its item', async () => {
    scanned(BEANS_CODE);
    const { server } = await openFound(1, {
      server: anApiKnowing({
        [BEANS_CODE]: { id: 'item-beans', name: 'Beans' },
      }),
    });

    await save(server, 1);

    expect(addsSent(server)[0]?.item).toEqual({ id: 'item-beans' });
  });

  it('keeps two sizes of one item at their own', async () => {
    scanned(TOMATO_CODE, BEANS_CODE);
    await openFound(2, {
      server: anApiKnowing({
        [TOMATO_CODE]: TOMATOES,
        [BEANS_CODE]: {
          ...TOMATOES,
          record: { id: 'record-tomatoes-800' },
          packageSize: { value: 800, unit: 'g' },
        },
      }),
    });

    expect(row(TOMATO_CODE).getByText('400 g')).toBeVisible();
    expect(row(BEANS_CODE).getByText('800 g')).toBeVisible();
  });
});

describe('a correction', () => {
  it('changes a count in its row', async () => {
    scanned(TOMATO_CODE, BEANS_CODE);
    const { server } = await openFound(2);

    setCount(TOMATO_CODE, '4');
    await press(
      kitTestIDs.amountIncrease(
        barcodeTestIDs.scannedRowCount(rowId(BEANS_CODE)),
      ),
    );
    await save(server, 2);

    expect(addsSent(server)).toMatchObject([
      { stockAmount: { packages: { count: 4 } } },
      { stockAmount: { packages: { count: 2 } } },
    ]);
    expect(counted('scan_list_saved')).toEqual([
      { packages: 6, corrected: 2, unnamed: 0 },
    ]);
  });

  it('gives a product the date on its label and the size it holds', async () => {
    scanned(TOMATO_CODE);
    const { server } = await openFound(1);

    await openProduct('Tomatoes');
    const user = userEvent.setup();
    await user.press(screen.getByText(t('instructions.expiryOptional')));
    await user.press(
      screen.getByTestId(
        `${kitTestIDs.datePickerCalendar(
          barcodeTestIDs.scanExpiry,
        )}.day_${todayKey()}`,
      ),
    );
    type(barcodeTestIDs.scanAmountSize, '500');
    await keep();
    expect(row(TOMATO_CODE).getByText(/^500 g · /)).toBeVisible();
    await save(server, 1);

    expect(addsSent(server)).toMatchObject([
      {
        expiresOn: todayKey(),
        stockAmount: {
          packages: {
            count: 1,
            unit: { id: 'unit-pc' },
            size: { value: 500, unit: { id: 'unit-g' } },
          },
        },
      },
    ]);
  });

  it('puts the whole list in the freezer, and one product in the fridge', async () => {
    scanned(TOMATO_CODE, BEANS_CODE);
    const { server } = await openFound(2);

    await putIn(barcodeTestIDs.scanListPlace, t('storageState.FROZEN'));
    await openProduct('Beans');
    await putIn(
      barcodeTestIDs.scannedProductPlace,
      t('storageState.REFRIGERATED'),
    );
    await keep();
    expect(
      row(BEANS_CODE).getByText(new RegExp(t('storageState.REFRIGERATED'))),
    ).toBeVisible();
    await save(server, 2);

    expect(addsSent(server)).toMatchObject([
      { storage: { storageState: 'FROZEN' } },
      { storage: { storageState: 'REFRIGERATED' } },
    ]);
  });

  it('takes a product out', async () => {
    scanned(TOMATO_CODE, BEANS_CODE);
    const { server } = await openFound(2);

    await press(barcodeTestIDs.scannedRowTakeOut(rowId(TOMATO_CODE)));
    expect(toastService.success).toHaveBeenCalledWith(
      t('scanList.takenOut', { name: 'Tomatoes' }),
      expect.anything(),
    );
    jest.mocked(toastService.success).mockClear();
    await save(server, 1);

    expect(addsSent(server)).toEqual([onePackageOf(BEANS_CODE, BEANS)]);
  });

  // A package is whole: a part of one is an amount, stated with no size.
  it('is refused on its field while it cannot be recorded', async () => {
    scanned(TOMATO_CODE);
    await openFound(1);

    await openProduct('Tomatoes');
    type(barcodeTestIDs.scanAmountQuantity, '1 1/2');
    await keep();

    expect(screen.getByText(t('packageSize.wholePackages'))).toBeVisible();
  });

  it('asks what each one holds of a count, and not of a measure', async () => {
    scanned(TOMATO_CODE);
    await openFound(1);

    await openProduct('Tomatoes');
    expect(screen.getByTestId(barcodeTestIDs.scanAmountSize)).toBeVisible();
    type(barcodeTestIDs.scanAmountUnit, 'g');

    expect(screen.queryByTestId(barcodeTestIDs.scanAmountSize)).toBeNull();
  });

  // What each one holds may be typed rather than picked: the text names a unit.
  describe('with a unit typed, not picked', () => {
    const eachHolds = async (size: string, unit: string) => {
      await openProduct('Beans');
      type(barcodeTestIDs.scanAmountSize, size);
      type(barcodeTestIDs.scanAmountSizeUnit, unit);
      await keep();
    };

    // A count inside a package is what it is used by: 12 cans a case. The
    // device holds the can under its own name only.
    it.each([
      ['a plural the device knows', 'cans', 0],
      ['a spelling only the API knows', 'lattine', 1],
    ])('takes %s', async (_what, unit, asked) => {
      scanned(BEANS_CODE);
      const { server } = await openFound(1, {
        server: anApiKnowing(SHELF).answers(GetUnitBySymbolDocument, {
          unitBySymbol: { id: 'unit-can' },
        }),
      });

      await eachHolds('12', unit);
      await save(server, 1);

      expect(addsSent(server)).toMatchObject([
        {
          stockAmount: { packages: { count: 1, unit: { id: 'unit-pc' } } },
          measurementProfile: {
            portionUnit: { id: 'unit-can' },
            portionsPerTrackingUnit: 12,
          },
        },
      ]);
      expect(server.requestsFor(GetUnitBySymbolDocument)).toHaveLength(asked);
    });

    it('says so on the field where it names none, until the size goes', async () => {
      scanned(BEANS_CODE);
      await openFound(1, {
        server: anApiKnowing(SHELF).answers(GetUnitBySymbolDocument, {
          unitBySymbol: null,
        }),
      });

      await eachHolds('12', 'flurb');
      const unitRequired = t('packageSize.unitRequired');
      expect(screen.getByText(unitRequired)).toBeVisible();

      type(barcodeTestIDs.scanAmountSize, '');
      await act(async () => undefined);
      expect(screen.queryByText(unitRequired)).toBeNull();
    });
  });
});

describe('what the pantry holds already', () => {
  const HELD: PantryItemSeed = {
    id: 'stack-tomatoes',
    name: 'Tomatoes',
    item: { id: 'item-tomatoes' },
    quantity: 2,
    unit: { symbol: 'pc' },
    storageState: 'AMBIENT',
  };
  const NOW = new Date().toISOString();
  const LAST_YEAR = '2025-03-01T12:00:00.000Z';

  it('is said of a product the add joins, and in another place where', async () => {
    scanned(TOMATO_CODE);
    await openFound(1, { seed: aKitchen({ items: [HELD] }) });
    const joins = { amount: '1 pc of 400 g', held: '2 pc' };
    expect(
      screen.getByText(t('barcode.amount.joinsHeld', joins)),
    ).toBeVisible();

    await putIn(barcodeTestIDs.scanListPlace, t('storageState.FROZEN'));

    expect(
      screen.getByText(
        t('scanList.joinsIn', {
          ...joins,
          place: t('storageState.AMBIENT'),
        }),
      ),
    ).toBeVisible();
  });

  it.each([
    ['today', [{ id: 'new', quantity: 2, createdAt: NOW }]],
    [
      'again today, after it had run out',
      [
        {
          id: 'old',
          quantity: 0,
          status: 'DEPLETED' as const,
          createdAt: LAST_YEAR,
          depletedAt: LAST_YEAR,
        },
        { id: 'new', quantity: 2, createdAt: NOW },
      ],
    ],
  ])('says so of food added %s', async (_when, batches) => {
    scanned(TOMATO_CODE);
    await openFound(1, {
      seed: aKitchen({
        items: [{ ...HELD, createdAt: batches[0]?.createdAt, batches }],
      }),
    });

    expect(
      screen.getByText(new RegExp(`${t('scanList.addedToday')}$`)),
    ).toBeVisible();
  });

  it('is only where the food goes, once it has run out', async () => {
    const server = anApiKnowing(SHELF).answers(CreatePantryItemDocument, {
      createPantryItem: {
        __typename: 'CreatePantryItemPayload',
        // The server adds to the row the food had.
        pantryItem: {
          id: HELD.id,
          version: 2,
          pantryId: PANTRY_ID,
          itemName: HELD.name,
          ...holds(1, 'unit-pc'),
        },
      },
    });
    scanned(TOMATO_CODE);
    await openFound(1, {
      server,
      seed: aKitchen({ items: [{ ...HELD, quantity: 0 }] }),
    });
    const place = t('storageState.AMBIENT');
    expect(screen.queryByText(/0 pc/)).toBeNull();
    expect(
      screen.queryByText(t('scanList.goesWhereKept', { place })),
    ).toBeNull();

    await putIn(barcodeTestIDs.scanListPlace, t('storageState.REFRIGERATED'));
    expect(
      screen.getByText(t('scanList.goesWhereKept', { place })),
    ).toBeVisible();
    await save(server, 1);

    expect(
      renderHook(() => usePantryItemsIn(PANTRY_ID)).result.current,
    ).toMatchObject([{ id: HELD.id, heldQuantity: 1 }]);
  });

  // Opened from a cold start, the pantry's rows land after the list.
  it('is said once the pantry has loaded, keeping a count changed meanwhile', async () => {
    scanned(TOMATO_CODE);
    await openFound(1, { seed: [KITCHEN_UNITS] });
    setCount(TOMATO_CODE, '3');

    act(() => aPantry({ id: PANTRY_ID, items: [HELD] }).land());
    await act(async () => undefined);

    expect(countOf(TOMATO_CODE)).toBe('3');
    expect(screen.getByText(/2 pc/)).toBeVisible();
  });
});

describe('a package nobody knows', () => {
  it('waits for a name while ten others are added, then goes with its barcode', async () => {
    const codes = Array.from({ length: 10 }, (_, at) => `80000000000${at}0`);
    scanned(JAM_CODE, ...codes);
    const { server } = await openFound(12, {
      server: anApiKnowing(
        Object.fromEntries(
          codes.map((code, at) => [
            code,
            {
              id: `item-${at}`,
              name: `Product ${at}`,
              record: { id: `record-${at}` },
            },
          ]),
        ),
      ),
    });
    expect(screen.getByText(t('scanList.needsName'))).toBeVisible();

    await save(server, 10);
    expect(saidRecorded()).toEqual([
      `${t('scanList.saved', { count: 10 })} | ${t('scanList.stillNeedsName', {
        count: 1,
      })}`,
    ]);
    expect(counted('scan_list_saved')).toEqual([
      { packages: 10, corrected: 0, unnamed: 1 },
    ]);

    await act(async () => {
      navigationRef.navigate('Barcode', {
        screen: 'ScanReview',
        params: { pantryId: PANTRY_ID },
      });
    });
    expect(screen.queryByText('Product 0')).toBeNull();
    // Adding it asks for the name alone.
    await press(barcodeTestIDs.scanSave);
    expect(screen.queryByTestId(barcodeTestIDs.scanAmountQuantity)).toBeNull();
    type(barcodeTestIDs.scannedProductName, 'Plum jam');
    await keep();
    expect(row(JAM_CODE).getByText('Plum jam')).toBeVisible();
    await save(server, 1);

    expect(addsSent(server)[10]).toMatchObject({
      id: rowId(JAM_CODE),
      item: {
        inline: {
          id: expect.any(String),
          name: 'Plum jam',
          upc: JAM_CODE,
        },
      },
      stockAmount: { packages: { count: 1, unit: { id: 'unit-pc' } } },
    });
  });

  it('is not named with nothing', async () => {
    scanned(JAM_CODE);
    await openFound(2);

    await press(barcodeTestIDs.scanSave);
    await keep();

    expect(screen.getByText(t('errors.itemNameRequired'))).toBeVisible();
  });
});

describe('with no connection', () => {
  it('keeps what was counted, and names it once the connection is back', async () => {
    goOffline();
    const others = Array.from({ length: 9 }, (_, at) => `70000000000${at}0`);
    scanned(TOMATO_CODE, BEANS_CODE, ...others, TOMATO_CODE);
    const { server } = await openReview({
      server: anApiKnowing({
        ...SHELF,
        ...Object.fromEntries(
          others.map((code, at) => [
            code,
            { id: `item-${at}`, name: `Product ${at}` },
          ]),
        ),
      }),
    });
    expect(row(TOMATO_CODE).getByText(t('scanList.waiting'))).toBeVisible();
    expect(server.requestsFor(ItemByLookupDocument)).toEqual([]);

    comeBackOnline();
    await server.answered(ItemByLookupDocument, 11);

    expect(row(TOMATO_CODE).getByText('Tomatoes')).toBeVisible();
    expect(countOf(TOMATO_CODE)).toBe('2');
    expect(countOf(BEANS_CODE)).toBe('1');
    expect(codesLookedUp(server)).toHaveLength(11);
  });

  it('adds one named by hand, sent with its barcode later', async () => {
    scanned(JAM_CODE);
    const { server } = await openReview({ realLinks: true });
    await server.answered(ItemByLookupDocument, 2);
    goOffline();

    await openProduct(JAM_CODE);
    type(barcodeTestIDs.scannedProductName, 'Plum jam');
    await keep();
    await press(barcodeTestIDs.scanSave);
    expect(screen.getByText(PANTRY)).toBeVisible();
    expect(addsSent(server)).toEqual([]);

    comeBackOnline();
    await queueDrained();
    expect(addsSent(server)).toMatchObject([
      { item: { inline: { name: 'Plum jam', upc: JAM_CODE } } },
    ]);
  });

  it('offers to look one up again that got no answer', async () => {
    scanned(TOMATO_CODE);
    const { server } = await openFound(1, {
      server: anApiKnowing(SHELF).fails(
        ItemByLookupDocument,
        new Error('Network request failed'),
        { times: 1 },
      ),
    });
    expect(screen.getByText(t('scanList.lookupFailed'))).toBeVisible();

    await userEvent.setup().press(screen.getByText(t('labels.tryAgain')));
    await server.answered(ItemByLookupDocument, 2);

    expect(screen.getByText('Tomatoes')).toBeVisible();
  });
});

describe('what the household avoids', () => {
  const SAM: HomeMemberSeed = {
    userId: 'u-sam',
    name: 'Sam',
    restrictions: [
      { id: 'r-peanut', intolerance: 'PEANUT', severity: 'ALLERGY' },
    ],
  };
  const caveat = t('dietaryAlerts.checkLabel');

  it('is one mark beside the product’s size, and a pop-up says what and whom it concerns', async () => {
    scanned(BEANS_CODE);
    await openFound(1, {
      server: anApiKnowing({
        [BEANS_CODE]: {
          ...BEANS,
          allergyOf: [
            { memberId: 'member-home-1-u-sam', intolerance: 'PEANUT' },
            { memberId: 'member-home-1-u-sam', intolerance: 'SOY' },
            { memberId: 'member-home-1-u-ana', intolerance: 'PEANUT' },
          ],
        },
      }),
      seed: aKitchen({
        members: [SAM, { ...SAM, userId: 'u-ana', name: 'Ana' }],
      }),
    });
    expect(screen.getAllByText(caveat)).toHaveLength(1);

    expect(
      row(BEANS_CODE).getByText(
        t('dietaryAlerts.andMore', {
          label: t('dietaryProfile.avoidSeverity.allergy'),
          count: 2,
        }),
      ),
    ).toBeVisible();

    await openProduct('Beans');
    expect(screen.queryByText('Sam')).toBeNull();
    await press(barcodeTestIDs.householdAlerts);
    expect(
      screen
        .getAllByText(/^(Contains .*|Sam|Ana)$/)
        .map(node => node.props.children),
    ).toEqual(['Contains Peanut', 'Sam', 'Ana', 'Contains Soy', 'Sam']);
  });

  it('says nothing where nobody avoids anything', async () => {
    scanned(BEANS_CODE);
    await openFound(1);

    expect(screen.queryByText(caveat)).toBeNull();
  });

  it('keeps its word of caution while nothing can be looked up', async () => {
    goOffline();
    scanned(BEANS_CODE, TOMATO_CODE);
    await openReview({ seed: aKitchen({ members: [SAM] }) });

    expect(screen.getAllByText(caveat)).toHaveLength(1);
  });
});

describe('a product the server refuses', () => {
  /** Refuses the tomatoes until they come with a size of the person's own. */
  const refusingTheSize = () =>
    anApiKnowing(SHELF, stack => {
      const sent = JSON.stringify(stack);
      return sent.includes('record-tomatoes') && !sent.includes('"size"')
        ? { code: 'VALIDATION_FAILED', path: 'stockAmount.packages.size' }
        : null;
    });
  const REASON = t('errors.field.stockAmountPackagesSize');

  it('comes back with its reason, and goes alone once corrected', async () => {
    scanned(TOMATO_CODE, BEANS_CODE);
    const { server } = await openFound(2, { server: refusingTheSize() });

    await save(server, 2);
    expect(screen.getByText(PANTRY)).toBeVisible();
    const [message, options] =
      jest.mocked(toastService.warning).mock.lastCall ?? [];
    expect(message).toBe(t('scanList.refused', { count: 1 }));

    await act(async () => options?.action?.onPress());
    await settled();
    expect(screen.getByText(REASON)).toBeVisible();
    expect(screen.queryByText('Beans')).toBeNull();

    await openProduct('Tomatoes');
    // On the list's row and on the sheet's field, which a change to it clears.
    expect(screen.getAllByText(REASON)).toHaveLength(2);
    type(barcodeTestIDs.scanAmountSize, '500');
    expect(screen.getAllByText(REASON)).toHaveLength(1);
    await keep();
    await save(server, 1);

    const sent = addsSent(server);
    expect(sent.map(({ id }) => id)).toEqual([
      rowId(TOMATO_CODE),
      rowId(BEANS_CODE),
      rowId(TOMATO_CODE),
    ]);
    expect(screen.getByText(PANTRY)).toBeVisible();
  });

  it('comes back too when it was refused after waiting for a connection, each for its own reason', async () => {
    scanned(TOMATO_CODE, BEANS_CODE, WATER_CODE);
    const refusedOn = new Map([
      [rowId(TOMATO_CODE), 'stockAmount.packages.unit'],
      [rowId(BEANS_CODE), 'stockAmount'],
    ]);
    const { server } = await openReview({
      server: anApiKnowing({ ...SHELF, [WATER_CODE]: SIX_PACK }, ({ id }) => {
        const path = refusedOn.get(String(id));
        return path ? { code: 'VALIDATION_FAILED', path } : null;
      }),
      realLinks: true,
    });
    await server.answered(ItemByLookupDocument, 3);
    goOffline();
    await press(barcodeTestIDs.scanSave);
    expect(screen.getByText(PANTRY)).toBeVisible();
    expect(addRequests(server)).toEqual([]);

    comeBackOnline();
    await queueDrained();
    expect(addRequests(server)).toMatchObject([
      [TOMATO_CODE, BEANS_CODE, WATER_CODE].map(code => ({ id: rowId(code) })),
    ]);
    await act(async () => {
      navigationRef.navigate('Barcode', {
        screen: 'ScanReview',
        params: { pantryId: PANTRY_ID },
      });
    });
    await settled();

    expect(screen.getByText(t('scanList.notSaved'))).toBeVisible();
    expect(row(TOMATO_CODE).getByText(t('errors.field.unit'))).toBeVisible();
    expect(
      row(BEANS_CODE).getByText(t('errors.field.stockAmount')),
    ).toBeVisible();
    expect(screen.queryByText('Sparkling water')).toBeNull();

    // Touching the list takes both back from the queue.
    await press(barcodeTestIDs.scannedRowTakeOut(rowId(TOMATO_CODE)));
    expect(
      row(BEANS_CODE).getByText(t('errors.field.stockAmount')),
    ).toBeVisible();
  });
});

describe('leaving the list', () => {
  it('goes back to the camera it was opened over', async () => {
    scanned(TOMATO_CODE);
    renderScreenOnDevice(
      createNativeStackNavigator({
        screens: {
          BarcodeScanner: standIn,
          ScanReview: barcodeScreens.ScanReview,
        },
      }),
      { name: 'Barcode', params: { screen: 'BarcodeScanner' } },
      {
        from: { name: 'Home' },
        seed: aKitchen(),
        link: new EdgeServer().holds(ItemByLookupDocument).link,
      },
    );
    await act(async () => {
      navigationRef.navigate('Barcode', {
        screen: 'ScanReview',
        params: { pantryId: PANTRY_ID },
      });
    });
    expect(screen.queryByTestId(barcodeTestIDs.scanMore)).toBeNull();

    await press(kitTestIDs.headerBackButton);

    expect(screen.getByText(standInText('BarcodeScanner'))).toBeVisible();
  });

  it('scans more, or goes back to the pantry it was opened from', async () => {
    scanned(TOMATO_CODE);
    await openFound(1);

    await press(barcodeTestIDs.scanMore);
    expect(
      screen.getByText(
        standInText('BarcodeScanner', {
          source: 'pantry',
          pantryId: PANTRY_ID,
        }),
      ),
    ).toBeVisible();
    act(() => navigationRef.goBack());
    await press(kitTestIDs.headerCloseButton);

    expect(screen.getByText(standInText('Home'))).toBeVisible();
  });

  it('opens a product’s page, with the list to come back to', async () => {
    scanned(TOMATO_CODE);
    await openFound(1);

    await openProduct('Tomatoes');
    await press(barcodeTestIDs.scannedProductAbout);

    expect(
      screen.getByText(
        standInText('SearchResults', {
          barcode: TOMATO_CODE,
          format: 'ean-13',
          source: 'pantry',
          pantryId: PANTRY_ID,
          isListed: true,
        }),
      ),
    ).toBeVisible();
  });

  it('discards it only once asked', async () => {
    scanned(TOMATO_CODE, TOMATO_CODE);
    const { server } = await openFound(1);

    await press(barcodeTestIDs.scanReviewMenu);
    await userEvent.setup().press(screen.getByText(t('scanList.discard')));
    const [title, body, buttons] =
      jest.mocked(alertService.alert).mock.lastCall ?? [];
    expect([title, body]).toEqual([
      t('scanList.discardTitle'),
      t('scanList.discardBody', { count: 2 }),
    ]);
    expect(row(TOMATO_CODE).getByText('Tomatoes')).toBeVisible();

    act(() => buttons?.at(-1)?.onPress?.());
    expect(screen.getByText(PANTRY)).toBeVisible();
    expect(counted('scan_list_discarded')).toEqual([{ packages: 2 }]);
    expect(addsSent(server)).toEqual([]);
  });

  it('offers the camera with nothing in it', async () => {
    await openReview();

    expect(screen.getByText(t('scanList.emptyTitle'))).toBeVisible();
    expect(screen.queryByTestId(barcodeTestIDs.scanSave)).toBeNull();
  });
});
