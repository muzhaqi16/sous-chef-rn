import { decodeRow } from '#replica/rowTables';
import { createElement, type ReactNode } from 'react';
import { ApolloLink } from '@apollo/client';
import { ApolloProvider } from '@apollo/client/react';
import { act, renderHook } from '@testing-library/react-native';
import { createQueueLink } from '#apollo/offlineQueue/queueLink';
import { queueStore } from '#apollo/offlineQueue/queueStore';
import { resetSessionScopedStores } from '#store/sessionScopedStores';
import { useStore } from '#store';
import { registerTestClient } from '#/test-utils/registeredClient';
import { operationNameOf } from '#apollo/utils/documentOperation';
import { UpdateShoppingListDocument } from '#features/shoppingList/graphql/shoppingList.generated';
import { useEditList } from '#features/shoppingList/offline/listWrites';
import {
  SHOPPING_LIST_DEFAULTS,
  SHOPPING_LIST_TABLE,
} from '#entities/shoppingList/listRows.generated';
import { endReplicaProcess, restoreReplica } from '#replica/localReplica';
import { showReplicaIn } from '#apollo/pendingWrites/pendingWrites';
import { heldReplica, heldReplicaWrites } from '#replica/heldReplica';
import { REPLICA_SCOPES } from '#apollo/feed/feedRegistry';
import { ROW_MUTATORS } from '#apollo/pendingWrites/localWriteRegistry';

/**
 * With the row store open, the list's write hooks send as they always do:
 * `useLocalWrite` reaches the row store through the client's pending writes,
 * and the queue journals the write as before.
 */

const LIST = 'list-1';

beforeEach(() => {
  queueStore.setCurrentUserId('user-1');
  useStore.setState({
    user: {
      id: 'user-1',
      email: 'test@souschef.dev',
      isEmailVerified: true,
      isOnboarded: true,
    },
    isOnline: false,
    apiReachable: false,
  });
});

afterEach(() => {
  resetSessionScopedStores();
  endReplicaProcess();
  queueStore.clearQueueForUser('user-1');
  useStore.setState({ user: null, isOnline: true, apiReachable: true });
});

it('renames a list in the row store, its lock read from the row, and queues it', async () => {
  const client = registerTestClient(
    [],
    [createQueueLink(), ApolloLink.empty()],
  );
  restoreReplica(REPLICA_SCOPES, ROW_MUTATORS, showReplicaIn(client.cache));
  const store = heldReplica();
  heldReplicaWrites()?.applyServer({
    rows: [
      {
        table: 'shopping_list',
        row: {
          ...SHOPPING_LIST_DEFAULTS.fields,
          __typename: 'ShoppingList',
          id: LIST,
          version: 3,
          name: 'Groceries',
        },
      },
    ],
  });
  const { result } = renderHook(() => useEditList(), {
    wrapper: ({ children }: { children: ReactNode }) =>
      createElement(ApolloProvider, { client, children }),
  });

  await act(async () => {
    await result.current.saveDetails(LIST, { name: 'Weekly shop' });
  });

  const [row] =
    store?.read('SELECT * FROM shopping_list WHERE id = ?', [LIST]) ?? [];
  expect(row && decodeRow(SHOPPING_LIST_TABLE, row)).toMatchObject({
    name: 'Weekly shop',
  });
  expect(queueStore.getPendingWrites()).toEqual([
    expect.objectContaining({
      operationName: operationNameOf(UpdateShoppingListDocument),
      variables: expect.objectContaining({
        input: expect.objectContaining({
          id: LIST,
          name: 'Weekly shop',
          version: 3,
        }),
      }),
    }),
  ]);
});
