import type { NormalizedCacheObject, Unmasked } from '@apollo/client';
import { makeCache } from '#apollo/cache';
import { snapshotRowFragments, storedPositions } from '#apollo/feed/importHeld';
import {
  apolloCachePersistence,
  scopeStorage,
} from '#apollo/offline/ApolloCachePersistence';
import { writePosition } from '#replica/localReplica';
import type { RowWrites, ServerRow } from '#replica/rowWrites';
import { isRecord } from '#utils/isRecord';
import {
  ListFeed_ShardFragmentDoc,
  ListFeedSnapshotDocument,
  type ListFeed_ShardFragment,
} from './listFeed.generated';
import { feedRowsOf } from '#apollo/feed/rowFeedParts';
import { LIST_ROW_TABLES } from '#entities/shoppingList/listRows.generated';

/** The ids of the rows a stored shard lists under `connection`. */
function shardIds(shard: unknown, connection: string): string[] {
  const held = isRecord(shard) ? shard[connection] : undefined;
  const edges = isRecord(held) && Array.isArray(held.edges) ? held.edges : [];
  return edges.flatMap((edge: unknown) =>
    isRecord(edge) && isRecord(edge.node) && typeof edge.node.id === 'string'
      ? [edge.node.id]
      : [],
  );
}

/**
 * One list's rows as the snapshot selects them, out of a cache holding the
 * stored blob and the list's shard; null when any of them is not held whole.
 */
function listRowsIn(
  blob: NormalizedCacheObject,
  listId: string,
  shardText: string,
): ServerRow[] | null {
  const cache = makeCache();
  cache.restore(blob);
  // As `hydrateListShard` reads it back: the device wrote it in this shape.
  const shard = JSON.parse(shardText) as Unmasked<ListFeed_ShardFragment>;
  cache.writeFragment({
    id: `ShoppingList:${listId}`,
    fragment: ListFeed_ShardFragmentDoc,
    fragmentName: 'listFeed_shard',
    data: shard,
  });
  const { document, nameOf } = snapshotRowFragments(
    ListFeedSnapshotDocument,
    'listImport',
  );
  const read = (type: string, id: string): unknown => {
    const fragmentName = nameOf.get(type);
    return fragmentName
      ? cache.readFragment({
          id: `${type}:${id}`,
          fragment: document,
          fragmentName,
          // What was stored as the server's: no write of the person's is in it.
          optimistic: false,
        })
      : null;
  };
  const entries = [
    read('ShoppingList', listId),
    ...[...shardIds(shard, 'open'), ...shardIds(shard, 'purchased')].map(id =>
      read('ShoppingListItem', id),
    ),
    ...shardIds(shard, 'collaboratorsConnection').map(id =>
      read('ShoppingListCollaborator', id),
    ),
  ];
  // A row the stored copy does not hold whole leaves the list to a full read.
  if (entries.some(entry => !isRecord(entry))) return null;
  return feedRowsOf(LIST_ROW_TABLES, entries);
}

/**
 * The upgrade from Apollo's persisted cache: each list it held whole, with the
 * position it was held at, lands as the feed's rows. A list held in part, or
 * stored in a shape this build cannot read, lands nothing and reads in full.
 * It only reads: Apollo's copy stays as it was.
 */
export function importHeldLists(rows: RowWrites, kind: string): void {
  const positions = storedPositions(kind);
  if (positions.length === 0) return;
  const blob = apolloCachePersistence.load();
  if (!blob) return;
  for (const [listId, position] of positions) {
    const shardText = scopeStorage.read(listId);
    const listRows = shardText ? listRowsIn(blob, listId, shardText) : null;
    if (!listRows) continue;
    rows.applyServer({
      rows: listRows,
      also: tx => {
        writePosition(tx, kind, listId, position.cursor, position.snapshotAt);
      },
    });
  }
}
