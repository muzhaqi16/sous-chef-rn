import {
  aPantry,
  aPantryItem,
  aPantryItemBatch,
  type PantryItemBatchSeed,
} from '#/test-utils/builders/pantry';
import { renderHookOnDevice } from '#/test-utils/builders/renderOnDevice';
import { seedDevice } from '#/test-utils/builders/seed';
import { drained, drainTimers } from '#/test-utils/drainTimers';
import { usePantryBatchHistory } from '../usePantryBatchHistory';

/** A stack whose batches the device holds. */
const stackWith = (...batches: PantryItemBatchSeed[]) =>
  aPantry({ id: 'p1', items: [aPantryItem({ id: 'pi-1', batches })] });

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

describe('usePantryBatchHistory', () => {
  it('lists active batches first, soonest to expire first', async () => {
    const { result } = renderHookOnDevice(() => usePantryBatchHistory('pi-1'), {
      seed: [
        stackWith(
          aPantryItemBatch({
            id: 'b1',
            batchNumber: 1,
            status: 'DEPLETED',
            expiresOn: '2029-01-01',
          }),
          aPantryItemBatch({
            id: 'b2',
            batchNumber: 2,
            expiresOn: '2030-02-01',
          }),
          aPantryItemBatch({
            id: 'b3',
            batchNumber: 3,
            expiresOn: '2030-01-01',
          }),
        ),
      ],
    });
    await drainTimers();

    expect(result.current.batches.map(b => b.id)).toEqual(['b3', 'b2', 'b1']);
    expect(result.current.activeCount).toBe(2);
  });

  it('counts and orders a wasted batch as inactive', async () => {
    const b2 = aPantryItemBatch({
      id: 'b2',
      batchNumber: 2,
      expiresOn: '2030-02-01',
    });
    const { result } = renderHookOnDevice(() => usePantryBatchHistory('pi-1'), {
      seed: [
        stackWith(
          aPantryItemBatch({
            id: 'b1',
            batchNumber: 1,
            expiresOn: '2030-01-01',
          }),
          b2,
        ),
      ],
    });
    await drainTimers();
    expect(result.current.activeCount).toBe(2);

    await drained(async () => {
      seedDevice(
        stackWith(
          aPantryItemBatch({
            id: 'b1',
            batchNumber: 1,
            status: 'WASTED',
            expiresOn: '2030-01-01',
          }),
          b2,
        ),
      );
      await Promise.resolve();
    });

    expect(result.current.activeCount).toBe(1);
    expect(result.current.batches.map(b => b.id)).toEqual(['b2', 'b1']);
  });
});
