import { decodeRow } from '#replica/rowTables';
import type { RowStore } from '#replica/rowStore';
import { useTableRead } from '#replica/useLiveRows';
import { useSyncExternalStore } from 'react';
import { feedEngine } from '#apollo/feed/feedEngine';
import { positionOf, subscribeToPositions } from '#apollo/feed/feedPositions';
import { useIsApiUnavailable } from '#hooks/app/useIsApiUnavailable';
import type {
  ShoppingListCollaboratorFragment,
  ShoppingListOwnershipFragment,
} from '#features/shoppingList/graphql/shoppingListFragments.generated';
import {
  SHOPPING_LIST_COLLABORATOR_TABLE,
  SHOPPING_LIST_TABLE,
  type ShoppingListCollaboratorRow,
  type ShoppingListRow,
} from '#entities/shoppingList/listRows.generated';
import { holdsKind, REACH_TABLE, reachOf } from '#replica/localReplica';
import { heldReplica } from '#replica/heldReplica';
import { queueStore } from '#apollo/offlineQueue/queueStore';
import { ListStatus, SyncScopeKind } from '#graphql/generated/schemaTypes';

/** A list as the account's lists show it: no lines, no collaborators. */
export type ListedShoppingList = { __typename: 'ShoppingList' } & Pick<
  ShoppingListRow,
  | 'version'
  | 'id'
  | 'name'
  | 'isDefault'
  | 'totalItems'
  | 'completedItems'
  | 'homeId'
  | 'home'
  | 'ownerships'
>;

/** A list as its screens show it: its row, without its lines. */
export type ShoppingListDetail = {
  __typename: 'ShoppingList';
} & ShoppingListRow;

const NO_LISTS: ListedShoppingList[] = [];
const NO_COLLABORATORS: ShoppingListCollaboratorRow[] = [];

const listedOf = (list: ShoppingListRow): ListedShoppingList => ({
  __typename: 'ShoppingList',
  version: list.version,
  id: list.id,
  name: list.name,
  isDefault: list.isDefault,
  totalItems: list.totalItems,
  completedItems: list.completedItems,
  homeId: list.homeId,
  home: list.home,
  ownerships: list.ownerships,
});

const detailOf = (list: ShoppingListRow): ShoppingListDetail => ({
  ...list,
  __typename: 'ShoppingList',
});

/** A collaborator as the list's own fragment reads it. */
const collaboratorOf = (
  row: ShoppingListCollaboratorRow,
): ShoppingListCollaboratorFragment => ({
  __typename: 'ShoppingListCollaborator',
  id: row.id,
  email: row.email,
  role: row.role,
  status: row.collaboratorStatus,
  collaboratorId: row.collaboratorId,
  canEdit: row.canEdit,
  canAddItems: row.canAddItems,
  canRemoveItems: row.canRemoveItems,
  canEditItems: row.canEditItems,
  canMarkPurchased: row.canMarkPurchased,
  canInviteOthers: row.canInviteOthers,
  invitedAt: row.invitedAt,
  collaborator: row.collaborator,
});

const ownershipsOf = (list: ShoppingListRow): ShoppingListOwnershipFragment[] =>
  list.ownerships;

// A row landed without its status (an upgrade's import) is not a template.
const readLists = (store: RowStore) =>
  store
    .read(
      `SELECT * FROM ${SHOPPING_LIST_TABLE.name} WHERE status IS NOT ? ORDER BY isDefault DESC, updatedAt DESC, id`,
      [ListStatus.Template],
    )
    .map(row => listedOf(decodeRow(SHOPPING_LIST_TABLE, row)));

const readList = (store: RowStore, listId: string) => {
  const [row] = store.read(
    `SELECT * FROM ${SHOPPING_LIST_TABLE.name} WHERE id = ?`,
    [listId],
  );
  return row ? decodeRow(SHOPPING_LIST_TABLE, row) : null;
};

const readCollaborators = (store: RowStore, listId: string) =>
  store
    .read(
      `SELECT * FROM ${SHOPPING_LIST_COLLABORATOR_TABLE.name} WHERE listId = ? ORDER BY id`,
      [listId],
    )
    .map(row => decodeRow(SHOPPING_LIST_COLLABORATOR_TABLE, row));

const catchUp = async () => {
  feedEngine.catchUp();
};

// A position's kind is the feed's string.
const LIST_KIND: string = SyncScopeKind.ShoppingList;

/**
 * The account's lists from the row store, as `useShoppingListsLite` lists them.
 * They are `held` once the reach is read and every list in it read in full:
 * short of that, what the store holds is not every list, so an empty read is
 * not "no lists". Not held, they are loading while the server can be reached.
 */
export function useRowShoppingLists(active: boolean) {
  const store = heldReplica();
  const offline = useIsApiUnavailable();
  const lists = useTableRead(
    store,
    SHOPPING_LIST_TABLE.name,
    'lists',
    readLists,
    NO_LISTS,
  );
  const held = useTableRead(
    store,
    [SHOPPING_LIST_TABLE.name, REACH_TABLE],
    'lists-held',
    open => holdsKind(open, LIST_KIND),
    false,
  );
  return {
    lists: active ? lists : NO_LISTS,
    held: !active || held,
    loading: active && (!store || (!held && !offline)),
    refetch: catchUp,
  };
}

/**
 * One list's detail from the row store: the list, its collaborators and its
 * owners. A list the store does not hold is not found once the reach is read
 * and leaves it out (and no create of it waits to be sent); before that it is
 * loading while the server can be reached, and held by nobody while it cannot.
 */
export function useRowListDetail(listId: string | null) {
  const store = heldReplica();
  const offline = useIsApiUnavailable();
  const list = useTableRead(
    store,
    SHOPPING_LIST_TABLE.name,
    `list:${listId ?? ''}`,
    held => (listId ? readList(held, listId) : null),
    null,
  );
  const collaborators = useTableRead(
    store,
    SHOPPING_LIST_COLLABORATOR_TABLE.name,
    `collaborators:${listId ?? ''}`,
    held => (listId ? readCollaborators(held, listId) : NO_COLLABORATORS),
    NO_COLLABORATORS,
  );
  const reach = useTableRead(
    store,
    REACH_TABLE,
    'list-reach',
    open => reachOf(open, LIST_KIND),
    null,
  );
  const notFound =
    !!listId &&
    !list &&
    reach !== null &&
    !reach.has(listId) &&
    !queueStore.holdsCreateFor(listId);
  return {
    shoppingList: list ? detailOf(list) : null,
    collaborators: collaborators.map(collaboratorOf),
    ownerships: list ? ownershipsOf(list) : [],
    notFound,
    loading: !!listId && !list && !notFound && (!store || !offline),
    refetch: catchUp,
  };
}

/**
 * Whether a line the rows lack is gone: its list is out of the person's
 * reach, or the feed has read the list in full without it.
 */
export function useRowLineGone(listId: string | null): boolean {
  const store = heldReplica();
  const reach = useTableRead(
    store,
    REACH_TABLE,
    'list-reach',
    open => reachOf(open, LIST_KIND),
    null,
  );
  const readInFull = useSyncExternalStore(
    subscribeToPositions,
    () => !!store && !!listId && !!positionOf(listId)?.cursor,
  );
  const outOfReach = !!listId && reach !== null && !reach.has(listId);
  return outOfReach || readInFull;
}

/** Asks the feed again, as a row read's retry does. */
export const retryRowRead = catchUp;

/**
 * A list's people as the replica holds them, for what the person may do to
 * it: its collaborators, and its first owner.
 */
export function useRowListPeople(listId: string | null) {
  const store = heldReplica();
  const list = useTableRead(
    store,
    SHOPPING_LIST_TABLE.name,
    `list:${listId ?? ''}`,
    held => (listId ? readList(held, listId) : null),
    null,
  );
  const collaborators = useTableRead(
    store,
    SHOPPING_LIST_COLLABORATOR_TABLE.name,
    `collaborators:${listId ?? ''}`,
    held => (listId ? readCollaborators(held, listId) : NO_COLLABORATORS),
    NO_COLLABORATORS,
  );
  const [owner] = list?.ownerships ?? [];
  return {
    collaborators: collaborators.map(collaboratorOf),
    ownership: owner ?? null,
  };
}

/**
 * A list's row, for a reader that shapes it itself; loading, as a detail is,
 * while the server can be reached and the list is not held yet.
 */
export function useRowList(listId: string | null) {
  const store = heldReplica();
  const offline = useIsApiUnavailable();
  const list = useTableRead(
    store,
    SHOPPING_LIST_TABLE.name,
    `list:${listId ?? ''}`,
    held => (listId ? readList(held, listId) : null),
    null,
  );
  return {
    list,
    loading: !!listId && !list && (!store || !offline),
    refetch: catchUp,
  };
}

const NO_TEMPLATES: ShoppingListRow[] = [];

/** The account's templates from the replica: list rows in the TEMPLATE status. */
export function useRowTemplates(active: boolean) {
  const store = heldReplica();
  return useTableRead(
    active ? store : null,
    SHOPPING_LIST_TABLE.name,
    'templates',
    open =>
      open
        .read(
          `SELECT * FROM ${SHOPPING_LIST_TABLE.name} WHERE status = ? ORDER BY updatedAt DESC, id`,
          [ListStatus.Template],
        )
        .map(row => decodeRow(SHOPPING_LIST_TABLE, row)),
    NO_TEMPLATES,
  );
}
