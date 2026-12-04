/**
 * A refused queued update is withdrawn by evicting its row. The row still
 * exists on the server, so after the drain it has to be readable again in its
 * list, with the server's value rather than the refused local one.
 */
import type { ApolloClient } from '@apollo/client';
import { useApolloClient, useQuery } from '@apollo/client/react';
import {
  recordMock,
  renderHookWithApollo,
} from '#/test-utils/apolloMockProvider';
import { operationNameOf } from '#apollo/utils/documentOperation';
import { MyRecipesDocument } from '#features/recipes/screens/useRecipeManagement.generated';
import { UpdateRecipeDocument } from '#features/recipes/graphql/recipe.generated';
import {
  handleQueueFailure,
  registerQueueFailureHandler,
} from '../queueFailureHandler';
import { queueManager } from '../queueManager';
import { queueStore } from '../queueStore';
import { makeQueuedMutation } from '#/test-utils/queuedMutation';
import { drainTimers } from '#/test-utils/drainTimers';

const mockClientHolder: { client: ApolloClient | null } = { client: null };
// The handler reads the client at call time, so each test's holds.
jest.mock('#apollo/clientRegistry', () => ({
  ...jest.requireActual('#apollo/clientRegistry'),
  requireApolloClient: () => mockClientHolder.client,
}));

const variables = { first: 20 };

/** Only what the test reads; the helper completes the rest from the SDL. */
const serverList = {
  me: {
    id: 'user-1',
    recipesConnection: {
      edges: [{ cursor: 'c-1', node: { id: 'recipe-1', name: 'Weeknights' } }],
    },
  },
};

const rowNames = (client: ApolloClient) =>
  client.cache
    .readQuery({ query: MyRecipesDocument, variables })
    ?.me?.recipesConnection.edges.map(edge => edge.node.name);

describe('withdrawing a refused queued update', () => {
  let whenIdle: jest.SpyInstance;

  beforeEach(() => {
    jest.useFakeTimers();
    whenIdle = jest.spyOn(queueManager, 'whenIdle').mockResolvedValue();
  });
  afterEach(() => {
    jest.useRealTimers();
    whenIdle.mockRestore();
    mockClientHolder.client = null;
  });

  it('leaves the row readable in its list with the server value', async () => {
    const list = recordMock(MyRecipesDocument, {
      data: serverList,
    });
    const { result } = renderHookWithApollo(
      () => ({
        client: useApolloClient(),
        query: useQuery(MyRecipesDocument, { variables }),
      }),
      { operationMocks: [list.mock] },
    );
    await drainTimers();
    expect(result.current.query.data).toBeDefined();
    const { client } = result.current;
    mockClientHolder.client = client;

    // The local edit the server went on to refuse.
    client.cache.modify({
      id: client.cache.identify({
        __typename: 'Recipe',
        id: 'recipe-1',
      }),
      fields: { name: () => 'Weekends' },
    });
    expect(rowNames(client)).toEqual(['Weekends']);
    const readsBefore = list.fired.length;

    handleQueueFailure({
      mutationId: 'q-1',
      operationName: operationNameOf(UpdateRecipeDocument),
      entityType: 'Recipe',
      entityId: 'recipe-1',
      subjectType: 'Recipe',
      variables: { input: { id: 'recipe-1', name: 'Weekends', version: 1 } },
      error: {
        type: 'server',
        message: 'refused',
        code: 'VALIDATION_ERROR',
        timestamp: 0,
        retryable: false,
      },
    });

    await drainTimers();
    expect(list.fired.length).toBeGreaterThan(readsBefore);
    expect(rowNames(client)).toEqual(['Weeknights']);
  });

  // The reread is network-only for every active query. Run while another write
  // is still queued, it replaces that write's local value with the server's
  // older one, and the person watches their change revert.
  describe('while other writes are still queued', () => {
    const refusal = () =>
      handleQueueFailure({
        mutationId: 'q-1',
        operationName: operationNameOf(UpdateRecipeDocument),
        entityType: 'Recipe',
        entityId: 'recipe-1',
        subjectType: 'Recipe',
        variables: { input: { id: 'recipe-1', name: 'Weekends', version: 1 } },
        error: {
          type: 'server',
          message: 'refused',
          code: 'VALIDATION_ERROR',
          timestamp: 0,
          retryable: false,
        },
      });

    afterEach(() => {
      queueStore.clearAllQueues();
      queueStore.clearCurrentUserId();
    });

    it('waits, and rereads once a later pass drains the queue', async () => {
      const list = recordMock(MyRecipesDocument, {
        data: serverList,
      });
      const { result } = renderHookWithApollo(
        () => ({
          client: useApolloClient(),
          query: useQuery(MyRecipesDocument, { variables }),
        }),
        { operationMocks: [list.mock, list.mock] },
      );
      await drainTimers();
      expect(result.current.query.data).toBeDefined();
      mockClientHolder.client = result.current.client;
      registerQueueFailureHandler();

      queueStore.setCurrentUserId('user-1');
      queueStore.addMutation(
        makeQueuedMutation({ id: 'still-queued', userId: 'user-1' }),
      );
      const readsBefore = list.fired.length;

      refusal();
      await drainTimers();
      expect(list.fired.length).toBe(readsBefore);

      queueStore.removeMutation('still-queued');
      queueManager['drainedHandler']?.('replay');

      await drainTimers();
      expect(list.fired.length).toBeGreaterThan(readsBefore);
    });
  });
});
