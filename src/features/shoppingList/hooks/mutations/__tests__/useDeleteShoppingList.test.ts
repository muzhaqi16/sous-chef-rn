import { makeCache } from '#apollo/cache';
import type { MockFor } from '#/test-utils/apolloMockProvider';
import { renderHookWithApollo } from '#/test-utils/apolloMockProvider';
import { drained } from '#/test-utils/drainTimers';
import { attachReplicaForSeeds } from '#/test-utils/listRowSeed';
import {
  heldLineIds,
  heldList,
  holdListsInReplica,
  landLines,
  landLists,
} from '#/test-utils/fixtures/shoppingListFixtures';
import { ErrorCode } from '#graphql/generated/schemaTypes';
import { DeleteShoppingListDocument } from '#features/shoppingList/graphql/shoppingList.generated';
import { useDeleteShoppingList } from '../useDeleteShoppingList';
import { toastService } from '#services/toastService';

holdListsInReplica();

const LIST_ID = 'list-1';

/** The list the device holds, two lines on it, its writes shown in its rows. */
function holdingList() {
  const cache = makeCache();
  landLists([
    {
      __typename: 'ShoppingList',
      id: LIST_ID,
      homeId: 'home-1',
      totalItems: 12,
    },
  ]);
  landLines(
    LIST_ID,
    ['a', 'b'].map(id => ({
      __typename: 'ShoppingListItem',
      id,
      purchaseInfo: { isPurchased: false },
    })),
  );
  attachReplicaForSeeds(cache);
  return cache;
}

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

describe('useDeleteShoppingList', () => {
  beforeEach(() => jest.clearAllMocks());

  it('toasts localized copy, not the server’s English', async () => {
    // The server's message is unlocalizable by construction: the client sends
    // no `Accept-Language` and the token carries no locale, so an es / it / sq
    // user gets a translated title over an English body.
    const failure: MockFor<typeof DeleteShoppingListDocument> = {
      request: { query: DeleteShoppingListDocument, variables: () => true },
      error: new Error('An unexpected database error occurred'),
      maxUsageCount: Number.POSITIVE_INFINITY,
    };

    const { result } = renderHookWithApollo(() => useDeleteShoppingList(), {
      operationMocks: [failure],
    });

    await drained(() => result.current.deleteShoppingList('list-1'));
    expect(toastService.error).toHaveBeenCalled();
    expect(toastService.error).not.toHaveBeenCalledWith(
      'An unexpected database error occurred',
    );
  });

  it('brings a refused delete back with its items', async () => {
    const cache = holdingList();
    const refusal: MockFor<typeof DeleteShoppingListDocument> = {
      request: { query: DeleteShoppingListDocument, variables: () => true },
      result: {
        data: {
          deleteShoppingList: {
            __typename: 'ForbiddenError',
            code: ErrorCode.Forbidden,
          },
        },
      },
    };
    const { result } = renderHookWithApollo(() => useDeleteShoppingList(), {
      cache,
      operationMocks: [refusal],
    });

    let kept: boolean | undefined;
    kept = await drained(() => result.current.deleteShoppingList(LIST_ID));

    expect(kept).toBe(false);
    expect(heldList(LIST_ID)?.totalItems).toBe(12);
    expect(heldLineIds(LIST_ID, false)).toEqual(['a', 'b']);
  });
});
