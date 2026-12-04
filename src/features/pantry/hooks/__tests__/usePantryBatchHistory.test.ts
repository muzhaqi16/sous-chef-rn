import {
  landListSeed,
  renderHookWithApollo,
} from '#/test-utils/apolloMockProvider';
import { drained, drainTimers } from '#/test-utils/drainTimers';
import { holdListsInReplica } from '#/test-utils/fixtures/shoppingListFixtures';
import { BatchStatus } from '#graphql/generated/schemaTypes';
import { usePantryBatchHistory } from '../usePantryBatchHistory';

const batch = (
  id: string,
  batchNumber: number,
  status: BatchStatus,
  expiresOn: string,
) => ({
  __typename: 'PantryItemBatch',
  id,
  pantryItemId: 'pi-1',
  batchNumber,
  status,
  expiresOn,
});

holdListsInReplica();

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

describe('usePantryBatchHistory', () => {
  it('lists active batches first, soonest to expire first', async () => {
    landListSeed([
      batch('b1', 1, BatchStatus.Depleted, '2029-01-01'),
      batch('b2', 2, BatchStatus.Active, '2030-02-01'),
      batch('b3', 3, BatchStatus.Active, '2030-01-01'),
    ]);
    const { result } = renderHookWithApollo(() =>
      usePantryBatchHistory('pi-1'),
    );
    await drainTimers();

    expect(result.current.batches.map(b => b.id)).toEqual(['b3', 'b2', 'b1']);
    expect(result.current.activeCount).toBe(2);
  });

  it('counts and orders a wasted batch as inactive', async () => {
    landListSeed([
      batch('b1', 1, BatchStatus.Active, '2030-01-01'),
      batch('b2', 2, BatchStatus.Active, '2030-02-01'),
    ]);
    const { result } = renderHookWithApollo(() =>
      usePantryBatchHistory('pi-1'),
    );
    await drainTimers();
    expect(result.current.activeCount).toBe(2);

    await drained(async () => {
      landListSeed(batch('b1', 1, BatchStatus.Wasted, '2030-01-01'));
      await Promise.resolve();
    });

    expect(result.current.activeCount).toBe(1);
    expect(result.current.batches.map(b => b.id)).toEqual(['b2', 'b1']);
  });
});
