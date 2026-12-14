import { act } from '@testing-library/react-native';
import {
  aPantry,
  aPantryItem,
  aPantryItemBatch,
} from '#/test-utils/builders/pantry';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import {
  usePantryItem,
  usePantryItemBatch,
} from '#entities/pantryItem/pantryItemData';
import { WastePantryItemBatchDocument } from '#features/pantry/graphql/pantry.generated';
import { alertService } from '#services/alertService';
import { useWastePantryItemBatch } from '../useWastePantryItemBatch';

// A stack of 5, held at version 4, whose batch of 2 is thrown out.
const stack = aPantry({
  id: 'p1',
  items: [
    aPantryItem({
      id: 'stack-1',
      version: 4,
      quantity: 5,
      batches: [
        aPantryItemBatch({ id: 'b1', quantity: 2 }),
        aPantryItemBatch({ id: 'b2', quantity: 3 }),
      ],
    }),
  ],
});

const batch = { id: 'b1', pantryItemId: 'stack-1', quantity: 2 };
const details = {
  wasteReason: 'MOLD',
  isComposted: false,
  isRecycled: false,
  notes: '',
} as const;

/** The stack and its batch as the device shows them, and the write. */
const wasteOn = (server: EdgeServer) =>
  renderHookOnDevice(
    () => ({
      stack: usePantryItem('stack-1'),
      batch: usePantryItemBatch('b1'),
      write: useWastePantryItemBatch(),
    }),
    { seed: [stack], link: server.link },
  );

beforeEach(() => {
  jest.clearAllMocks();
});

describe('useWastePantryItemBatch', () => {
  it('shows the batch wasted and its stack that much less while the waste is queued', async () => {
    const server = new EdgeServer().answers(WastePantryItemBatchDocument, {
      wastePantryItemBatch: null,
    });
    const { result } = wasteOn(server);

    let settled: unknown;
    await act(async () => {
      settled = await result.current.write.wasteBatch(batch, details);
    });

    expect(settled).toBe('queued');
    expect(server.requestsFor(WastePantryItemBatchDocument)).toEqual([
      {
        input: expect.objectContaining({
          batchId: 'b1',
          // The batch's own version, not its stack's.
          version: 1,
          wasteReason: 'MOLD',
          isComposted: false,
          isRecycled: false,
        }),
      },
    ]);
    expect(result.current.batch?.status).toBe('WASTED');
    expect(result.current.stack).toMatchObject({
      quantity: 3,
      activeBatchCount: 1,
    });
  });

  it('puts the batch and its stack back on a refusal, and says so in its own words', async () => {
    const server = new EdgeServer().answers(WastePantryItemBatchDocument, {
      wastePantryItemBatch: {
        __typename: 'ValidationError',
        code: 'VALIDATION_FAILED',
        message: 'bad batch',
        issues: [{ path: 'notes' }],
      },
    });
    const { result } = wasteOn(server);

    let settled: unknown;
    await act(async () => {
      settled = await result.current.write.wasteBatch(batch, details);
    });

    expect(settled).toBe('failed');
    expect(result.current.batch?.status).toBe('ACTIVE');
    expect(result.current.stack).toMatchObject({
      quantity: 5,
      activeBatchCount: 2,
    });
    expect(alertService.alert).toHaveBeenCalledWith(
      'Error',
      'Could not mark this as wasted.',
    );
  });

  it('sends nothing for a batch the device holds no version of', async () => {
    const server = new EdgeServer();
    const { result } = wasteOn(server);

    let settled: unknown;
    await act(async () => {
      settled = await result.current.write.wasteBatch(
        { ...batch, id: 'b-unheld' },
        details,
      );
    });

    expect(settled).toBe('failed');
    expect(server.requestsFor(WastePantryItemBatchDocument)).toEqual([]);
    expect(result.current.stack).toMatchObject({ quantity: 5 });
  });
});
