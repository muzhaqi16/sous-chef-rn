import { act } from '@testing-library/react-native';
import { ErrorCode } from '#graphql/generated/schemaTypes';
import {
  landListSeed,
  renderHookWithApollo,
} from '#/test-utils/apolloMockProvider';
import { heldBatch } from '#/test-utils/fixtures/pantryFixtures';
import { holdListsInReplica } from '#/test-utils/fixtures/shoppingListFixtures';
import { OpenPantryItemBatchDocument } from '#features/pantry/graphql/pantry.generated';
import { alertService } from '#services/alertService';
import { useOpenPantryItemBatch } from '../useOpenPantryItemBatch';

holdListsInReplica();

beforeEach(() => {
  jest.clearAllMocks();
  landListSeed([
    { __typename: 'PantryItem', id: 'stack-1', pantryId: 'pantry-1' },
    {
      __typename: 'PantryItemBatch',
      id: 'batch-1',
      pantryItemId: 'stack-1',
      isOpened: false,
      openedAt: null,
    },
  ]);
});

const readIsOpened = () => heldBatch('batch-1')?.isOpened;

describe('useOpenPantryItemBatch (local-first)', () => {
  it('writes isOpened PERMANENTLY before settle; a queued (null) result keeps it', async () => {
    const { result } = renderHookWithApollo(() => useOpenPantryItemBatch(), {
      operationMocks: [
        {
          request: {
            query: OpenPantryItemBatchDocument,
            variables: () => true,
          },
          // Offline-queued signature: top-level field null, no error.
          result: { data: { openPantryItemBatch: null } },
        },
      ],
    });

    let resolved: unknown = 'unset';
    await act(async () => {
      const promise = result.current.openBatch('batch-1');
      // Synchronous permanent write — visible before the mutation settles.
      expect(readIsOpened()).toBe(true);
      resolved = await promise;
    });

    expect(resolved).toBe(true);
    expect(readIsOpened()).toBe(true);
  });

  it('reverts isOpened on a rejection', async () => {
    const { result } = renderHookWithApollo(() => useOpenPantryItemBatch(), {
      operationMocks: [
        {
          request: {
            query: OpenPantryItemBatchDocument,
            variables: () => true,
          },
          result: {
            data: {
              openPantryItemBatch: {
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
      resolved = await result.current.openBatch('batch-1');
    });

    expect(resolved).toBe(false);
    expect(readIsOpened()).toBe(false);
    // A union-error payload carries no transport error, so onError never fires —
    // the hook must surface its own alert rather than reverting silently.
    // Its own localized copy, as none names the field (`id`), not the
    // server's English "bad batch".
    expect(alertService.alert).toHaveBeenCalledWith(
      'Error',
      'Could not open this batch.',
    );
  });
});
