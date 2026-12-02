import { makeCache } from '#apollo/cache';
import { clearPositions, positionOf } from '#apollo/feed/feedPositions';
import { REPLICA_SCOPES } from '#apollo/feed/feedRegistry';
import { ROW_MUTATORS } from '#apollo/pendingWrites/localWriteRegistry';
import {
  apolloCachePersistence,
  scopeStorage,
} from '#apollo/offline/ApolloCachePersistence';
import { GetStorageLocationsDocument } from '#features/catalog/graphql/storageLocation.generated';
import { MembershipRole } from '#graphql/generated/schemaTypes';
import { requirePlatform } from '#platform/install';
import {
  endReplicaProcess,
  holdsKind,
  openReplica,
  REPLICA_DATABASE,
} from '#replica/localReplica';
import { storage } from '#store/deviceStorage';
import { seedQuery } from '#/test-utils/apolloMockProvider';
import { GetHomeDocument } from '../../screens/useHomeDetailManagement.generated';

/**
 * The upgrade's import of homes: what the build before held of each home it
 * held a position for lands as rows, in part where that build stored less
 * than the replica selects, with no cursor so the home reads in full online.
 */

const HOME = 'home-1';

/** A 4.10.x device: a home, its members and its locations, persisted. */
function persistedHolding(homes: readonly string[]): void {
  const cache = makeCache();
  seedQuery(cache, {
    query: GetHomeDocument,
    variables: { homeId: HOME },
    data: {
      home: {
        __typename: 'Home',
        id: HOME,
        name: 'Flat',
        membersConnection: {
          edges: [
            {
              node: {
                __typename: 'Membership',
                id: 'm-1',
                userId: 'user-1',
                role: MembershipRole.Owner,
              },
            },
          ],
        },
      },
    },
  });
  seedQuery(cache, {
    query: GetStorageLocationsDocument,
    variables: { homeId: HOME },
    data: {
      home: {
        __typename: 'Home',
        id: HOME,
        storageLocationsConnection: {
          edges: [
            {
              node: {
                __typename: 'StorageLocation',
                id: 'loc-1',
                name: 'Fridge',
                parentLocation: null,
              },
            },
          ],
        },
      },
    },
  });
  apolloCachePersistence.scheduleExtractAndSave(() => cache.extract());
  apolloCachePersistence.flushPending();
  scopeStorage.writePositions(
    JSON.stringify(
      homes.map(id => [id, { kind: 'HOME', cursor: 'latest', snapshotAt: 1 }]),
    ),
  );
}

const open = () => openReplica(REPLICA_SCOPES, ROW_MUTATORS);

const rowsOf = (table: string) =>
  open()
    ?.read(`SELECT id, homeId FROM ${table} ORDER BY id`)
    .map(({ id, homeId }) => ({ id, homeId }));

beforeEach(() => {
  storage.clearAll();
});

afterEach(() => {
  endReplicaProcess();
  requirePlatform('rowDatabase').remove(REPLICA_DATABASE);
  apolloCachePersistence.clear();
  clearPositions();
});

it('lands a held home with its members and locations, each as its home’s', () => {
  persistedHolding([HOME]);

  expect(open()?.read('SELECT id, name FROM home')).toEqual([
    { id: HOME, name: 'Flat' },
  ]);
  expect(rowsOf('home_membership')).toEqual([{ id: 'm-1', homeId: HOME }]);
  expect(rowsOf('storage_location')).toEqual([{ id: 'loc-1', homeId: HOME }]);
});

it('holds the homes it landed with no cursor, so they read in full online', () => {
  persistedHolding([HOME]);
  const store = open();

  expect(
    store?.read('SELECT kind, cursor FROM sync_cursor WHERE scope_id = ?', [
      HOME,
    ]),
  ).toEqual([{ kind: 'HOME', cursor: null }]);
  expect(positionOf(HOME)).toBeUndefined();
  expect(store && holdsKind(store, 'HOME')).toBe(true);
});

it('lands nothing for a home the stored copy does not hold', () => {
  persistedHolding(['home-9']);
  const store = open();

  expect(store?.read('SELECT id FROM home')).toEqual([]);
  expect(store && holdsKind(store, 'HOME')).toBe(false);
});
