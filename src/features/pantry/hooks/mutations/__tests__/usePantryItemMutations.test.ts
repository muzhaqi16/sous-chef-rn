'use no memo';

import { act } from '@testing-library/react-native';
import {
  recordMock,
  renderHookWithApollo,
} from '#/test-utils/apolloMockProvider';
import { heldStacks, landPantry } from '#/test-utils/fixtures/pantryFixtures';
import { holdListsInReplica } from '#/test-utils/fixtures/shoppingListFixtures';
import { DeletePantryItemDocument } from '#features/pantry/graphql/pantry.generated';
import { ErrorCode } from '#graphql/generated/schemaTypes';
import { usePantryItemMutations } from '../usePantryItemMutations';

jest.mock('#services/errorService');

jest.mock('#utils/generateId', () => ({
  generateId: () => 'mock-id',
}));

const defaultOptions = {
  pantryId: 'pantry-1',
  refetch: jest.fn().mockResolvedValue(undefined),
};

holdListsInReplica();

beforeEach(() => {
  jest.clearAllMocks();
});

function deleteMock() {
  return recordMock(DeletePantryItemDocument, {
    data: {
      deletePantryItem: {
        __typename: 'DeletePantryItemPayload',
        pantryItem: { __typename: 'PantryItem', id: 'item-1' },
      },
    },
  });
}

function convergedDeleteMock() {
  return recordMock(DeletePantryItemDocument, {
    data: {
      deletePantryItem: {
        __typename: 'DeletePantryItemPayload',
        converged: true,
      },
    },
  });
}

describe('usePantryItemMutations', () => {
  it('removeItem does nothing when pantryId is undefined', async () => {
    const m = deleteMock();
    const { result } = renderHookWithApollo(
      () =>
        usePantryItemMutations({
          ...defaultOptions,
          pantryId: undefined,
        }),
      { operationMocks: [m.mock] },
    );

    await act(async () => {
      await result.current.removeItem('item-1');
    });

    expect(m.fired).toEqual([]);
  });

  it('removeItem treats an item already gone as removed, not as a failure', async () => {
    // Another member deleted it first: the outcome asked for is the outcome
    // that exists, so there is nothing to restore and nothing to report.
    const { alertService } = require('#services/alertService');
    const gone = recordMock(DeletePantryItemDocument, {
      data: {
        deletePantryItem: {
          __typename: 'NotFoundError',
          code: ErrorCode.NotFound,
        },
      },
    });

    const { result } = renderHookWithApollo(
      () => usePantryItemMutations(defaultOptions),
      { operationMocks: [gone.mock] },
    );

    let removed: boolean | undefined;
    await act(async () => {
      removed = await result.current.removeItem('item-1');
    });

    expect(removed).toBe(true);
    expect(alertService.alert).not.toHaveBeenCalled();
    expect(defaultOptions.refetch).not.toHaveBeenCalled();
  });

  it('removeItem treats a converged delete as removed, with nothing to restore', async () => {
    const { alertService } = require('#services/alertService');
    landPantry({
      id: 'pantry-1',
      items: [{ id: 'item-1' }, { id: 'item-2' }],
    });
    const m = convergedDeleteMock();

    const { result } = renderHookWithApollo(
      () => usePantryItemMutations(defaultOptions),
      { operationMocks: [m.mock] },
    );

    let removed: boolean | undefined;
    await act(async () => {
      removed = await result.current.removeItem('item-1');
    });

    expect(removed).toBe(true);
    expect(heldStacks('pantry-1').map(stack => stack.id)).toEqual(['item-2']);
    expect(alertService.alert).not.toHaveBeenCalled();
    expect(defaultOptions.refetch).not.toHaveBeenCalled();
  });

  it('removeItem leaves the other stacks alone when the row is already gone', async () => {
    // Another device took the row before the user's delete.
    landPantry({ id: 'pantry-1', items: [{ id: 'item-2' }] });
    const m = convergedDeleteMock();

    const { result } = renderHookWithApollo(
      () => usePantryItemMutations(defaultOptions),
      { operationMocks: [m.mock] },
    );

    await act(async () => {
      await result.current.removeItem('item-1');
    });

    expect(heldStacks('pantry-1').map(stack => stack.id)).toEqual(['item-2']);
  });
});
