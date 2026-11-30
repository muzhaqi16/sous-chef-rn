import { decodeRow } from '#apollo/rowStore/rowTables';
import type { RowStore } from '#apollo/rowStore/rowStore';
import { useTableRead } from '#apollo/rowStore/useLiveRows';
import { feedEngine } from '#apollo/feed/feedEngine';
import { useIsApiUnavailable } from '#hooks/app/useIsApiUnavailable';
import type { GetShoppingListsLiteQuery } from '#features/shoppingList/graphql/shoppingList.generated';
import type {
  ShoppingListCollaboratorFragment,
  ShoppingListOwnershipFragment,
} from '#features/shoppingList/graphql/shoppingListFragments.generated';
import type { ShoppingListDetail } from '#features/shoppingList/hooks/useShoppingListItemsQuery';
import {
  SHOPPING_LIST_COLLABORATOR_TABLE,
  SHOPPING_LIST_TABLE,
  type ShoppingListCollaboratorRow,
  type ShoppingListRow,
} from './listRows.generated';
import { heldListRowStore } from './listRowStore';

export type ListedShoppingList =
  GetShoppingListsLiteQuery['shoppingLists']['edges'][number]['node'];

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

/** A list as its detail read selects it, its collaborators the first page. */
const detailOf = (
  list: ShoppingListRow,
  collaborators: readonly ShoppingListCollaboratorRow[],
): ShoppingListDetail => ({
  __typename: 'ShoppingList',
  id: list.id,
  name: list.name,
  version: list.version,
  updatedAt: list.updatedAt,
  isDefault: list.isDefault,
  status: list.status,
  isCompleted: list.isCompleted,
  completedShopDate: list.completedShopDate,
  isRecurring: list.isRecurring,
  recurringPattern: list.recurringPattern,
  recurringInterval: list.recurringInterval,
  nextRecurringDate: list.nextRecurringDate,
  isTemplate: list.isTemplate,
  templateName: list.templateName,
  description: list.description,
  tags: list.tags,
  basedOnTemplate: list.basedOnTemplate,
  reminderEnabled: list.reminderEnabled,
  reminderDate: list.reminderDate,
  budgetAmount: list.budgetAmount,
  totalCost: list.totalCost,
  currency: list.currency,
  priceTracking: list.priceTracking,
  targetStore: list.targetStore,
  totalItems: list.totalItems,
  completedItems: list.completedItems,
  homeId: list.homeId,
  canMoveToPantry: list.canMoveToPantry,
  shareCode: list.shareCode,
  isPublic: list.isPublic,
  shareLink: list.shareLink,
  home: list.home,
  ownerships: list.ownerships.map(({ id }) => ({
    __typename: 'ShoppingListOwnership',
    id,
  })),
  collaboratorsConnection: {
    __typename: 'ShoppingListCollaboratorConnection',
    edges: collaborators.map(({ id }) => ({
      __typename: 'ShoppingListCollaboratorEdge',
      cursor: id,
      node: { __typename: 'ShoppingListCollaborator', id },
    })),
    pageInfo: { __typename: 'PageInfo', hasNextPage: false, endCursor: null },
    totalCount: collaborators.length,
  },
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

const readLists = (store: RowStore) =>
  store
    .read(
      `SELECT * FROM ${SHOPPING_LIST_TABLE.name} WHERE isTemplate = 0 OR isTemplate IS NULL ORDER BY isDefault DESC, updatedAt DESC, id`,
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

/** The account's lists from the row store, as `useShoppingListsLite` lists them. */
export function useRowShoppingLists(active: boolean) {
  const store = heldListRowStore();
  const lists = useTableRead(
    store,
    SHOPPING_LIST_TABLE.name,
    'lists',
    readLists,
    NO_LISTS,
  );
  return {
    lists: active ? lists : NO_LISTS,
    loading: active && !store,
    refetch: catchUp,
  };
}

/**
 * One list's detail from the row store: the list, its collaborators and its
 * owners. A list the store does not hold is loading while the server can be
 * reached, and held by nobody while it cannot.
 */
export function useRowListDetail(listId: string | null) {
  const store = heldListRowStore();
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
  return {
    shoppingList: list ? detailOf(list, collaborators) : null,
    collaborators: collaborators.map(collaboratorOf),
    ownerships: list ? ownershipsOf(list) : [],
    loading: !!listId && !list && (!store || !offline),
    refetch: catchUp,
  };
}
