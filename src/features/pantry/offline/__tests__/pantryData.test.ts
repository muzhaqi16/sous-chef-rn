import { act } from '@testing-library/react-native';
import type { DocumentNode } from 'graphql';
import { anAccount } from '#/test-utils/builders/account';
import {
  aPantry,
  aPantryItem,
  aPantryItemBatch,
  type PantryItemSeed,
} from '#/test-utils/builders/pantry';
import { aRefusal } from '#/test-utils/builders/edgeServer';
import {
  EdgeServer,
  queueDrained,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { aDeviceProfile } from '#/test-utils/builders/deviceProfile';
import { theKitchenUnits } from '#/test-utils/builders/reference';
import { seedDevice } from '#/test-utils/builders/seed';
import { feedEngine } from '#apollo/feed/feedEngine';
import type { SettleStatus } from '#apollo/utils/settleMutation';
import type {
  PantryItem,
  PantryItemChanges,
} from '#entities/pantryItem/domain/pantryItem';
import {
  countOfPieces,
  type FoundStock,
  type StockCount,
  WITH_THE_REST,
} from '#entities/pantryItem/domain/stockCount';
import {
  usePantryItem,
  usePantryItemBatch,
  useStockDays,
} from '#entities/pantryItem/pantryItemData';
import {
  AdjustPantryItemQuantityDocument,
  CorrectPantryItemPackageSizeDocument,
  CreatePantryItemUsageDocument,
  UpdatePantryDocument,
  UpdatePantryItemDocument,
  WastePantryItemBatchDocument,
} from '#features/pantry/graphql/pantry.generated';
import { ChangePantryItemItemDocument } from '#features/pantry/hooks/mutations/useMovePantryItem.generated';
import { useRecordPantryUsage } from '#features/pantry/hooks/mutations/useRecordPantryUsage';
import { useWastePantryItemBatch } from '#features/pantry/hooks/mutations/useWastePantryItemBatch';
import { usePantryBatchHistory } from '#features/pantry/hooks/usePantryBatchHistory';
import { RecordPantryStockCheckDocument } from '#features/pantry/hooks/useStockCheck.generated';
import { useChangesNotSaved } from '#features/profile/hooks/useChangesNotSaved';
import { usePantryRead } from '#features/pantry/hooks/usePantryRead';
import type { PackageSizeCorrectionInput } from '#features/pantry/types';
import { translateIn } from '#i18n';
import { alertService } from '#services/alertService';
import { useStore } from '#store';
import { addDaysToKey } from '#domain/dateKey';
import { todayKey } from '#utils/dateUtils';
import {
  useCorrectPackageSize,
  useCountPantryItem,
  useMovePantryItem,
  useSavePantry,
  useUpdatePantryItem,
} from '../pantryData';
import { useRecordStockCheck, useStacksLeftToCheck } from '../stockCheckData';

const t = translateIn('pantry');

/** Two jars of honey, the open one 16 of its 32 oz, held at version 3. */
const jars = (over: Partial<PantryItemSeed> = {}) =>
  aPantryItem({
    id: 'jars',
    version: 3,
    quantity: 2,
    unit: { symbol: 'jar' },
    netWeight: 32,
    netWeightUnit: { symbol: 'oz', type: 'WEIGHT' },
    remainingNetWeight: 16,
    batches: [
      aPantryItemBatch({ id: 'b1', netWeight: 32, remainingNetWeight: 16 }),
    ],
    ...over,
  });

const held = (over: Partial<PantryItemSeed> = {}) =>
  aPantry({ id: 'p1', items: [jars(over)] });

/** The writes, and the jars and their open batch as the device shows them. */
function onDevice(
  server = new EdgeServer(),
  seed = [held()],
  realLinks = false,
) {
  return renderHookOnDevice(
    () => ({
      ...useCountPantryItem(),
      ...useCorrectPackageSize(),
      ...useMovePantryItem(),
      ...useSavePantry(),
      ...useUpdatePantryItem(),
      stack: usePantryItem('jars'),
      batch: usePantryItemBatch('b1'),
      days: useStockDays('jars'),
    }),
    { seed, link: server.link, realLinks },
  ).result;
}

type Writes = ReturnType<typeof onDevice>['current'];

const resize = (
  over: Partial<PackageSizeCorrectionInput> = {},
): PackageSizeCorrectionInput => ({
  amount: 22,
  unitId: 'unit-oz',
  unitType: 'WEIGHT',
  reason: 'Label misread',
  ...over,
});
const correct = (writes: Writes, over?: Partial<PackageSizeCorrectionInput>) =>
  writes.correctPackageSize('jars', 'b1', resize(over));

const oneAndAHalf = {
  count: { packages: countOfPieces(1.5) },
  found: WITH_THE_REST,
};

beforeEach(() => {
  jest.clearAllMocks();
});

describe('a latest write', () => {
  it.each([
    {
      write: 'a count',
      document: AdjustPantryItemQuantityDocument,
      send: (writes: Writes) =>
        writes.countStock('jars', { ...oneAndAHalf, note: 'Recount' }),
      sent: {
        input: {
          id: 'jars',
          packages: {
            fullPackages: 1,
            openPackage: { value: 0.5, unit: { id: 'unit-jar' } },
          },
          reason: 'Recount',
          version: 4,
        },
      },
    },
    {
      write: 'a package size correction',
      document: CorrectPantryItemPackageSizeDocument,
      send: (writes: Writes) => correct(writes),
      sent: {
        input: {
          batchId: 'b1',
          correction: {
            packageSize: { value: 22, unit: { id: 'unit-oz' } },
          },
          reason: 'Label misread',
          version: 4,
          // Without the key a queued replay writes the history row twice.
        },
      },
    },
    {
      write: 'a move onto another item',
      document: ChangePantryItemItemDocument,
      send: (writes: Writes) =>
        writes.moveToItem(
          'jars',
          { id: 'produce-honey', name: 'Raw honey' },
          () => undefined,
        ),
      sent: {
        input: {
          id: 'jars',
          itemId: 'produce-honey',
          version: 4,
        },
      },
    },
    {
      write: 'an edit',
      document: UpdatePantryItemDocument,
      send: (writes: Writes) =>
        writes.updatePantryItem('jars', { name: 'Clover honey' }),
      sent: {
        input: {
          id: 'jars',
          version: 4,
          itemName: 'Clover honey',
        },
      },
    },
  ])(
    'sends $write at the version the device holds as it sends',
    async ({ document, send, sent }) => {
      const server = new EdgeServer();
      const writes = onDevice(server);
      act(() => {
        seedDevice(held({ version: 4 }));
      });

      act(() => {
        void send(writes.current);
      });
      await server.receives(document);

      expect(server.requestsFor(document)).toEqual([sent]);
    },
  );

  it.each([
    {
      write: 'count',
      send: (writes: Writes) => writes.countStock('jars', oneAndAHalf),
      failed: expect.objectContaining({ status: 'failed' }),
      title: () => t('labels.error'),
      body: () => t('stockCount.failed'),
    },
    {
      write: 'move',
      send: (writes: Writes) =>
        writes.moveToItem(
          'jars',
          { id: 'produce-honey', name: 'Raw honey' },
          () => undefined,
        ),
      failed: { status: 'failed' },
      title: () => t('relinkItem.failedTitle'),
      body: () => t('relinkItem.failedBody'),
    },
    {
      write: 'pantry save',
      send: (writes: Writes) =>
        writes.savePantry('p1', { name: 'Larder', description: '' }),
      failed: false,
      title: () => t('labels.error'),
      body: () => t('errors.saveSettingsFailed'),
    },
    {
      write: 'edit',
      send: (writes: Writes) =>
        writes.updatePantryItem('jars', { name: 'Clover honey' }),
      failed: false,
      title: () => t('labels.error'),
      body: () => t('errors.updateItemFailed'),
    },
  ])(
    'sends no $write of a stack the device does not hold, and says it failed',
    async ({ send, failed, title, body }) => {
      const server = new EdgeServer();
      const writes = onDevice(server, []);

      let outcome: unknown;
      await act(async () => {
        outcome = await send(writes.current);
      });

      expect(outcome).toEqual(failed);
      expect(server.received).toEqual([]);
      expect(alertService.alert).toHaveBeenCalledWith(title(), body());
    },
  );

  it('sends no correction for a stack the device does not hold, and says why for its field', async () => {
    const server = new EdgeServer();
    const writes = onDevice(server, []);

    let refused: string | null | undefined;
    await act(async () => {
      refused = await correct(writes.current);
    });

    expect(refused).toBe(t('errors.correctWeightFailed'));
    expect(server.received).toEqual([]);
    expect(alertService.alert).not.toHaveBeenCalled();
  });
});

describe('a pantry save', () => {
  const larder = (version: number) =>
    aPantry({ id: 'p1', name: 'Kitchen', description: 'Main', version });

  it('shows the new name at once, and sends it at the version the device holds as it sends', async () => {
    const server = new EdgeServer();
    const { result } = renderHookOnDevice(
      () => ({ ...useSavePantry(), pantry: usePantryRead('p1').data }),
      { seed: [larder(5)], link: server.link },
    );
    act(() => {
      seedDevice(larder(6));
    });

    act(() => {
      void result.current.savePantry('p1', { name: 'Larder', description: '' });
    });
    await server.receives(UpdatePantryDocument);

    expect(server.requestsFor(UpdatePantryDocument)).toEqual([
      { input: { id: 'p1', name: 'Larder', description: '', version: 6 } },
    ]);
    expect(result.current.pantry).toMatchObject({
      name: 'Larder',
      description: '',
    });
  });
});

describe('a count', () => {
  const CANS = {
    quantity: 3,
    unit: { symbol: 'can' },
    expiresOn: '2030-01-05',
  };
  const BAGS = {
    unit: { symbol: 'bag' },
    netWeight: 500,
    netWeightUnit: { symbol: 'g', type: 'WEIGHT' },
  } as const;
  const RICE = {
    quantity: 500,
    unit: { symbol: 'g', type: 'WEIGHT' },
  } as const;
  const NONE_OPEN = { value: 0, of: 'package' } as const;
  const cans = (full: number): StockCount => ({
    packages: { full, part: 0, open: NONE_OPEN },
  });
  const cansSent = (fullPackages: number) => ({
    packages: {
      fullPackages,
      openPackage: { value: 0, unit: { id: 'unit-can' } },
    },
  });
  const inUnit = (value: number, symbol: string) => ({
    value,
    unit: { id: `unit-${symbol}` },
  });

  it.each<{
    what: string;
    of: Partial<PantryItemSeed>;
    count: StockCount;
    found?: FoundStock;
    sends: Record<string, unknown>;
    shows: Partial<PantryItem>;
  }>([
    {
      what: 'one can fewer',
      of: CANS,
      count: cans(2),
      sends: cansSent(2),
      shows: { heldQuantity: 2, expiresOn: '2030-01-05' },
    },
    {
      what: 'two cans more, already here',
      of: CANS,
      count: cans(5),
      sends: { ...cansSent(5), found: { isCombined: true } },
      shows: { heldQuantity: 5, expiresOn: '2030-01-05' },
    },
    {
      what: 'two cans more, with a date of their own',
      of: CANS,
      count: cans(5),
      found: { from: 'here', expiresOn: '2030-01-02' },
      sends: {
        ...cansSent(5),
        found: { separate: { expiresOn: '2030-01-02' } },
      },
      shows: { heldQuantity: 5, expiresOn: '2030-01-02' },
    },
    {
      what: 'two cans more, just bought for $4.50',
      of: CANS,
      count: cans(5),
      found: { from: 'bought', paid: { amount: 4.5, currencyCode: 'USD' } },
      sends: {
        ...cansSent(5),
        found: {
          newStock: {
            today: todayKey(),
            totalPrice: { amount: '4.5', currencyCode: 'USD' },
          },
        },
      },
      // A purchase of its own, whose date the server estimates: the stack keeps its.
      shows: {
        heldQuantity: 5,
        expiresOn: '2030-01-05',
        activeBatchCount: 1,
      },
    },
    {
      what: 'two cans where none were recorded, dated by nobody',
      of: { ...CANS, quantity: 0, expiresOn: null },
      count: cans(2),
      sends: { ...cansSent(2), found: { separate: {} } },
      shows: { heldQuantity: 2, expiresOn: null },
    },
    {
      what: 'the open bag by what is in it',
      of: { ...BAGS, quantity: 2, remainingNetWeight: 1000 },
      count: {
        packages: { full: 1, part: 0.5, open: { value: 250, of: 'contents' } },
      },
      sends: { packages: { fullPackages: 1, openPackage: inUnit(250, 'g') } },
      shows: { heldQuantity: 1.5, remainingNetWeight: 750 },
    },
    {
      what: 'the open carton by its pieces',
      of: {
        quantity: 2,
        unit: { symbol: 'carton' },
        portionUnit: 'pc',
        portionsPerTrackingUnit: 12,
      },
      count: {
        packages: { full: 1, part: 0.5, open: { value: 6, of: 'portions' } },
      },
      sends: { packages: { fullPackages: 1, openPackage: inUnit(6, 'pc') } },
      shows: { heldQuantity: 1.5 },
    },
    {
      what: 'more of a weight, already here',
      of: RICE,
      count: { of: 'measure', amount: { quantity: 750, unitId: 'unit-g' } },
      sends: { quantity: inUnit(750, 'g'), found: { isCombined: true } },
      shows: { heldQuantity: 750 },
    },
    {
      what: 'less of a weight, in another unit of it',
      of: RICE,
      count: { of: 'measure', amount: { quantity: 0.25, unitId: 'unit-kg' } },
      sends: { quantity: inUnit(0.25, 'kg') },
      shows: { heldQuantity: 250 },
    },
    {
      what: 'the weight left in several part-used bags',
      of: { ...BAGS, quantity: 2, remainingNetWeight: 1000 },
      count: { of: 'contents', amount: { quantity: 750, unitId: 'unit-g' } },
      sends: { quantity: inUnit(2, 'bag'), remaining: inUnit(750, 'g') },
      shows: { remainingNetWeight: 750 },
    },
  ])(
    'of $what is sent as the API takes it, and shows at once',
    async ({ of, count, found = WITH_THE_REST, sends, shows }) => {
      const server = new EdgeServer().answers(
        AdjustPantryItemQuantityDocument,
        { adjustPantryItemQuantity: null },
      );
      const writes = onDevice(server, [
        aPantry({ id: 'p1', items: [aPantryItem({ id: 'jars', ...of })] }),
        theKitchenUnits(),
      ]);

      let status: SettleStatus | undefined;
      await act(async () => {
        const settled = await writes.current.countStock('jars', {
          count,
          found,
        });
        status = settled.status;
      });

      expect(status).toBe('queued');
      expect(server.requestsFor(AdjustPantryItemQuantityDocument)).toEqual([
        { input: { id: 'jars', reason: 'Count', version: 1, ...sends } },
      ]);
      expect(writes.current.stack).toMatchObject(shows);
    },
  );
});

interface Refusal {
  refused: string;
  server: () => EdgeServer;
  over: Partial<PackageSizeCorrectionInput>;
  why: () => string;
}

describe('a package size correction', () => {
  it('keeps the same fraction of the package: 16 of 32 oz becomes 11 of 22', async () => {
    const server = new EdgeServer();
    const writes = onDevice(server);

    act(() => {
      void correct(writes.current);
    });
    await server.receives(CorrectPantryItemPackageSizeDocument);

    expect(writes.current.batch).toMatchObject({
      netWeight: 22,
      remainingNetWeight: 11,
    });
  });

  it('shows a size stated in another weight as the batch records its own', async () => {
    const server = new EdgeServer();
    const writes = onDevice(server, [
      held({ netWeightUnit: { symbol: 'kg', type: 'WEIGHT' } }),
      theKitchenUnits(),
    ]);

    act(() => {
      void correct(writes.current, { amount: 16000, unitId: 'unit-g' });
    });
    await server.receives(CorrectPantryItemPackageSizeDocument);

    expect(writes.current.batch).toMatchObject({
      netWeight: 16,
      remainingNetWeight: 8,
    });
  });

  // The device holds no unit that says what an ounce is in grams.
  it('shows a size no held unit converts only once the server has', async () => {
    const server = new EdgeServer();
    const writes = onDevice(server);

    act(() => {
      void correct(writes.current, { amount: 624, unitId: 'unit-g' });
    });
    await server.receives(CorrectPantryItemPackageSizeDocument);

    expect(writes.current.batch).toMatchObject({
      netWeight: 32,
      remainingNetWeight: 16,
    });
  });

  it('defines what the stack is used by with a count it has not, leaving the batch alone', async () => {
    const server = new EdgeServer();
    const writes = onDevice(server);

    act(() => {
      void correct(writes.current, {
        amount: 10,
        unitId: 'unit-can',
        unitType: 'COUNT',
      });
    });
    await server.receives(UpdatePantryItemDocument);

    expect(server.requestsFor(UpdatePantryItemDocument)).toEqual([
      {
        input: {
          id: 'jars',
          version: 3,
          measurementProfile: {
            portionUnit: { id: 'unit-can' },
            portionsPerTrackingUnit: 10,
          },
        },
      },
    ]);
    expect(server.requestsFor(CorrectPantryItemPackageSizeDocument)).toEqual(
      [],
    );
    expect(writes.current.stack?.portionUnitId).toBe('unit-can');
    expect(writes.current.batch).toMatchObject({
      netWeight: 32,
      remainingNetWeight: 16,
    });
  });

  it('corrects the batch’s count when the stack is used by that unit', async () => {
    const server = new EdgeServer();
    const writes = onDevice(server, [held({ portionUnit: 'can' })]);

    act(() => {
      void correct(writes.current, {
        amount: 10,
        unitId: 'unit-can',
        unitType: 'COUNT',
      });
    });
    await server.receives(CorrectPantryItemPackageSizeDocument);

    expect(server.requestsFor(CorrectPantryItemPackageSizeDocument)).toEqual([
      {
        input: expect.objectContaining({
          batchId: 'b1',
          correction: { portionsPerTrackingUnit: 10 },
        }),
      },
    ]);
  });

  it.each<Refusal>([
    {
      refused: 'a size',
      server: () =>
        new EdgeServer().answers(CorrectPantryItemPackageSizeDocument, {
          correctPantryItemPackageSize: {
            __typename: 'ValidationError',
            code: 'VALIDATION_FAILED',
            message: 'raw server words',
            issues: [{ path: 'correction.packageSize' }],
          },
        }),
      over: {},
      why: () => t('errors.field.packageSize'),
    },
    {
      refused: 'a count the stack would be used by',
      server: () =>
        new EdgeServer().answers(UpdatePantryItemDocument, {
          updatePantryItem: {
            __typename: 'ValidationError',
            code: 'VALIDATION_FAILED',
            message: 'raw server words',
            issues: [{ path: 'measurementProfile' }],
          },
        }),
      over: { amount: 10, unitId: 'unit-can', unitType: 'COUNT' },
      why: () => t('errors.correctWeightFailed'),
    },
  ])(
    'puts the batch back on refusing $refused, and says why for its field',
    async ({ server, over, why }) => {
      const writes = onDevice(server());

      let refused: string | null | undefined;
      await act(async () => {
        refused = await correct(writes.current, over);
      });

      expect(refused).toBe(why());
      expect(writes.current.batch).toMatchObject({
        netWeight: 32,
        remainingNetWeight: 16,
      });
      expect(alertService.alert).not.toHaveBeenCalled();
    },
  );
});

describe('an edit of a stack', () => {
  /** The jars as they are kept and labelled, in a home with a chest freezer. */
  const labelled = aPantry({
    id: 'p1',
    locations: [{ id: 'loc-2', name: 'Chest freezer' }],
    items: [
      jars({
        name: 'Honey',
        brand: 'Acme',
        storageState: 'AMBIENT',
        condition: 'GOOD',
        storageLocation: 'Pantry shelf',
        storageNotes: 'Top shelf',
        tags: ['sweet'],
        minQuantity: 1,
        restockQuantity: 4,
        netWeight: 32,
        expiresOn: '2026-11-20',
        expiryKind: 'PERISHABLE_ESTIMATE',
      }),
    ],
  });

  const edit = (writes: Writes, changes: PantryItemChanges) =>
    writes.updatePantryItem('jars', changes);

  /** Edits and waits for the outcome, as the form does. */
  async function edited(writes: Writes, changes: PantryItemChanges) {
    let stands: boolean | undefined;
    await act(async () => {
      stands = await edit(writes, changes);
    });
    return stands;
  }

  it.each<{
    what: string;
    changes: PantryItemChanges;
    shows: Partial<PantryItem>;
  }>([
    {
      what: 'a new name',
      changes: { name: 'Clover honey' },
      shows: { name: 'Clover honey' },
    },
    {
      what: 'how it is kept',
      changes: { storageState: 'FROZEN' },
      shows: { storageState: 'FROZEN' },
    },
    {
      what: 'a condition',
      changes: { condition: 'FAIR' },
      shows: { condition: 'FAIR' },
    },
    {
      what: 'an expiry',
      changes: { expiresOn: '2026-12-24' },
      shows: { expiresOn: '2026-12-24' },
    },
    {
      what: 'a cleared expiry',
      changes: { expiresOn: null },
      shows: { expiresOn: null },
    },
    {
      what: 'tags',
      changes: { tags: ['sweet', 'raw'] },
      shows: { tags: ['sweet', 'raw'] },
    },
    {
      what: 'a low-stock threshold',
      changes: { minQuantity: 2.5 },
      shows: { minQuantity: 2.5 },
    },
    {
      what: 'a threshold typed in another unit, in the stack’s own',
      changes: { minQuantity: 96, levelUnitId: 'unit-oz' },
      shows: { minQuantity: 3 },
    },
    {
      what: 'a restock amount',
      changes: { restockQuantity: 6 },
      shows: { restockQuantity: 6 },
    },
    {
      what: 'notes',
      changes: { storageNotes: 'Door' },
      shows: { storageNotes: 'Door' },
    },
    {
      what: 'a typed location',
      changes: { location: { id: null, name: 'Garage' } },
      shows: { storageLocationName: 'Garage' },
    },
    {
      what: 'no location',
      changes: { location: null },
      shows: { storageLocationName: null },
    },
    {
      what: 'a picked location, as its home holds it',
      changes: { location: { id: 'loc-2', name: 'chest freezer' } },
      shows: { storageLocationName: 'Chest freezer' },
    },
    {
      what: 'a typed brand',
      changes: { brand: { id: null, name: 'Sunrise' } },
      shows: { brandName: 'Sunrise' },
    },
    {
      what: 'a picked brand',
      changes: { brand: { id: 'brand-1', name: 'Sunrise' } },
      shows: { brandName: 'Sunrise' },
    },
    { what: 'no brand', changes: { brand: null }, shows: { brandName: null } },
    {
      what: 'a size stated in the stack’s own unit',
      changes: { netWeight: 22, netWeightUnitId: 'unit-oz' },
      shows: { netWeight: 22 },
    },
    // 1 against the stack's ounces would read "1 oz": the device holds no
    // unit that says what a pound is.
    {
      what: 'nothing new for a size no held unit converts',
      changes: { netWeight: 1, netWeightUnitId: 'unit-lb' },
      shows: { netWeight: 32 },
    },
  ])('shows $what before the server answers', async ({ changes, shows }) => {
    const server = new EdgeServer();
    const writes = onDevice(server, [labelled]);

    act(() => {
      void edit(writes.current, changes);
    });
    await server.receives(UpdatePantryItemDocument);

    expect(writes.current.stack).toMatchObject(shows);
  });

  // The shown brand is one the device has never read, at version 0; the lock
  // is the stack's own version.
  it('sends a picked location by its id and a typed brand by its name, at the stack’s version', async () => {
    const server = new EdgeServer();
    const writes = onDevice(server, [labelled]);

    act(() => {
      void edit(writes.current, {
        location: { id: 'loc-2', name: 'Chest freezer' },
        brand: { id: null, name: 'Sunrise' },
      });
    });
    await server.receives(UpdatePantryItemDocument);

    expect(server.requestsFor(UpdatePantryItemDocument)).toEqual([
      expect.objectContaining({
        input: expect.objectContaining({
          version: 3,
          storage: { storageLocation: { id: 'loc-2' } },
          brand: { name: 'Sunrise' },
        }),
      }),
    ]);
  });

  // The API tells of a stack at its minimum only with the alert on.
  it.each<{ what: string; changes: PantryItemChanges; sent: object }>([
    {
      what: 'a minimum in the unit it was typed in, with its alert on',
      changes: { minQuantity: 1, levelUnitId: 'unit-doz' },
      sent: {
        thresholds: { minQuantity: { value: 1, unit: { id: 'unit-doz' } } },
        isLowStockAlertEnabled: true,
      },
    },
    {
      what: 'no minimum, with its alert off',
      changes: { minQuantity: null },
      sent: {
        thresholds: { minQuantity: null },
        isLowStockAlertEnabled: false,
      },
    },
    {
      what: 'a restock amount, its alert as it was',
      changes: { restockQuantity: 6 },
      sent: {
        thresholds: { restockQuantity: { value: 6, unit: { id: 'unit-jar' } } },
      },
    },
  ])('sends $what', async ({ changes, sent }) => {
    const server = new EdgeServer();
    const writes = onDevice(server, [labelled]);

    act(() => {
      void edit(writes.current, changes);
    });
    await server.receives(UpdatePantryItemDocument);

    expect(server.requestsFor(UpdatePantryItemDocument)).toEqual([
      expect.objectContaining({ input: { id: 'jars', version: 3, ...sent } }),
    ]);
  });

  it('sends nothing for a change that changes nothing, which stands', async () => {
    const server = new EdgeServer();
    const writes = onDevice(server, [labelled]);

    expect(await edited(writes.current, {})).toBe(true);
    expect(server.received).toEqual([]);
  });

  it('leaves the day a restock came, whose package the server has not made', async () => {
    const cameBack = '2026-12-01T08:00:00.000Z';
    const server = new EdgeServer();
    const writes = onDevice(server, [
      held({
        createdAt: '2026-03-02T09:00:00.000Z',
        updatedAt: cameBack,
        batches: [
          aPantryItemBatch({
            id: 'b1',
            quantity: 0,
            status: 'DEPLETED',
            depletedAt: '2026-11-30T18:00:00.000Z',
          }),
        ],
      }),
    ]);
    const days = { stockedAt: cameBack, ranOutAt: null };
    expect(writes.current.days).toEqual(days);

    act(() => {
      void edit(writes.current, { name: 'Clover honey' });
    });
    await server.receives(UpdatePantryItemDocument);

    expect(writes.current.stack?.name).toBe('Clover honey');
    expect(writes.current.days).toEqual(days);
  });

  it('stands once it is queued', async () => {
    const server = new EdgeServer().answers(UpdatePantryItemDocument, {
      updatePantryItem: null,
    });
    const writes = onDevice(server, [labelled]);

    expect(await edited(writes.current, { name: 'Clover honey' })).toBe(true);
  });

  // Left out, the API dates every package in use.
  it.each([
    { packages: 100, named: 100 },
    { packages: 101, named: undefined },
  ])(
    'names the packages a date edit dates, up to as many as the API takes: $packages',
    async ({ packages, named }) => {
      const server = new EdgeServer();
      const writes = onDevice(server, [
        aPantry({
          id: 'p1',
          items: [
            jars({
              batches: Array.from({ length: packages }, (_, at) =>
                aPantryItemBatch({ id: `b${at}` }),
              ),
            }),
          ],
        }),
      ]);

      act(() => {
        void edit(writes.current, { expiresOn: '2026-12-20' });
      });
      await server.receives(UpdatePantryItemDocument);

      const [sent] = server.requestsFor(UpdatePantryItemDocument);
      expect(sent?.input).toMatchObject({ expiresOn: '2026-12-20' });
      expect(sent).toHaveProperty(
        'input',
        named === undefined
          ? expect.not.objectContaining({
              expiresOnBatchIds: expect.anything(),
            })
          : expect.objectContaining({
              expiresOnBatchIds: expect.objectContaining({ length: named }),
            }),
      );
    },
  );

  // Stop tracking the date: the date and its kind go at once, as the edit
  // form's cleared date takes them, whatever the server says later.
  it('clears a date and its kind before the server answers', async () => {
    const server = new EdgeServer();
    const writes = onDevice(server, [labelled]);

    act(() => {
      void edit(writes.current, { expiresOn: null });
    });
    await server.receives(UpdatePantryItemDocument);

    expect(server.requestsFor(UpdatePantryItemDocument)).toEqual([
      {
        input: {
          id: 'jars',
          version: 3,
          expiresOn: null,
          // Those the person saw: one added since keeps its own date.
          expiresOnBatchIds: ['b1'],
        },
      },
    ]);
    expect(writes.current.stack).toMatchObject({
      expiresOn: null,
      expiryKind: null,
    });
  });

  const refusing = (
    path: string | null,
    code: 'VALIDATION_FAILED' | 'VERSION_CONFLICT' = 'VALIDATION_FAILED',
  ) =>
    new EdgeServer().answers(UpdatePantryItemDocument, {
      updatePantryItem: {
        __typename: 'ValidationError',
        code,
        message: 'The server’s own words',
        issues: path ? [{ path }] : [],
      },
    });

  // The server's `message` is English only, so the field it names picks the
  // app's own sentence.
  it.each([
    {
      naming: 'the name',
      path: 'itemName',
      says: () => t('errors.field.itemName'),
    },
    {
      naming: 'the unit',
      path: 'trackingUnit',
      says: () => t('errors.field.trackingUnit'),
    },
    {
      naming: 'a field it has no words for',
      path: 'shelfLife',
      says: () => t('errors.updateItemFailed'),
    },
  ])(
    'puts the stack back on a refusal naming $naming, and says why in the app’s words',
    async ({ path, says }) => {
      const writes = onDevice(refusing(path), [labelled]);

      expect(await edited(writes.current, { name: 'Clover honey' })).toBe(
        false,
      );

      expect(writes.current.stack?.name).toBe('Honey');
      expect(alertService.alert).toHaveBeenCalledWith(
        t('labels.error'),
        says(),
      );
    },
  );

  it('offers to read a stack changed elsewhere in again', async () => {
    const catchUp = jest.spyOn(feedEngine, 'catchUp').mockReturnValue();
    const writes = onDevice(refusing(null, 'VERSION_CONFLICT'), [labelled]);

    await edited(writes.current, { name: 'Clover honey' });

    const [, , buttons] = jest.mocked(alertService.alert).mock.calls[0] ?? [];
    buttons?.find(button => button.text === t('labels.refresh'))?.onPress?.();
    expect(catchUp).toHaveBeenCalledTimes(1);
    catchUp.mockRestore();
  });
});

describe('a write that leaves none of a stack, on a phone with an account', () => {
  const YESTERDAY = addDaysToKey(todayKey(), -1);
  const MADE = '2026-03-02T09:00:00.000Z';

  /** Two cartons of milk, the first of them past its date. */
  const milk = aPantry({
    id: 'p1',
    items: [
      aPantryItem({
        id: 'milk',
        createdAt: MADE,
        quantity: 2,
        batches: [
          aPantryItemBatch({
            id: 'first',
            createdAt: MADE,
            expiresOn: YESTERDAY,
          }),
          aPantryItemBatch({ id: 'second', createdAt: MADE }),
        ],
      }),
    ],
  });

  const offlineWithMilk = (server: EdgeServer) => {
    const { result } = renderHookOnDevice(
      () => ({
        ...useCountPantryItem(),
        ...useRecordPantryUsage(),
        ...useWastePantryItemBatch(),
        ...useChangesNotSaved(),
        check: useRecordStockCheck(),
        toCheck: useStacksLeftToCheck(['milk']),
        stack: usePantryItem('milk'),
        packages: usePantryBatchHistory('milk').batches,
        days: useStockDays('milk'),
      }),
      {
        seed: [anAccount({ id: 'user-1' }), milk],
        link: server.link,
        realLinks: true,
      },
    );
    act(() => {
      useStore.setState({ isOnline: false, apiReachable: null });
    });
    return result;
  };
  type Phone = ReturnType<typeof offlineWithMilk>['current'];

  const online = async () => {
    act(() => {
      useStore.setState({ isOnline: true, apiReachable: true });
    });
    await queueDrained();
  };
  const statusOf = ({ packages }: Phone) =>
    Object.fromEntries(packages.map(({ id, status }) => [id, status]));

  const useAll = (phone: Phone) =>
    phone.recordUsage({
      pantryItemId: 'milk',
      quantity: 2,
      usageUnitId: 'unit-pc',
      usage: { purpose: 'GENERAL' },
      fallback: 'Not used',
    });
  const wasteOf = (phone: Phone, id: string) =>
    phone.wasteBatch(
      { id, pantryItemId: 'milk', quantity: 1 },
      {
        wasteReason: 'SPOILED',
        isComposted: false,
        isRecycled: false,
        notes: '',
      },
    );

  it.each<{
    what: string;
    document: DocumentNode;
    empties: ((phone: Phone) => Promise<unknown>)[];
    left: { first: string; second: string };
  }>([
    {
      what: 'a use',
      document: CreatePantryItemUsageDocument,
      empties: [useAll],
      left: { first: 'DEPLETED', second: 'DEPLETED' },
    },
    {
      what: 'a count of none',
      document: AdjustPantryItemQuantityDocument,
      empties: [
        phone =>
          phone.countStock('milk', {
            count: { packages: countOfPieces(0) },
            found: WITH_THE_REST,
          }),
      ],
      left: { first: 'DEPLETED', second: 'DEPLETED' },
    },
    {
      what: 'an answer in a stock check',
      document: RecordPantryStockCheckDocument,
      empties: [
        phone =>
          phone.check(
            'p1',
            phone.toCheck.map(stack => ({
              id: 'milk',
              name: 'Milk',
              seen: stack!.seen,
              stillGood: null,
              choice: { answer: 'USED_UP' as const },
            })),
          ),
      ],
      left: { first: 'DEPLETED', second: 'DEPLETED' },
    },
    {
      what: 'throwing out each package',
      document: WastePantryItemBatchDocument,
      empties: [
        phone => wasteOf(phone, 'first'),
        phone => wasteOf(phone, 'second'),
      ],
      left: { first: 'WASTED', second: 'WASTED' },
    },
  ])(
    '$what closes its packages offline, and one refused and discarded opens them again',
    async ({ document, empties, left }) => {
      const server = new EdgeServer().fails(document, aRefusal('FORBIDDEN'));
      const phone = offlineWithMilk(server);

      for (const empty of empties) {
        await act(async () => {
          await empty(phone.current);
        });
      }

      expect(phone.current.stack).toMatchObject({ heldQuantity: 0 });
      expect(statusOf(phone.current)).toEqual(left);
      expect(phone.current.days?.ranOutAt).toEqual(expect.any(String));

      await online();
      // A change behind a refused one is sent once that one is gone.
      for (let sent = 0; sent < empties.length; sent += 1) {
        act(() => {
          phone.current.changes.forEach(({ id }) => phone.current.discard(id));
        });
        await queueDrained();
      }

      expect(phone.current.stack).toMatchObject({ heldQuantity: 2 });
      expect(statusOf(phone.current)).toEqual({
        first: 'ACTIVE',
        second: 'ACTIVE',
      });
      expect(phone.current.days).toEqual({ stockedAt: MADE, ranOutAt: null });
    },
  );

  it('takes the server’s packages over the ones it closed', async () => {
    const usedUp = '2026-12-20T10:00:00.000Z';
    const server = new EdgeServer().answers(CreatePantryItemUsageDocument, {
      createPantryItemUsage: {
        __typename: 'CreatePantryItemUsagePayload',
        pantryItemUsage: {
          pantryItem: {
            id: 'milk',
            version: 2,
            quantity: { value: 0 },
            heldQuantity: { value: 0 },
            batchesConnection: {
              edges: ['first', 'second'].map(id => ({
                node: {
                  id,
                  version: 2,
                  pantryItemId: 'milk',
                  status: 'DEPLETED' as const,
                  createdAt: MADE,
                  depletedAt: usedUp,
                },
              })),
            },
          },
        },
      },
    });
    const phone = offlineWithMilk(server);
    await act(async () => {
      await useAll(phone.current);
    });

    await online();

    expect(phone.current.days?.ranOutAt).toBe(usedUp);
  });
});

describe('without an account', () => {
  /** Two bags of flour, 1.5 kg of their 2 left. */
  const flour = aPantryItem({
    id: 'jars',
    quantity: 2,
    unit: { symbol: 'bag' },
    netWeight: 1,
    netWeightUnit: { symbol: 'kg', type: 'WEIGHT' },
    remainingNetWeight: 1.5,
    batches: [
      aPantryItemBatch({ id: 'b1', netWeight: 1, remainingNetWeight: 0.5 }),
      aPantryItemBatch({ id: 'b2', netWeight: 1, remainingNetWeight: 1 }),
    ],
  });
  const onThePhone = (item = flour) =>
    onDevice(
      new EdgeServer(),
      [
        aDeviceProfile(),
        aPantry({ id: 'p1', items: [item] }),
        theKitchenUnits(),
      ],
      true,
    );

  it('restates what a stack holds in the unit its new package size is in', async () => {
    const writes = onThePhone();

    await act(async () => {
      await writes.current.updatePantryItem('jars', {
        netWeight: 800,
        netWeightUnitId: 'unit-g',
      });
    });

    expect(writes.current.stack).toMatchObject({
      netWeight: 800,
      netWeightUnit: { id: 'unit-g' },
      remainingNetWeight: 1500,
    });
  });

  it.each([
    [
      'a package size of another kind',
      (writes: Writes) =>
        writes.updatePantryItem('jars', {
          netWeight: 750,
          netWeightUnitId: 'unit-mL',
        }),
      () => t('errors.field.packageSize'),
    ],
    [
      'a package size in the unit the stack is counted in',
      (writes: Writes) =>
        writes.updatePantryItem('jars', {
          netWeight: 2,
          netWeightUnitId: 'unit-bag',
        }),
      () => t('errors.field.packageSize'),
    ],
  ])('refuses %s, and says why', async (_what, write, why) => {
    const writes = onThePhone();

    let stands: boolean | undefined;
    await act(async () => {
      stands = await write(writes.current);
    });

    expect(stands).toBe(false);
    expect(alertService.alert).toHaveBeenCalledWith(expect.any(String), why());
    expect(writes.current.stack).toMatchObject({
      quantity: 2,
      netWeight: 1,
      remainingNetWeight: 1.5,
    });
  });

  it('refuses a corrected size of another kind on its field', async () => {
    const writes = onThePhone();

    let refused: string | null | undefined;
    await act(async () => {
      refused = await correct(writes.current, {
        amount: 750,
        unitId: 'unit-mL',
        unitType: 'VOLUME',
      });
    });

    expect(refused).toBe(t('errors.field.packageSize'));
    expect(writes.current.batch).toMatchObject({ netWeight: 1 });
  });

  it('weighs what a stack with no size holds by its first one', async () => {
    const writes = onThePhone(
      aPantryItem({
        id: 'jars',
        quantity: 1,
        unit: { symbol: 'bag' },
        batches: [aPantryItemBatch({ id: 'b1' })],
      }),
    );

    let refused: string | null | undefined;
    await act(async () => {
      refused = await correct(writes.current, {
        amount: 750,
        unitId: 'unit-g',
      });
    });

    expect(refused).toBeNull();
    expect(writes.current.stack).toMatchObject({
      netWeight: 750,
      remainingNetWeight: 750,
    });
    expect(writes.current.batch).toMatchObject({ netWeight: 750 });
  });
});

describe('a move onto another item', () => {
  const toRawHoney = (writes: Writes) =>
    writes.moveToItem(
      'jars',
      { id: 'produce-honey', name: 'Raw honey' },
      () => undefined,
    );

  it('keeps a name the household typed', async () => {
    const server = new EdgeServer();
    const writes = onDevice(server, [
      held({ name: 'Grandma’s honey', catalogName: 'Honey' }),
    ]);

    act(() => {
      void toRawHoney(writes.current);
    });
    await server.receives(ChangePantryItemItemDocument);

    expect(writes.current.stack).toMatchObject({
      itemId: 'produce-honey',
      name: 'Grandma’s honey',
    });
  });

  it('shows offline at once, and is sent once the server is reachable', async () => {
    const server = new EdgeServer().answers(ChangePantryItemItemDocument, {
      changePantryItemItem: {
        __typename: 'ChangePantryItemItemPayload',
        wasReceiptCorrectionRecorded: false,
      },
    });
    const writes = onDevice(
      server,
      [anAccount({ id: 'user-1' }), held()],
      true,
    );
    act(() => {
      useStore.setState({ isOnline: false, apiReachable: null });
    });

    let outcome: Awaited<ReturnType<typeof toRawHoney>> | undefined;
    act(() => {
      void toRawHoney(writes.current).then(moved => {
        outcome = moved;
      });
    });
    await act(async () => undefined);

    expect(writes.current.stack).toMatchObject({
      itemId: 'produce-honey',
      name: 'Raw honey',
    });
    expect(outcome).toEqual({
      status: 'moved',
      wasReceiptCorrectionRecorded: false,
    });
    expect(server.requestsFor(ChangePantryItemItemDocument)).toEqual([]);

    act(() => {
      useStore.setState({ isOnline: true, apiReachable: true });
    });
    await queueDrained();

    expect(server.requestsFor(ChangePantryItemItemDocument)).toEqual([
      {
        input: {
          id: 'jars',
          itemId: 'produce-honey',
          version: 3,
        },
      },
    ]);
  });

  it('names a stack of the new item in the same unit the pantry holds, sending nothing', async () => {
    const server = new EdgeServer();
    const writes = onDevice(server, [
      aPantry({
        id: 'p1',
        items: [
          jars(),
          aPantryItem({
            id: 'honey-jars',
            item: { id: 'produce-honey' },
            unit: { symbol: 'jar' },
          }),
        ],
      }),
    ]);

    let outcome: Awaited<ReturnType<typeof toRawHoney>> | undefined;
    await act(async () => {
      outcome = await toRawHoney(writes.current);
    });

    expect(outcome).toEqual({
      status: 'duplicate',
      existingPantryItemId: 'honey-jars',
    });
    expect(server.requestsFor(ChangePantryItemItemDocument)).toEqual([]);
  });
});
