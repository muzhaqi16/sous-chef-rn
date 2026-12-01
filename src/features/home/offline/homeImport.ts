import type { NormalizedCacheObject } from '@apollo/client';
import { makeCache } from '#apollo/cache';
import { snapshotRowFragments, storedPositions } from '#apollo/feed/importHeld';
import { feedRowsOf } from '#apollo/feed/rowFeedParts';
import { apolloCachePersistence } from '#apollo/offline/ApolloCachePersistence';
import { HOME_ROW_TABLES } from '#entities/home/homeRows.generated';
import { writeReach } from '#replica/localReplica';
import type { RowWrites, ServerRow } from '#replica/rowWrites';
import { isRecord } from '#utils/isRecord';
import { HomeReplicaSnapshotDocument } from './homeReplica.generated';

/** The ids of `typename` a stored value refers to, at any depth. */
function refsIn(value: unknown, typename: string, into: Set<string>) {
  if (Array.isArray(value)) {
    value.forEach(entry => refsIn(entry, typename, into));
  } else if (isRecord(value)) {
    const ref = value.__ref;
    if (typeof ref === 'string' && ref.startsWith(`${typename}:`)) {
      into.add(ref.slice(typename.length + 1));
    } else {
      Object.values(value).forEach(entry => refsIn(entry, typename, into));
    }
  }
  return into;
}

/** The stored fields of `entity` whose key starts with `field`. */
const fieldsNamed = (entity: unknown, field: string): unknown[] =>
  isRecord(entity)
    ? Object.entries(entity)
        .filter(([key]) => key.startsWith(field))
        .map(([, value]) => value)
    : [];

/**
 * Every storage location the stored copy places in `homeId`: the home's
 * locations read, its pantries' locations, and any stored with its home.
 */
function locationIdsOf(blob: NormalizedCacheObject, homeId: string) {
  const ids = new Set<string>();
  const byHome = `"homeId":${JSON.stringify(homeId)}`;
  for (const [key, value] of Object.entries(blob.ROOT_QUERY ?? {})) {
    if (key.startsWith('storageLocations') && key.includes(byHome)) {
      refsIn(value, 'StorageLocation', ids);
    }
  }
  for (const [key, entity] of Object.entries(blob)) {
    if (!isRecord(entity) || entity.homeId !== homeId) continue;
    if (key.startsWith('StorageLocation:')) ids.add(key.slice(16));
    if (key.startsWith('Pantry:')) {
      refsIn(
        fieldsNamed(entity, 'storageLocationsConnection'),
        'StorageLocation',
        ids,
      );
    }
  }
  return ids;
}

/**
 * The upgrade from Apollo's persisted cache: each home the build before held
 * a position for lands as what its stored copy holds of the home's rows, its
 * members and its locations. The replica's rows select more than that build
 * stored (dietary needs, the person card), so a row may land in part, and its
 * position lands with no cursor: the home shows offline at once, and reads in
 * full as soon as the server can be reached. The reach is the homes landed,
 * so the homes read answers offline. It only reads: Apollo's copy stays.
 */
export function importHeldHomes(rows: RowWrites, kind: string): void {
  const positions = storedPositions(kind);
  if (positions.length === 0) return;
  const blob = apolloCachePersistence.load();
  if (!blob) return;
  const cache = makeCache();
  cache.restore(blob);
  const { document, nameOf } = snapshotRowFragments(
    HomeReplicaSnapshotDocument,
    'homeImport',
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
          returnPartialData: true,
        })
      : null;
  };
  const landed: string[] = [];
  const homeRows: ServerRow[] = [];
  for (const [homeId] of positions) {
    const home = read('Home', homeId);
    if (!isRecord(home) || home.id !== homeId) continue;
    landed.push(homeId);
    // Each member row is its home's, as the feed states it.
    const ofHome = (entry: unknown) =>
      isRecord(entry) && typeof entry.id === 'string'
        ? [{ ...entry, homeId }]
        : [];
    const members = [
      ...refsIn(
        fieldsNamed(blob[`Home:${homeId}`], 'membersConnection'),
        'Membership',
        new Set(),
      ),
    ].flatMap(id => ofHome(read('Membership', id)));
    const locations = [...locationIdsOf(blob, homeId)].flatMap(id =>
      ofHome(read('StorageLocation', id)),
    );
    homeRows.push(
      ...feedRowsOf(HOME_ROW_TABLES, [home, ...members, ...locations]),
    );
  }
  if (landed.length === 0) return;
  rows.applyServer({
    rows: homeRows,
    also: tx => {
      for (const homeId of landed) {
        tx.read(
          'INSERT INTO sync_cursor (scope_id, kind, cursor, snapshot_at) VALUES (?, ?, NULL, 0) ON CONFLICT(scope_id) DO NOTHING',
          [homeId, kind],
        );
      }
      writeReach(tx, kind, landed);
    },
  });
}
