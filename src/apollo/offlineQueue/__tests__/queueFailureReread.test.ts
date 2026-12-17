/**
 * A refused queued change with no local write is withdrawn by evicting its
 * entity. The entity still exists on the server, so after the drain it has to
 * be readable again in its list, as the server has it rather than as the
 * refused change left it.
 */
import type { ApolloClient } from '@apollo/client';
import { useApolloClient, useQuery } from '@apollo/client/react';
import { act } from '@testing-library/react-native';
import {
  recordMock,
  renderHookWithApollo,
} from '#/test-utils/apolloMockProvider';
import { operationNameOf } from '#apollo/utils/documentOperation';
import { createRemoveFromParentConnectionUpdater } from '#apollo/utils/cacheUpdaters';
import { HomeInviteSurfaceDocument } from '#features/home/components/useHomeInviteSurface.generated';
import { DeleteHomeInviteDocument } from '#operations/home/home.generated';
import {
  handleQueueFailure,
  registerQueueFailureHandler,
} from '../queueFailureHandler';
import { queueManager } from '../queueManager';
import { queueStore } from '../queueStore';
import { makeQueuedMutation } from '#/test-utils/queuedMutation';
import { operationLog } from '#/test-utils/operationLog';
import type { FailedMutationInfo } from '../types';

const mockClientHolder: { client: ApolloClient | null } = { client: null };
// The handler reads the client at call time, so each test's holds.
jest.mock('#apollo/clientRegistry', () => ({
  ...jest.requireActual('#apollo/clientRegistry'),
  requireApolloClient: () => mockClientHolder.client,
}));

const variables = { homeId: 'home-1' };

/** Only what the test reads; the helper completes the rest from the SDL. */
const serverList = {
  home: {
    id: 'home-1',
    invitesConnection: {
      edges: [{ node: { id: 'invite-1', email: 'ana@example.com' } }],
    },
  },
};

const removeFromInvites = createRemoveFromParentConnectionUpdater(
  'Home',
  'invitesConnection',
  'HomeInvite',
);

const rowNames = (client: ApolloClient) =>
  client.cache
    .readQuery({ query: HomeInviteSurfaceDocument, variables })
    ?.home?.invitesConnection.edges.map(edge => edge.node.email);

/** The server would not take the revoke: the invite still stands. */
const refusedRevoke: FailedMutationInfo = {
  mutationId: 'q-1',
  operationName: operationNameOf(DeleteHomeInviteDocument),
  entityType: 'HomeInvite',
  entityId: 'invite-1',
  subjectType: 'HomeInvite',
  variables: { input: { id: 'invite-1' } },
  error: {
    type: 'server',
    message: 'refused',
    code: 'VALIDATION_ERROR',
    timestamp: 0,
    retryable: false,
  },
};

describe('withdrawing a refused queued update', () => {
  let whenIdle: jest.SpyInstance;

  beforeEach(() => {
    whenIdle = jest.spyOn(queueManager, 'whenIdle').mockResolvedValue();
  });
  afterEach(() => {
    whenIdle.mockRestore();
    mockClientHolder.client = null;
  });

  it('leaves the entity readable in its list as the server has it', async () => {
    const list = recordMock(HomeInviteSurfaceDocument, {
      data: serverList,
    });
    const log = operationLog();
    const { result } = renderHookWithApollo(
      () => ({
        client: useApolloClient(),
        query: useQuery(HomeInviteSurfaceDocument, { variables }),
      }),
      { operationMocks: [list.mock], links: [log.link] },
    );
    await log.landed(HomeInviteSurfaceDocument);
    expect(result.current.query.data).toBeDefined();
    const { client } = result.current;
    mockClientHolder.client = client;

    // The local change the server went on to refuse.
    removeFromInvites(client.cache, 'home-1', 'invite-1');
    expect(rowNames(client)).toEqual([]);
    const readsBefore = list.fired.length;

    handleQueueFailure(refusedRevoke);

    await log.landed(HomeInviteSurfaceDocument, 2);
    expect(list.fired.length).toBeGreaterThan(readsBefore);
    expect(rowNames(client)).toEqual(['ana@example.com']);
  });

  // The reread is network-only for every active query. Run while another write
  // is still queued, it replaces that write's local value with the server's
  // older one, and the person watches their change revert.
  describe('while other writes are still queued', () => {
    afterEach(() => {
      queueStore.clearAllQueues();
      queueStore.clearCurrentUserId();
    });

    it('waits, and rereads once a later pass drains the queue', async () => {
      const list = recordMock(HomeInviteSurfaceDocument, {
        data: serverList,
      });
      const log = operationLog();
      const { result } = renderHookWithApollo(
        () => ({
          client: useApolloClient(),
          query: useQuery(HomeInviteSurfaceDocument, { variables }),
        }),
        { operationMocks: [list.mock, list.mock], links: [log.link] },
      );
      await log.landed(HomeInviteSurfaceDocument);
      expect(result.current.query.data).toBeDefined();
      mockClientHolder.client = result.current.client;
      registerQueueFailureHandler();

      queueStore.setCurrentUserId('user-1');
      queueStore.addMutation(
        makeQueuedMutation({ id: 'still-queued', userId: 'user-1' }),
      );
      const readsBefore = list.fired.length;

      handleQueueFailure(refusedRevoke);
      // The reread is decided once the queue reports idle.
      await act(async () => {
        await whenIdle.mock.results.at(-1)?.value;
      });
      expect(list.fired.length).toBe(readsBefore);

      queueStore.removeMutation('still-queued');
      queueManager['drainedHandler']?.('replay');

      await log.landed(HomeInviteSurfaceDocument, 2);
      expect(list.fired.length).toBeGreaterThan(readsBefore);
    });
  });
});
