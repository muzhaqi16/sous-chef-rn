import type { ApolloCache } from '@apollo/client';
import { makeCache } from '#apollo/cache';
import { clearPositions, positionOf } from '#apollo/feed/feedPositions';
import { REPLICA_SCOPES } from '#apollo/feed/feedRegistry';
import { ROW_MUTATORS } from '#apollo/pendingWrites/localWriteRegistry';
import {
  apolloCachePersistence,
  scopeStorage,
} from '#apollo/offline/ApolloCachePersistence';
import { SyncScopeKind } from '#graphql/generated/schemaTypes';
import { requirePlatform } from '#platform/install';
import {
  endReplicaProcess,
  holdsKind,
  openReplica,
  REPLICA_DATABASE,
} from '#replica/localReplica';
import { storage } from '#store/deviceStorage';
import { seedQuery } from '#/test-utils/apolloMockProvider';
import { PantryReplicaSnapshotDocument } from '../pantryReplica.generated';

/**
 * The upgrade's import of pantries: what the build before held of each pantry
 * it held a position for lands as rows. One held whole keeps its position, as
 * a list does; one held in part reads in full online, as a home does.
 */

const PANTRY = 'pantry-1';

/** A 4.10.x device: a pantry, a stack and its batch, read by the feed and persisted. */
function persistedHolding(
  pantries: readonly string[],
  change: (cache: ApolloCache) => void = () => {},
): void {
  const cache = makeCache();
  seedQuery(cache, {
    query: PantryReplicaSnapshotDocument,
    variables: { input: { kind: SyncScopeKind.Pantry, id: PANTRY } },
    data: {
      syncSnapshot: {
        rows: [
          {
            __typename: 'Pantry',
            id: PANTRY,
            homeId: 'home-1',
            name: 'Kitchen',
          },
          {
            __typename: 'PantryItem',
            id: 's-1',
            pantryId: PANTRY,
            itemName: 'Milk',
          },
          {
            __typename: 'PantryItemBatch',
            id: 'b-1',
            pantryItemId: 's-1',
          },
        ],
      },
    },
  });
  change(cache);
  apolloCachePersistence.scheduleExtractAndSave(() => cache.extract());
  apolloCachePersistence.flushPending();
  scopeStorage.writePositions(
    JSON.stringify(
      pantries.map(id => [
        id,
        { kind: 'PANTRY', cursor: 'latest', snapshotAt: 1 },
      ]),
    ),
  );
}

const open = () => openReplica(REPLICA_SCOPES, ROW_MUTATORS);

const cursorOf = (id: string) =>
  open()?.read('SELECT cursor FROM sync_cursor WHERE scope_id = ?', [id]);

beforeEach(() => {
  storage.clearAll();
});

afterEach(() => {
  endReplicaProcess();
  requirePlatform('rowDatabase').remove(REPLICA_DATABASE);
  apolloCachePersistence.clear();
  clearPositions();
});

it('lands a pantry held whole with its stacks and batches, at its position', () => {
  persistedHolding([PANTRY]);
  const store = open();

  expect(store?.read('SELECT id FROM pantry')).toEqual([{ id: PANTRY }]);
  expect(store?.read('SELECT id, pantryId FROM pantry_item')).toEqual([
    { id: 's-1', pantryId: PANTRY },
  ]);
  expect(store?.read('SELECT id FROM pantry_item_batch')).toEqual([
    { id: 'b-1' },
  ]);
  expect(cursorOf(PANTRY)).toEqual([{ cursor: 'latest' }]);
  expect(positionOf(PANTRY)?.cursor).toBe('latest');
  expect(store && holdsKind(store, 'PANTRY')).toBe(true);
});

it('lands a pantry held in part with no cursor, so it reads in full online', () => {
  persistedHolding([PANTRY], cache => {
    cache.evict({ id: 'PantryItem:s-1', fieldName: 'heldQuantity' });
  });
  const store = open();

  expect(store?.read('SELECT id FROM pantry_item')).toEqual([{ id: 's-1' }]);
  expect(cursorOf(PANTRY)).toEqual([{ cursor: null }]);
  expect(positionOf(PANTRY)).toBeUndefined();
  expect(store && holdsKind(store, 'PANTRY')).toBe(true);
});

it('lands nothing for a pantry the stored copy does not hold', () => {
  persistedHolding(['pantry-9']);
  const store = open();

  expect(store?.read('SELECT id FROM pantry')).toEqual([]);
  expect(store && holdsKind(store, 'PANTRY')).toBe(false);
});
