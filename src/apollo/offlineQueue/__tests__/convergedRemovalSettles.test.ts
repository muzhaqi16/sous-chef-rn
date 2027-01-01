/**
 * A removal replayed after the server already applied it answers a SUCCESS
 * payload — `converged: true` and no entity — or, once the server has erased
 * the removed row, a not-found. Drained against the schema through the real
 * queue store and failure handler, so a withdrawal would show as the toast it
 * raises.
 */
import type { DocumentNode } from 'graphql';
import { useApolloClient } from '@apollo/client/react';
import { renderHookWithApollo } from '#/test-utils/apolloMockProvider';
import {
  makeQueuedMutation,
  queuedMutationFor,
} from '#/test-utils/queuedMutation';
import {
  clearApolloClient,
  registerApolloClient,
} from '#apollo/clientRegistry';
import { operationNameOf, rootFieldOf } from '#apollo/utils/documentOperation';
import { useStore } from '#store';
import { ErrorCode } from '#graphql/generated/schemaTypes';
import {
  DeleteShoppingListDocument,
  RemoveItemFromShoppingListDocument,
} from '#features/shoppingList/graphql/shoppingList.generated';
import {
  DeletePantryDocument,
  DeletePantryItemDocument,
} from '#features/pantry/graphql/pantry.generated';
import { DeleteStorageLocationDocument } from '#features/catalog/graphql/storageLocation.generated';
import { DeleteRecipeDocument } from '#features/recipes/graphql/recipe.generated';
import { DeleteMealPlanDocument } from '#features/mealPlan/graphql/mealPlan.generated';
import { DeleteMealTemplateDocument } from '#features/mealPlan/graphql/mealTemplate.generated';
import { toastService } from '#services/toastService';
import { t } from '#i18n';
import { handleQueueFailure } from '../queueFailureHandler';
import { QueueManager } from '../queueManager';
import { queueStore } from '../queueStore';
import { QueueStatus } from '../types';

jest.mock('#store', () => ({
  useStore: { getState: jest.fn() },
}));

type Payload = Record<string, unknown>;

interface DeleteArgs {
  input: { id: string };
}

/** The server answering every `document` with `payload`. */
function serverAnswering(
  document: DocumentNode,
  payload: Payload | Promise<Payload>,
) {
  const asked: string[] = [];
  const resolvers = () => ({
    Mutation: {
      [rootFieldOf(document)]: (_: unknown, { input }: DeleteArgs) => {
        asked.push(input.id);
        return payload;
      },
    },
  });
  return { resolvers, asked };
}

/** A queue holding one `document` removing `list-1`, on the fake clock. */
function queueDelete(
  payload: Payload | Promise<Payload>,
  document: DocumentNode = DeleteShoppingListDocument,
  retryCount = 0,
) {
  const server = serverAnswering(document, payload);
  const { result } = renderHookWithApollo(() => useApolloClient(), {
    resolvers: server.resolvers,
  });
  registerApolloClient(result.current);
  queueStore.addMutation(
    makeQueuedMutation({
      id: 'delete-list-1',
      ...queuedMutationFor(document),
      variables: { input: { id: 'list-1' } },
      retryCount,
    }),
  );

  const withdraw = jest.fn(handleQueueFailure);
  const manager = new QueueManager({
    retryDelayMs: 10,
    processingTimeoutMs: TIMEOUT_MS,
  });
  manager.setFailureHandler(withdraw);
  jest.useFakeTimers();
  return { asked: server.asked, withdraw, manager };
}

/** Drains a queue holding one `document` removing `list-1`. */
async function drainQueuedDelete(payload: Payload, document?: DocumentNode) {
  const { manager, ...queue } = queueDelete(payload, document);
  await manager.processQueue();
  return queue;
}

const TIMEOUT_MS = 1000;

const queued = () =>
  queueStore.getMutationsForUser('user-1').map(m => [m.id, m.status]);

describe('a queued removal, replayed', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (useStore.getState as jest.Mock).mockReturnValue({
      user: { id: 'user-1' },
      accessToken: 'token',
      isOnline: true,
      apiReachable: true,
      needsTokenRefresh: false,
    });
    queueStore.clearAllQueues();
    queueStore.setCurrentUserId('user-1');
  });

  afterEach(() => {
    jest.useRealTimers();
    queueStore.clearAllQueues();
    queueStore.clearCurrentUserId();
    clearApolloClient();
  });

  it('settles as applied when the server had already removed the list', async () => {
    const { asked, withdraw } = await drainQueuedDelete({
      __typename: 'DeleteShoppingListPayload',
      converged: true,
      shoppingList: null,
    });

    expect(asked).toEqual(['list-1']);
    expect(queued()).toEqual([['delete-list-1', QueueStatus.SUCCESS]]);
    expect(queueStore.getPendingMutationsForUser('user-1')).toEqual([]);
    expect(withdraw).not.toHaveBeenCalled();
    expect(toastService.error).not.toHaveBeenCalled();

    // Landed entries leave the queue once their reconciliation window passes.
    jest.advanceTimersByTime(5000);
    expect(queued()).toEqual([]);
  });

  it('leaves the queue as well when its answer comes after the wait for it ended', async () => {
    let answer: (payload: Payload) => void = () => undefined;
    const { manager } = queueDelete(
      new Promise<Payload>(resolve => {
        answer = resolve;
      }),
      DeleteShoppingListDocument,
      // No retry left in this drain, so the write waits for the next.
      makeQueuedMutation().maxRetries,
    );
    const drained = manager.processQueue();
    await jest.advanceTimersByTimeAsync(TIMEOUT_MS);
    await drained;
    expect(queued()).toEqual([['delete-list-1', QueueStatus.PENDING]]);

    answer({
      __typename: 'DeleteShoppingListPayload',
      converged: false,
      shoppingList: { __typename: 'ShoppingList', id: 'list-1' },
    });
    await jest.advanceTimersByTimeAsync(0);
    expect(queued()).toEqual([['delete-list-1', QueueStatus.SUCCESS]]);

    jest.advanceTimersByTime(5000);
    expect(queued()).toEqual([]);
  });

  it.each(
    [
      DeletePantryItemDocument,
      DeletePantryDocument,
      DeleteStorageLocationDocument,
      DeleteShoppingListDocument,
      RemoveItemFromShoppingListDocument,
      DeleteRecipeDocument,
      DeleteMealPlanDocument,
      DeleteMealTemplateDocument,
    ].map(document => [rootFieldOf(document), document] as const),
  )(
    'settles %s as applied, saying nothing, once the server has erased the row',
    async (_field, document) => {
      const { asked, withdraw } = await drainQueuedDelete(
        {
          __typename: 'NotFoundError',
          code: ErrorCode.NotFound,
          message: 'Not found',
        },
        document,
      );

      expect(asked).toEqual(['list-1']);
      expect(queued()).toEqual([['delete-list-1', QueueStatus.SUCCESS]]);
      expect(withdraw).not.toHaveBeenCalled();
      expect(toastService.error).not.toHaveBeenCalled();
    },
  );

  it('is kept and reported when the server refuses it', async () => {
    const { asked, withdraw } = await drainQueuedDelete({
      __typename: 'ForbiddenError',
      code: ErrorCode.Forbidden,
      message: 'Not the owner',
    });

    expect(asked).toEqual(['list-1']);
    expect(withdraw).toHaveBeenCalledTimes(1);
    expect(withdraw).toHaveBeenCalledWith(
      expect.objectContaining({
        mutationId: 'delete-list-1',
        operationName: operationNameOf(DeleteShoppingListDocument),
        entityId: 'list-1',
      }),
    );
    // No list row is cached, as after the local delete: its input names it.
    expect(toastService.error).toHaveBeenCalledWith(
      t('errors.queuedChangeKeptResource', {
        resource: t('errors.resourceNames.ShoppingList'),
      }),
      undefined,
    );
    expect(queued()).toEqual([['delete-list-1', QueueStatus.REFUSED]]);
  });
});
