import type {
  DocumentNode,
  NormalizedCacheObject,
  Unmasked,
} from '@apollo/client';
import {
  Kind,
  type FragmentDefinitionNode,
  type InlineFragmentNode,
  type SelectionSetNode,
} from 'graphql';
import { makeCache } from '#apollo/cache';
import type { FeedPosition } from '#apollo/feed/feedPositions';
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
import { LIST_ROW_TABLES } from './listRows.generated';

/** The fields a selection names, by response key. */
const fieldOf = (selection: SelectionSetNode, key: string) =>
  selection.selections.find(
    node =>
      node.kind === Kind.FIELD &&
      (node.alias?.value ?? node.name.value) === key,
  );

/**
 * The snapshot's row selection for each type, as a fragment of its own with
 * every fragment it spreads, so a cache answers a row in the feed's shape.
 */
function snapshotRowFragments(): {
  document: DocumentNode;
  nameOf: ReadonlyMap<string, string>;
} {
  const [query, ...spread] = ListFeedSnapshotDocument.definitions;
  const snapshot =
    query?.kind === Kind.OPERATION_DEFINITION
      ? fieldOf(query.selectionSet, 'syncSnapshot')
      : undefined;
  const rows =
    snapshot?.kind === Kind.FIELD && snapshot.selectionSet
      ? fieldOf(snapshot.selectionSet, 'rows')
      : undefined;
  const inline =
    rows?.kind === Kind.FIELD && rows.selectionSet
      ? rows.selectionSet.selections.filter(
          (node): node is InlineFragmentNode =>
            node.kind === Kind.INLINE_FRAGMENT && !!node.typeCondition,
        )
      : [];
  const nameOf = new Map<string, string>();
  const own = inline.flatMap((node): FragmentDefinitionNode[] => {
    if (!node.typeCondition) return [];
    const type = node.typeCondition.name.value;
    const name = `listImport_${type}`;
    nameOf.set(type, name);
    return [
      {
        kind: Kind.FRAGMENT_DEFINITION,
        name: { kind: Kind.NAME, value: name },
        typeCondition: node.typeCondition,
        selectionSet: node.selectionSet,
      },
    ];
  });
  return {
    document: { kind: Kind.DOCUMENT, definitions: [...own, ...spread] },
    nameOf,
  };
}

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

/** The lists the stored positions name, with their positions. */
function storedPositions(kind: string): [string, FeedPosition][] {
  const text = scopeStorage.readPositions();
  if (!text) return [];
  const stored: unknown = JSON.parse(text);
  if (!Array.isArray(stored)) return [];
  return stored.flatMap((entry: unknown): [string, FeedPosition][] => {
    if (!Array.isArray(entry)) return [];
    const pair: readonly unknown[] = entry;
    const [id, position] = pair;
    return typeof id === 'string' &&
      isRecord(position) &&
      position.kind === kind &&
      typeof position.cursor === 'string'
      ? [
          [
            id,
            {
              kind,
              cursor: position.cursor,
              snapshotAt:
                typeof position.snapshotAt === 'number'
                  ? position.snapshotAt
                  : 0,
            },
          ],
        ]
      : [];
  });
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
  const { document, nameOf } = snapshotRowFragments();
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
