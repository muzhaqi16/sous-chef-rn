import { act } from '@testing-library/react-native';
import {
  aPantry,
  aPantryItem,
  aPantryItemBatch,
  type PantryItemSeed,
} from '#/test-utils/builders/pantry';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { seedDevice } from '#/test-utils/builders/seed';
import {
  usePantryItem,
  usePantryItemBatch,
} from '#entities/pantryItem/pantryItemData';
import {
  AdjustPantryItemQuantityDocument,
  CorrectPantryItemPackageSizeDocument,
  UpdatePantryDocument,
  UpdatePantryItemDocument,
} from '#features/pantry/graphql/pantry.generated';
import { ChangePantryItemItemDocument } from '#features/pantry/hooks/mutations/useMovePantryItem.generated';
import { usePantryRead } from '#features/pantry/hooks/usePantryRead';
import type { PackageSizeCorrectionInput } from '#features/pantry/types';
import { t } from '#i18n';
import { alertService } from '#services/alertService';
import {
  useAdjustPantryItemQuantity,
  useCorrectPackageSize,
  useMovePantryItem,
  useSavePantry,
} from '../pantryData';

/** Two jars of honey, the open one 16 of its 32 oz, held at version 3. */
const jars = (over: Partial<PantryItemSeed> = {}) =>
  aPantryItem({
    id: 'jars',
    version: 3,
    quantity: 2,
    unit: { symbol: 'jar' },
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
function onDevice(server = new EdgeServer(), seed = [held()]) {
  return renderHookOnDevice(
    () => ({
      ...useAdjustPantryItemQuantity(),
      ...useCorrectPackageSize(),
      ...useMovePantryItem(),
      ...useSavePantry(),
      stack: usePantryItem('jars'),
      batch: usePantryItemBatch('b1'),
    }),
    { seed, link: server.link },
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

beforeEach(() => {
  jest.clearAllMocks();
});

describe('a latest write', () => {
  it.each([
    {
      write: 'a recount',
      document: AdjustPantryItemQuantityDocument,
      send: (writes: Writes) =>
        writes.adjustQuantity('jars', { newQuantity: 1.5, reason: 'Recount' }),
      sent: {
        id: 'jars',
        newQuantity: 1.5,
        reason: 'Recount',
        idempotencyKey: expect.any(String),
        version: 4,
      },
    },
    {
      write: 'a package size correction',
      document: CorrectPantryItemPackageSizeDocument,
      send: (writes: Writes) => correct(writes),
      sent: {
        batchId: 'b1',
        correction: {
          packageSize: { netWeight: 22, netWeightUnitId: 'unit-oz' },
        },
        reason: 'Label misread',
        version: 4,
        // Without the key a queued replay writes the history row twice.
        idempotencyKey: expect.any(String),
      },
    },
    {
      write: 'a move onto another item',
      document: ChangePantryItemItemDocument,
      send: (writes: Writes) =>
        writes.moveToItem('jars', 'produce-honey', () => undefined),
      sent: { id: 'jars', itemId: 'produce-honey', version: 4 },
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

      expect(server.requestsFor(document)).toEqual([{ input: sent }]);
    },
  );

  it.each([
    {
      write: 'recount',
      send: (writes: Writes) =>
        writes.adjustQuantity('jars', { newQuantity: 1, reason: 'Recount' }),
      failed: false,
      title: () => t('labels.error'),
      body: () => t('errors.adjustQuantityFailed'),
    },
    {
      write: 'move',
      send: (writes: Writes) =>
        writes.moveToItem('jars', 'produce-honey', () => undefined),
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

describe('a recount', () => {
  it('shows what was counted in the stack’s own units at once, and stands queued', async () => {
    const server = new EdgeServer().answers(AdjustPantryItemQuantityDocument, {
      adjustPantryItemQuantity: null,
    });
    const writes = onDevice(server);

    let stands: boolean | undefined;
    await act(async () => {
      stands = await writes.current.adjustQuantity('jars', {
        newQuantity: 1.5,
        reason: 'Recount',
        remainingNetWeight: 10,
      });
    });

    expect(stands).toBe(true);
    expect(server.requestsFor(AdjustPantryItemQuantityDocument)).toEqual([
      { input: expect.objectContaining({ remainingNetWeight: 10 }) },
    ]);
    expect(writes.current.stack).toMatchObject({
      quantity: 1.5,
      remainingNetWeight: 10,
    });
  });

  // Only the server converts a figure stated in another unit.
  it.each([
    {
      stated: 'the count',
      units: { newQuantityUnitId: 'unit-lb' },
      shown: { quantity: 2, remainingNetWeight: 16 },
    },
    {
      stated: 'the weight left',
      units: { remainingNetWeightUnitId: 'unit-g' },
      shown: { quantity: 1.5, remainingNetWeight: 16 },
    },
  ])(
    'sends $stated in another unit, and shows it only once the server has',
    async ({ units, shown }) => {
      const server = new EdgeServer();
      const writes = onDevice(server);

      act(() => {
        void writes.current.adjustQuantity('jars', {
          newQuantity: 1.5,
          reason: 'Recount',
          remainingNetWeight: 300,
          units,
        });
      });
      await server.receives(AdjustPantryItemQuantityDocument);

      expect(server.requestsFor(AdjustPantryItemQuantityDocument)).toEqual([
        { input: expect.objectContaining(units) },
      ]);
      expect(writes.current.stack).toMatchObject(shown);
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

  // The batch records its size in oz; only the server converts grams.
  it('shows a size stated in another unit only once the server has', async () => {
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
          idempotencyKey: expect.any(String),
          measurementProfile: {
            portionUnitId: 'unit-can',
            portionsPerTrackingUnit: 10,
          },
        },
        batchesFirst: 100,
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
