import { heldScopes } from '#apollo/feed/feedPositions';
import {
  feedOnReplica,
  heldUnder,
  type RowFeedSpec,
} from '#apollo/feed/rowFeed';
import {
  scopeStorage,
  type CacheShards,
} from '#apollo/offline/ApolloCachePersistence';
import { SyncScopeKind } from '#graphql/generated/schemaTypes';
import { heldReplica } from '#replica/heldReplica';
import {
  LIST_ROW_TABLES,
  SHOPPING_LIST_COLLABORATOR_TABLE,
  SHOPPING_LIST_ITEM_TABLE,
  SHOPPING_LIST_TABLE,
} from '#entities/shoppingList/listRows.generated';
import { listFeedAdapter } from './listFeed';
import { importHeldLists } from './listImport';
import {
  ListFeedChangesDocument,
  ListFeedSnapshotDocument,
} from './listFeed.generated';

// A position's kind is the feed's string.
const LIST_KIND: string = SyncScopeKind.ShoppingList;

/**
 * Where the list kind keeps its rows: the row store, where the build holds
 * lists as rows, else Apollo's shards. A save drops each held list's shard
 * while the store holds the lists: its position is the store's, so no Apollo
 * copy may vouch for it, and back on Apollo's path the list reads in full.
 */
function listStorage(shards: CacheShards): CacheShards {
  return {
    ...shards,
    restore(cache) {
      if (!heldReplica()) shards.restore(cache);
    },
    save(cache, stored, previous) {
      const eager = shards.save(cache, stored, previous);
      if (heldReplica()) {
        for (const [id, { kind }] of heldScopes()) {
          if (kind === LIST_KIND) scopeStorage.remove(id);
        }
      }
      return eager;
    },
  };
}

/** The lists over the replica. */
const LIST_ROWS: RowFeedSpec = {
  kind: SyncScopeKind.ShoppingList,
  tables: LIST_ROW_TABLES,
  changes: ListFeedChangesDocument,
  snapshot: ListFeedSnapshotDocument,
  rowsOf: (store, id) => [
    { table: SHOPPING_LIST_TABLE.name, id },
    ...heldUnder(store, SHOPPING_LIST_ITEM_TABLE.name, 'listId', [id]),
    ...heldUnder(store, SHOPPING_LIST_COLLABORATOR_TABLE.name, 'listId', [id]),
  ],
  isOnScreen: id => listFeedAdapter.isOnScreen(id),
  importHeld: rows => importHeldLists(rows, LIST_KIND),
};

/**
 * The list feed: the replica's while it is open, Apollo's cache's otherwise.
 * Shards and the scopes a layer names stay Apollo's, which only its path reads.
 */
export const listFeedOnStore = feedOnReplica(LIST_ROWS, listFeedAdapter, {
  storage: listFeedAdapter.storage && listStorage(listFeedAdapter.storage),
  scopesNamedBy: (cache, ids) =>
    listFeedAdapter.scopesNamedBy?.(cache, ids) ?? null,
});
