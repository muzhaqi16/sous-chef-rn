import { feedOnReplicaOnly, type RowFeedSpec } from '#apollo/feed/rowFeed';
import { heldUnder } from '#replica/heldRows';
import { SyncScopeKind } from '#graphql/generated/schemaTypes';
import { selectedShoppingListId } from '#store/accessors';
import {
  LIST_ROW_TABLES,
  SHOPPING_LIST_COLLABORATOR_TABLE,
  SHOPPING_LIST_ITEM_TABLE,
  SHOPPING_LIST_TABLE,
} from '#entities/shoppingList/listRows.generated';
import type { RowStore } from '#replica/rowStore';
import type { RowKey } from '#replica/rowWrites';
import {
  ListFeedChangesDocument,
  ListFeedSnapshotDocument,
} from './listFeed.generated';

/** A list's own row, its lines and its collaborators. */
export const rowsOfShoppingList = (store: RowStore, id: string): RowKey[] => [
  { table: SHOPPING_LIST_TABLE.name, id },
  ...heldUnder(store, SHOPPING_LIST_ITEM_TABLE.name, 'listId', [id]),
  ...heldUnder(store, SHOPPING_LIST_COLLABORATOR_TABLE.name, 'listId', [id]),
];

/** The lists over the replica. */
const LIST_ROWS: RowFeedSpec = {
  kind: SyncScopeKind.ShoppingList,
  tables: LIST_ROW_TABLES,
  changes: ListFeedChangesDocument,
  snapshot: ListFeedSnapshotDocument,
  rowsOf: rowsOfShoppingList,
  isOnScreen: id => selectedShoppingListId() === id,
};

/** The list feed, which only the replica holds. */
export const listFeedOnStore = feedOnReplicaOnly(LIST_ROWS);
