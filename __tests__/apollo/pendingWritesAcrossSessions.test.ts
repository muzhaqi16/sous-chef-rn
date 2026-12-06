import { gql } from '@apollo/client';
import { createApolloClient } from '#apollo/client';
import { apolloCachePersistence } from '#apollo/offline/ApolloCachePersistence';
import { queueManager } from '#apollo/offlineQueue/queueManager';
import { queueStore } from '#apollo/offlineQueue/queueStore';
import { pendingWritesOf } from '#apollo/pendingWrites/pendingWrites';
import { LogoutCleanup } from '#apollo/logoutCleanup';
import { storage } from '#store/deviceStorage';

const ADD_ROW = gql`
  mutation AddSessionRow {
    addSessionRow {
      id
    }
  }
`;

jest.mock('#apollo/links/index', () => {
  const apollo =
    jest.requireActual<typeof import('@apollo/client')>('@apollo/client');
  return {
    createLink: () => apollo.ApolloLink.empty(),
  };
});

jest.mock('#apollo/pendingWrites/localWriteRegistry', () => ({
  // The probe's write is no row's, so it waits in the queue alone.
  ROW_MUTATORS: {},
  REFUSED_WRITES: {},
  LOCAL_WRITES: { AddSessionRow: {} },
}));

describe('a pending write across sessions', () => {
  beforeEach(() => {
    jest.spyOn(storage, 'isReady').mockReturnValue(true);
    jest.spyOn(apolloCachePersistence, 'load').mockReturnValue(null);
    queueStore.setCurrentUserId('user-1');
    jest.spyOn(queueStore, 'getPendingWrites').mockReturnValue([
      {
        id: 'write-1',
        operationName: 'AddSessionRow',
        document: ADD_ROW,
        variables: { input: { id: 'row-1' } },
        inputs: {},
      },
    ]);
  });

  afterEach(() => jest.restoreAllMocks());

  it('goes when a session ends, and returns with the same user', async () => {
    const client = createApolloClient();
    const pending = pendingWritesOf(client.cache);
    pending.restore(queueStore.getPendingWrites());

    await LogoutCleanup.performLogoutCleanup();
    LogoutCleanup.completeLogout();

    expect(pending.get('write-1')).toBeUndefined();

    queueManager.onUserChange('user-1', null);

    expect(pending.get('write-1')).toBeDefined();
  });
});
