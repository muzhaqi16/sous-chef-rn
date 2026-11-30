import { decodeRow } from '#apollo/rowStore/rowTables';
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
import { UpdateShoppingListItemDocument } from '#features/shoppingList/graphql/shoppingList.generated';
import { useToggleShoppingItem } from '#features/shoppingList/hooks/mutations/useToggleShoppingItem';
import { SHOPPING_LIST_ITEM_TABLE } from '../listRows.generated';
import {
  endListRowStoreProcess,
  heldListRowStore,
  heldListRowWrites,
  restoreListRows,
} from '../listRowStore';

// The build holds lists as rows, as launch's restore step reads it.
jest.mock('#config/featureFlags', () => ({
  ...jest.requireActual<typeof import('#config/featureFlags')>(
    '#config/featureFlags',
  ),
  buildAllows: () => true,
}));

/**
 * With the row store open, the list's write hooks send as they always do:
 * `useLocalWrite` reaches the row store through the client's pending writes,
 * and the queue journals the write as before.
 */

const LIST = 'list-1';
const LINE = 'line-1';

beforeEach(() => {
  queueStore.setCurrentUserId('user-1');
  useStore.setState({
    user: {
      id: 'user-1',
      email: 'test@souschef.dev',
      emailVerified: true,
      onBoarded: true,
    },
    isOnline: false,
    apiReachable: false,
  });
});

afterEach(() => {
  resetSessionScopedStores();
  endListRowStoreProcess();
  queueStore.clearQueueForUser('user-1');
  useStore.setState({ user: null, isOnline: true, apiReachable: true });
});

it('ticks a line in the row store, and queues it as before', async () => {
  const client = registerTestClient(
    [],
    [createQueueLink(), ApolloLink.empty()],
  );
  restoreListRows(client.cache);
  const store = heldListRowStore();
  heldListRowWrites()?.applyServer({
    rows: [
      {
        table: 'shopping_list',
        row: {
          __typename: 'ShoppingList',
          id: LIST,
          version: 1,
          totalItems: 1,
        },
      },
      {
        table: 'shopping_list_item',
        row: {
          __typename: 'ShoppingListItem',
          id: LINE,
          version: 4,
          itemName: 'Milk',
          shoppingList: { id: LIST },
          purchaseInfo: { isPurchased: false, movedToPantryAt: null },
        },
      },
    ],
  });
  const { result } = renderHook(
    () => useToggleShoppingItem({ listId: LIST, refetch: async () => {} }),
    {
      wrapper: ({ children }: { children: ReactNode }) =>
        createElement(ApolloProvider, { client, children }),
    },
  );

  let sent: unknown;
  await act(async () => {
    sent = await result.current.toggleItem(LINE);
  });

  const [row] =
    store?.read('SELECT * FROM shopping_list_item WHERE id = ?', [LINE]) ?? [];
  expect(sent).toBe(true);
  expect(row && decodeRow(SHOPPING_LIST_ITEM_TABLE, row)).toMatchObject({
    isPurchased: true,
  });
  expect(queueStore.getPendingWrites()).toEqual([
    expect.objectContaining({
      operationName: operationNameOf(UpdateShoppingListItemDocument),
      variables: expect.objectContaining({
        input: expect.objectContaining({ id: LINE, version: 4 }),
      }),
    }),
  ]);
});
