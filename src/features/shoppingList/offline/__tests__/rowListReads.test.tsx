import { act } from '@testing-library/react-native';
import { renderHookWithApollo } from '#/test-utils/apolloMockProvider';
import { useDataState } from '#hooks/app/useDataState';
import { resetSessionScopedStores } from '#store/sessionScopedStores';
import { useStore } from '#store';
import {
  CollaboratorRole,
  CollaboratorStatus,
  ListStatus,
} from '#graphql/generated/schemaTypes';
import { usePaginatedShoppingItems } from '#features/shoppingList/hooks/usePaginatedShoppingItems';
import { useShoppingListDetails } from '#features/shoppingList/hooks/useShoppingListDetails';
import { useShoppingListPermissions } from '#features/shoppingList/hooks/useShoppingListPermissions';
import { useShoppingListsLite } from '#features/shoppingList/hooks/useShoppingListsLite';
import { useShoppingListsQuery } from '#features/shoppingList/hooks/useShoppingListsQuery';
import { useShoppingListItemsQuery } from '#features/shoppingList/hooks/useShoppingListItemsQuery';
import {
  endReplicaProcess,
  openReplica,
  writePosition,
  writeReach,
} from '#replica/localReplica';
import { heldReplica, heldReplicaWrites } from '#replica/heldReplica';
import { REPLICA_SCOPES } from '#apollo/feed/feedRegistry';
import { ROW_MUTATORS } from '#apollo/pendingWrites/localWriteRegistry';

/**
 * With the replica open, the list's read hooks answer from the row store in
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
    status: ListStatus.Active,
    isDefault: false,
    totalItems: 1,
    completedItems: 0,
    ownerships: [owner],
    ...over,
  },
});

beforeEach(() => {
  openReplica(REPLICA_SCOPES, ROW_MUTATORS);
  heldReplicaWrites()?.applyServer({
    rows: [
      list('list-1', 'Groceries', { isDefault: true }),
      list('list-2', 'Weekly template', { status: ListStatus.Template }),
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
          priceEstimate: { __typename: 'PriceEstimate', estimated: null },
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

it.each([
  {
    what: 'a list the device does not hold',
    listId: 'list-9',
    replicaOpen: true,
    lists: 'ready',
  },
  {
    what: 'a held list, and the lists, before the replica opens',
    listId: 'list-1',
    replicaOpen: false,
    lists: 'loading',
  },
])(
  'waits for $what while the server is reachable',
  ({ listId, replicaOpen, lists }) => {
    if (!replicaOpen) endReplicaProcess();

    const { result } = renderHookWithApollo(
      () => ({
        lines: usePaginatedShoppingItems({ listId }).state.loading,
        detail: useShoppingListItemsQuery(listId).loading,
        lists: useShoppingListsLite().state,
      }),
      { operationMocks: [] },
    );

    expect(result.current).toEqual({ lines: true, detail: true, lists });
  },
);

/** The feed's read of the reach: these lists, each read in full. */
const reachRead = (listIds: readonly string[]) => {
  heldReplica()?.transaction(tx => {
    writeReach(tx, 'SHOPPING_LIST', listIds);
    for (const id of listIds)
      writePosition(tx, 'SHOPPING_LIST', id, 'c1', { at: 0, language: 'en' });
  });
};

it('shows a list the replica gains in the main switcher at once, and drops one it loses', () => {
  const { result } = renderHookWithApollo(() => useShoppingListsQuery(), {
    operationMocks: [],
  });
  expect(result.current.lists.map(each => each.id)).toEqual(['list-1']);

  act(() => {
    heldReplicaWrites()?.applyServer({ rows: [list('list-3', 'Party')] });
  });
  expect(result.current.lists.map(each => each.id)).toEqual([
    'list-1',
    'list-3',
  ]);

  act(() => {
    heldReplicaWrites()?.applyServer({
      removed: [{ table: 'shopping_list', id: 'list-1' }],
    });
  });
  expect(result.current.lists.map(each => each.id)).toEqual(['list-3']);
});

it('reads a list outside the reach as not found once the reach is read', () => {
  const { result } = renderHookWithApollo(
    () => useShoppingListItemsQuery('list-9'),
    { operationMocks: [] },
  );
  expect(result.current).toMatchObject({ notFound: false, loading: true });

  act(() => reachRead(['list-1']));

  expect(result.current).toMatchObject({ notFound: true, loading: false });
});

describe('before the feed has read the reach', () => {
  beforeEach(() => {
    resetSessionScopedStores();
  });

  const listsState = () =>
    renderHookWithApollo(() => useShoppingListsLite().state, {
      operationMocks: [],
    });

  it('reads no lists as loading while the server can be reached, never as none', () => {
    expect(listsState().result.current).toBe('loading');
  });

  it('reads no lists as offline while it cannot', () => {
    act(() => {
      useStore.setState({ isOnline: false, apiReachable: false });
    });

    expect(listsState().result.current).toBe('offline');
  });

  it('reads no lists as none once the reach says so', () => {
    const { result } = listsState();

    act(() => reachRead([]));

    expect(result.current).toBe('empty');
  });
});

it("resolves a collaborator's and the owner's permissions from the rows", () => {
  heldReplicaWrites()?.applyServer({
    rows: [
      {
        table: 'shopping_list_collaborator',
        row: {
          __typename: 'ShoppingListCollaborator',
          id: 'collab-2',
          collaboratorId: 'user-2',
          role: CollaboratorRole.Contributor,
          collaboratorStatus: CollaboratorStatus.Active,
          canAddItems: true,
          canMarkPurchased: true,
          canEditItems: true,
          canRemoveItems: false,
          canEdit: false,
          shoppingList: { __typename: 'ShoppingList', id: 'list-1' },
        },
      },
    ],
  });
  // Offline, and nothing of the list in Apollo's cache.
  act(() => {
    useStore.setState({ isOnline: false, apiReachable: false });
  });
  const permissionsOf = (userId: string) =>
    renderHookWithApollo(
      () =>
        useShoppingListPermissions(
          useShoppingListDetails('list-1').shoppingList,
          userId,
        ),
      { operationMocks: [] },
    ).result.current;

  expect(permissionsOf('user-2')).toMatchObject({
    resolved: true,
    canAddItems: true,
    canMarkPurchased: true,
    canEditList: false,
  });
  expect(permissionsOf('user-1')).toMatchObject({
    resolved: true,
    canEditList: true,
  });
});
