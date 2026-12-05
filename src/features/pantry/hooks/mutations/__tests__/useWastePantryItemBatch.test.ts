import { act } from '@testing-library/react-native';
import {
  landListSeed,
  renderHookWithApollo,
} from '#/test-utils/apolloMockProvider';
import { heldBatch, heldStack } from '#/test-utils/fixtures/pantryFixtures';
import { holdListsInReplica } from '#/test-utils/fixtures/shoppingListFixtures';
import { WastePantryItemBatchDocument } from '#features/pantry/graphql/pantry.generated';
import {
  BatchStatus,
  ErrorCode,
  WasteReason,
} from '#graphql/generated/schemaTypes';
import { alertService } from '#services/alertService';
import { useWastePantryItemBatch } from '../useWastePantryItemBatch';

holdListsInReplica();

// A stack of 5 whose batch of 2 is thrown out.
beforeEach(() => {
  jest.clearAllMocks();
  landListSeed([
    {
      __typename: 'PantryItem',
      id: 'stack-1',
      pantryId: 'pantry-1',
      quantity: 5,
      activeBatchCount: 2,
    },
    {
      __typename: 'PantryItemBatch',
      id: 'batch-1',
      pantryItemId: 'stack-1',
      status: BatchStatus.Active,
      quantity: 2,
    },
  ]);
});

const batch = { id: 'batch-1', pantryItemId: 'stack-1', quantity: 2 };
const details = {
  wasteReason: WasteReason.Mold,
  isComposted: false,
  isRecycled: false,
  notes: '',
};

const readStatus = () => heldBatch('batch-1')?.status;

const readStack = () => heldStack('stack-1');

describe('useWastePantryItemBatch (local-first)', () => {
  it('shows the batch wasted and its stack that much less while the waste is queued', async () => {
    const { result } = renderHookWithApollo(() => useWastePantryItemBatch(), {
      operationMocks: [
        {
          request: {
            query: WastePantryItemBatchDocument,
            variables: () => true,
          },
          // Offline-queued signature: top-level field null, no error.
          result: { data: { wastePantryItemBatch: null } },
        },
      ],
    });

    let resolved: unknown = 'unset';
    await act(async () => {
      const promise = result.current.wasteBatch(batch, details);
      // Shown before the mutation settles.
      expect(readStatus()).toBe(BatchStatus.Wasted);
      resolved = await promise;
    });

    expect(resolved).toBe('queued');
    expect(readStatus()).toBe(BatchStatus.Wasted);
    expect(readStack()).toMatchObject({
      quantity: 3,
      activeBatchCount: 1,
    });
  });

  it('puts the batch and its stack back on a rejection', async () => {
    const { result } = renderHookWithApollo(() => useWastePantryItemBatch(), {
      operationMocks: [
        {
          request: {
            query: WastePantryItemBatchDocument,
            variables: () => true,
          },
          result: {
            data: {
              wastePantryItemBatch: {
                __typename: 'ValidationError',
                code: ErrorCode.ValidationFailed,
                message: 'bad batch',
                issues: [{ path: 'id' }],
              },
            },
          },
        },
      ],
    });

    let resolved: unknown = 'unset';
    await act(async () => {
      resolved = await result.current.wasteBatch(batch, details);
    });

    expect(resolved).toBe('failed');
    expect(readStatus()).toBe(BatchStatus.Active);
    expect(readStack()).toMatchObject({
      quantity: 5,
      activeBatchCount: 2,
    });
    // A union-error payload carries no transport error, so onError never fires —
    // the hook must surface its own alert rather than reverting silently.
    // Its own localized copy, as none names the field (`id`), not the
    // server's English "bad batch".
    expect(alertService.alert).toHaveBeenCalledWith(
      'Error',
      'Could not mark this as wasted.',
    );
  });
});
