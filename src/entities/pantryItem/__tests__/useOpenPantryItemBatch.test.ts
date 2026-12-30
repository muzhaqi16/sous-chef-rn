import { act } from '@testing-library/react-native';
import {
  aPantry,
  aPantryItem,
  aPantryItemBatch,
  type PantryItemBatchSeed,
  type PantryItemSeed,
} from '#/test-utils/builders/pantry';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { addDaysToKey } from '#domain/dateKey';
import type { Amount } from '#domain/measure';
import { alertService } from '#services/alertService';
import { todayKey } from '#utils/dateUtils';
import {
  useOpenPantryItemBatch,
  usePantryItem,
  usePantryItemBatch,
  usePantryItemBatches,
} from '../pantryItemData';
import { OpenPantryItemBatchDocument } from '../pantryItemWrites.generated';

/** A sealed batch, held at version 1, of a stack held at version 5. */
const sealed = (
  batch: Partial<PantryItemBatchSeed> = {},
  stack: Partial<PantryItemSeed> = {},
) =>
  aPantry({
    id: 'p1',
    items: [
      aPantryItem({
        id: 'stack-1',
        version: 5,
        expiresOn: batch.expiresOn ?? null,
        batches: [aPantryItemBatch({ id: 'b1', ...batch })],
        ...stack,
      }),
    ],
  });

/** The batch and its stack as the device shows them, and the write that opens it. */
const openOn = (server: EdgeServer, seed = sealed()) =>
  renderHookOnDevice(
    () => ({
      batch: usePantryItemBatch('b1'),
      batches: usePantryItemBatches('stack-1'),
      stack: usePantryItem('stack-1'),
      write: useOpenPantryItemBatch(),
    }),
    { seed: [seed], link: server.link },
  );

beforeEach(() => {
  jest.clearAllMocks();
});

describe('useOpenPantryItemBatch', () => {
  it('shows the batch opened at once and sends it at its own version', async () => {
    const server = new EdgeServer();
    const { result } = openOn(server);

    act(() => {
      void result.current.write.openBatch('b1');
    });
    await server.receives(OpenPantryItemBatchDocument);

    expect(result.current.batch?.isOpened).toBe(true);
    expect(result.current.stack?.lastUsedAt).toBe(
      result.current.batch?.openedAt,
    );
    expect(server.requestsFor(OpenPantryItemBatchDocument)).toEqual([
      {
        input: {
          batchId: 'b1',
          today: expect.any(String),
          sealedBatchId: expect.any(String),
          version: 1,
        },
      },
    ]);
  });

  it('sends nothing for a batch the device holds no version of', async () => {
    const server = new EdgeServer();
    const { result } = openOn(server);

    let stands: boolean | undefined;
    await act(async () => {
      stands = await result.current.write.openBatch('b-unheld');
    });

    expect(stands).toBe(false);
    expect(server.requestsFor(OpenPantryItemBatchDocument)).toEqual([]);
  });

  it('keeps it opened when the write is queued', async () => {
    const server = new EdgeServer().answers(OpenPantryItemBatchDocument, {
      openPantryItemBatch: null,
    });
    const { result } = openOn(server);

    let stands: boolean | undefined;
    await act(async () => {
      stands = await result.current.write.openBatch('b1');
    });

    expect(stands).toBe(true);
    expect(result.current.batch?.isOpened).toBe(true);
  });

  const inDays = (days: number) => addDaysToKey(todayKey(), days);
  const FIVE_DAYS = { shelfLifeOpenedDays: 5 };

  it.each<{
    why: string;
    batch?: Partial<PantryItemBatchSeed>;
    stack?: Partial<PantryItemSeed>;
    expiresOn: string | null;
  }>([
    {
      why: 'its opened life, sooner than its date',
      batch: { expiresOn: inDays(30) },
      stack: FIVE_DAYS,
      expiresOn: inDays(5),
    },
    {
      why: 'its opened life, with no date',
      stack: FIVE_DAYS,
      expiresOn: inDays(5),
    },
    {
      why: 'its own date, sooner than its opened life',
      batch: { expiresOn: inDays(3) },
      stack: FIVE_DAYS,
      expiresOn: inDays(3),
    },
    {
      why: 'the date a person set',
      batch: { expiresOn: inDays(30), isExpiryManual: true },
      stack: FIVE_DAYS,
      expiresOn: inDays(30),
    },
    {
      why: 'its own date, with no opened life known',
      batch: { expiresOn: inDays(30) },
      expiresOn: inDays(30),
    },
    {
      why: 'its own date in the freezer, where only the server knows its life',
      batch: { expiresOn: inDays(30) },
      stack: { ...FIVE_DAYS, storageState: 'FROZEN' },
      expiresOn: inDays(30),
    },
  ])('dates it and its stack by $why', async ({ batch, stack, expiresOn }) => {
    const { result } = openOn(new EdgeServer(), sealed(batch, stack));

    act(() => {
      void result.current.write.openBatch('b1');
    });

    expect(result.current.batch?.expiresOn).toBe(expiresOn);
    expect(result.current.stack?.expiresOn).toBe(expiresOn);
  });

  const JARS = { unit: { symbol: 'jar' } };
  it.each<{
    what: string;
    batch: Partial<PantryItemBatchSeed>;
    stack?: Partial<PantryItemSeed>;
    said?: Amount;
    /** What each part holds, and whether it is open. */
    left: [number, boolean][];
  }>([
    {
      what: 'one of several jars',
      batch: { quantity: 3 },
      stack: JARS,
      left: [
        [1, true],
        [2, false],
      ],
    },
    {
      what: 'the part-used jar',
      batch: { quantity: 1.5 },
      stack: JARS,
      left: [
        [0.5, true],
        [1, false],
      ],
    },
    {
      what: 'all of the jars whose count and weight disagree',
      batch: { quantity: 3, netWeight: 500, remainingNetWeight: 1000 },
      stack: { ...JARS, netWeight: 500, netWeightUnit: { symbol: 'g' } },
      left: [[2, true]],
    },
    {
      what: 'all that is held in pieces',
      batch: { quantity: 3 },
      left: [[3, true]],
    },
    {
      what: 'the pieces the person says',
      batch: { quantity: 3 },
      said: { quantity: 2, unitId: 'unit-pc' },
      left: [
        [2, true],
        [1, false],
      ],
    },
  ])(
    'opens $what, and leaves the rest sealed under their date',
    ({ batch, stack, said, left }) => {
      const { result } = openOn(
        new EdgeServer(),
        sealed(
          { ...batch, expiresOn: inDays(30) },
          { ...FIVE_DAYS, ...stack, quantity: batch.quantity },
        ),
      );

      act(() => {
        void result.current.write.openBatch('b1', said);
      });

      // Read in no particular order: the sealed part's id is the device's own.
      const parts = result.current.batches.map(part => [
        part.quantity,
        part.isOpened,
        part.expiresOn,
      ]);
      expect(parts).toHaveLength(left.length);
      expect(parts).toEqual(
        expect.arrayContaining(
          left.map(([held, isOpened]) => [
            held,
            isOpened,
            inDays(isOpened ? 5 : 30),
          ]),
        ),
      );
      expect(result.current.stack?.activeBatchCount).toBe(left.length);
    },
  );

  it('puts it back on a refusal and says so in its own words', async () => {
    const server = new EdgeServer().answers(OpenPantryItemBatchDocument, {
      openPantryItemBatch: {
        __typename: 'ValidationError',
        code: 'VALIDATION_FAILED',
        message: 'bad batch',
        issues: [{ path: 'today' }],
      },
    });
    const { result } = openOn(server);

    let stands: boolean | undefined;
    await act(async () => {
      stands = await result.current.write.openBatch('b1');
    });

    expect(stands).toBe(false);
    expect(result.current.batch?.isOpened).toBe(false);
    expect(alertService.alert).toHaveBeenCalledWith(
      'Error',
      "Couldn't save that it was opened. Try again.",
    );
  });
});
