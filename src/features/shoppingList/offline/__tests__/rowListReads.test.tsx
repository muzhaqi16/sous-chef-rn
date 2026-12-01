import { act } from '@testing-library/react-native';
import { renderHookWithApollo } from '#/test-utils/apolloMockProvider';
import { useDataState } from '#hooks/data/useDataState';
import { resetSessionScopedStores } from '#store/sessionScopedStores';
import { useStore } from '#store';
import { CollaboratorStatus } from '#graphql/generated/schemaTypes';
import { usePaginatedShoppingItems } from '#features/shoppingList/hooks/usePaginatedShoppingItems';
import { useShoppingListDetails } from '#features/shoppingList/hooks/useShoppingListDetails';
import { useShoppingListsLite } from '#features/shoppingList/hooks/useShoppingListsLite';
import {
  endReplicaProcess,
  heldReplicaWrites,
  openReplica,
} from '#replica/localReplica';
import { REPLICA_SCOPES } from '#apollo/feed/feedRegistry';

/**
 * With `localReplica` on, the list's read hooks answer from the row store in
 * the shapes their Apollo reads return (the typecheck holds the shapes).
 */

const owner = {
  __typename: 'ShoppingListOwnership',
  id: 'own-1',
  userId: 'user-1',
  user: {
    __typename: 'User',
    id: 'user-1',
    email: 'test@souschef.dev',
    displayName: 'Test',
    profile: null,
  },
};

const list = (
  id: string,
  name: string,
  over: Record<string, unknown> = {},
) => ({
  table: 'shopping_list',
  row: {
    __typename: 'ShoppingList',
    id,
    version: 1,
    name,
    isTemplate: false,
    isDefault: false,
    totalItems: 1,
    completedItems: 0,
    ownerships: [owner],
    ...over,
  },
});

beforeEach(() => {
  openReplica(REPLICA_SCOPES);
  heldReplicaWrites()?.applyServer({
    rows: [
      list('list-1', 'Groceries', { isDefault: true }),
      list('list-2', 'Weekly template', { isTemplate: true }),
      {
        table: 'shopping_list_item',
        row: {
          __typename: 'ShoppingListItem',
          id: 'line-1',
          version: 1,
          itemName: 'Milk',
          sortOrder: 'a1',
          shoppingList: { __typename: 'ShoppingList', id: 'list-1' },
          purchaseInfo: {
            __typename: 'ShoppingListItemPurchaseInfo',
            isPurchased: false,
            movedToPantryAt: null,
          },
        },
      },
      {
        table: 'shopping_list_collaborator',
        row: {
          __typename: 'ShoppingListCollaborator',
          id: 'collab-1',
          email: 'friend@souschef.dev',
          collaboratorStatus: CollaboratorStatus.Active,
          shoppingList: { __typename: 'ShoppingList', id: 'list-1' },
        },
      },
    ],
  });
});

afterEach(() => {
  resetSessionScopedStores();
  endReplicaProcess();
  useStore.setState({ isOnline: true, apiReachable: true });
});

it('lists the lists the store holds, templates aside', () => {
  const { result } = renderHookWithApollo(() => useShoppingListsLite(), {
    operationMocks: [],
  });

  expect(result.current.lists.map(each => each.name)).toEqual(['Groceries']);
  expect(result.current.state).toBe('ready');
});

it("reads a list's detail with its collaborators and owners", () => {
  const { result } = renderHookWithApollo(
    () => useShoppingListDetails('list-1'),
    { operationMocks: [] },
  );

  expect(result.current.name).toBe('Groceries');
  expect(result.current.collaborators).toEqual([
    expect.objectContaining({
      id: 'collab-1',
      status: CollaboratorStatus.Active,
    }),
  ]);
  expect(result.current.ownerships).toEqual([
    expect.objectContaining({ userId: 'user-1' }),
  ]);
  expect(result.current.isShared).toBe(true);
});

it("reads a held list's lines", () => {
  const { result } = renderHookWithApollo(
    () => usePaginatedShoppingItems({ listId: 'list-1' }),
    { operationMocks: [] },
  );

  expect(
    result.current.state.unpurchased.items.map(node => node.itemName),
  ).toEqual(['Milk']);
  expect(result.current.state.loading).toBe(false);
});

it('reads a list the device does not hold as offline, never as empty', () => {
  act(() => {
    useStore.setState({ isOnline: false, apiReachable: false });
  });

  const { result } = renderHookWithApollo(
    () => {
      const { state } = usePaginatedShoppingItems({ listId: 'list-9' });
      return useDataState({
        loading: state.loading,
        error: state.error,
        hasResult: state.unpurchased.totalCount !== undefined,
        isEmpty: state.unpurchased.items.length === 0,
      });
    },
    { operationMocks: [] },
  );

  expect(result.current).toBe('offline');
});

it('waits for a list the device does not hold while the server is reachable', () => {
  const { result } = renderHookWithApollo(
    () => usePaginatedShoppingItems({ listId: 'list-9' }),
    { operationMocks: [] },
  );

  expect(result.current.state.loading).toBe(true);
});
