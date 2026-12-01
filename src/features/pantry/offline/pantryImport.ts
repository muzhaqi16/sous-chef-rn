import type { NormalizedCacheObject } from '@apollo/client';
import { makeCache } from '#apollo/cache';
import {
  refsIn,
  snapshotRowFragments,
  storedPositions,
} from '#apollo/feed/importHeld';
import { feedRowsOf } from '#apollo/feed/rowFeedParts';
import { apolloCachePersistence } from '#apollo/offline/ApolloCachePersistence';
import { PANTRY_ROW_TABLES } from '#entities/pantryItem/pantryRows.generated';
import { writePosition, writeReach } from '#replica/localReplica';
import type { RowWrites, ServerRow } from '#replica/rowWrites';
import { isRecord } from '#utils/isRecord';
import { PantryReplicaSnapshotDocument } from './pantryReplica.generated';

/** The stacks the stored copy places in `pantryId`: listed under it, or stored with it. */
function stackIdsOf(blob: NormalizedCacheObject, pantryId: string) {
  const ids = new Set<string>();
  const pantry = blob[`Pantry:${pantryId}`];
  if (isRecord(pantry)) {
    for (const [key, value] of Object.entries(pantry)) {
      if (key.startsWith('itemsConnection')) refsIn(value, 'PantryItem', ids);
    }
  }
  for (const [key, entity] of Object.entries(blob)) {
    if (key.startsWith('PantryItem:') && isRecord(entity)) {
      if (entity.pantryId === pantryId)
        ids.add(key.slice('PantryItem:'.length));
    }
  }
  return ids;
}

/** The batches the stored copy holds of `stacks`. */
function batchIdsOf(blob: NormalizedCacheObject, stacks: ReadonlySet<string>) {
  return Object.entries(blob).flatMap(([key, entity]) =>
    key.startsWith('PantryItemBatch:') &&
    isRecord(entity) &&
    typeof entity.pantryItemId === 'string' &&
    stacks.has(entity.pantryItemId)
      ? [key.slice('PantryItemBatch:'.length)]
      : [],
  );
}

/**
 * The upgrade from Apollo's persisted cache: each pantry the build before
 * held a position for lands as what its stored copy holds of the pantry, its
 * stacks and their batches. A pantry read whole keeps its position, as a list
 * does; one read in part lands with no cursor, so it shows offline at once
 * and reads in full once the server can be reached. The reach is the pantries
 * landed. It only reads: Apollo's copy stays.
 */
export function importHeldPantries(rows: RowWrites, kind: string): void {
  const positions = storedPositions(kind);
  if (positions.length === 0) return;
  const blob = apolloCachePersistence.load();
  if (!blob) return;
  const cache = makeCache();
  cache.restore(blob);
  const { document, nameOf } = snapshotRowFragments(
    PantryReplicaSnapshotDocument,
    'pantryImport',
  );
  const read = (type: string, id: string, partial: boolean): unknown => {
    const fragmentName = nameOf.get(type);
    return fragmentName
      ? cache.readFragment({
          id: `${type}:${id}`,
          fragment: document,
          fragmentName,
          // What was stored as the server's: no write of the person's is in it.
          optimistic: false,
          returnPartialData: partial,
        })
      : null;
  };
  const landed: string[] = [];
  const pantryRows: ServerRow[] = [];
  const cursors = new Map<string, { cursor: string; snapshotAt: number }>();
  for (const [pantryId, position] of positions) {
    const pantry = read('Pantry', pantryId, true);
    if (!isRecord(pantry) || pantry.id !== pantryId) continue;
    landed.push(pantryId);
    const stacks = stackIdsOf(blob, pantryId);
    const keys: [string, string][] = [
      ['Pantry', pantryId],
      ...[...stacks].map((id): [string, string] => ['PantryItem', id]),
      ...batchIdsOf(blob, stacks).map((id): [string, string] => [
        'PantryItemBatch',
        id,
      ]),
    ];
    if (keys.every(([type, id]) => isRecord(read(type, id, false)))) {
      cursors.set(pantryId, position);
    }
    pantryRows.push(
      ...feedRowsOf(
        PANTRY_ROW_TABLES,
        keys.map(([type, id]) => read(type, id, true)),
      ),
    );
  }
  if (landed.length === 0) return;
  rows.applyServer({
    rows: pantryRows,
    also: tx => {
      for (const pantryId of landed) {
        const held = cursors.get(pantryId);
        if (held) {
          writePosition(tx, kind, pantryId, held.cursor, held.snapshotAt);
        } else {
          tx.read(
            'INSERT INTO sync_cursor (scope_id, kind, cursor, snapshot_at) VALUES (?, ?, NULL, 0) ON CONFLICT(scope_id) DO NOTHING',
            [pantryId, kind],
          );
        }
      }
      writeReach(tx, kind, landed);
    },
  });
}
