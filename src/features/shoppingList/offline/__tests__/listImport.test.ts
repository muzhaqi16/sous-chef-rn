import type { ApolloClient, InMemoryCache } from '@apollo/client';
import { FeedEngine } from '#apollo/feed/feedEngine';
import { feedStorage } from '#apollo/feed/feedStorage';
import { clearPositions, positionOf } from '#apollo/feed/feedPositions';
import { REPLICA_SCOPES } from '#apollo/feed/feedRegistry';
import { ROW_MUTATORS } from '#apollo/pendingWrites/localWriteRegistry';
import { apolloCachePersistence } from '#apollo/offline/ApolloCachePersistence';
import { SyncPageStatus, ListStatus } from '#graphql/generated/schemaTypes';
import { requirePlatform } from '#platform/install';
import {
  endReplicaProcess,
  openReplica,
  REPLICA_DATABASE,
} from '#replica/localReplica';
import { storage } from '#store/deviceStorage';
import { useStore } from '#store';
import {
  clientOver,
  line,
  LIST,
  listed,
  page,
  pulled,
  wholeList,
} from '#/test-utils/feedServer';
import { forgetShardMemory } from '../listShards';

jest.mock('#services/auth/deviceId');

// The build before the replica: lists in Apollo's cache, persisted as it does.
jest.mock('#config/buildFlags', () => ({
  buildAllows: () => false,
}));

let mockClient: ApolloClient | null = null;
jest.mock('#apollo/clientRegistry', () => ({
  getApolloClient: () => mockClient,
  requireApolloClient: () => mockClient,
  registerApolloClient: jest.fn(),
  clearApolloClient: jest.fn(),
}));

/**
 * The upgrade's import: the first open of the replica lands what the build
 * before held whole, with its positions, and nothing it held in part.
 */

const OTHER = 'list-2';
const VERSION_KEY = 'apollo-cache-version';
const POSITIONS_KEY = 'apollo-shard-positions';
const shardKey = (id: string) => `apollo-shard:${id}`;

const row = (id: string) => ({
  __typename: 'ShoppingList',
  id,
  version: 1,
  homeId: 'home-1',
  status: ListStatus.Active,
});

/** A 4.10.x device: two lists read in full by the feed, then persisted. */
async function persistedHolding(): Promise<void> {
  const client = clientOver({
    scopes: () =>
      listed([
        { id: LIST, cursor: 'latest' },
        { id: OTHER, cursor: 'latest' },
      ]),
    pull: ({ scopes }) =>
      pulled(
        scopes.map(({ id, cursor }) =>
          cursor === null
            ? page(id, { status: SyncPageStatus.ResyncRequired, cursor: null })
            : page(id, { cursor: 'latest' }),
        ),
      ),
    snapshot: ({ id }) =>
      wholeList([row(id), line(`${id}-a`, false, id)], { cursor: 'kept' }),
  });
  mockClient = client;
  const engine = new FeedEngine();
  engine.start();
  await engine.whenSettled();
  engine.stop();
  const cache = client.cache as InMemoryCache;
  apolloCachePersistence.attachShards(feedStorage, cache);
  apolloCachePersistence.scheduleExtractAndSave(() => cache.extract());
  apolloCachePersistence.flushPending();
  // A new process: memory gone, the disk as the save left it.
  forgetShardMemory();
  clearPositions();
}

/** The stored positions, less `listId`'s, and its stored lines gone. */
function heldInPart(listId: string): void {
  const stored = JSON.parse(storage.getString(POSITIONS_KEY) ?? '[]') as [
    string,
    unknown,
  ][];
  storage.set(
    POSITIONS_KEY,
    JSON.stringify(stored.filter(([id]) => id !== listId)),
  );
  storage.remove(shardKey(listId));
}

const rowsOf = (table: string) =>
  openReplica(REPLICA_SCOPES, ROW_MUTATORS)
    ?.read(`SELECT id FROM ${table} ORDER BY id`)
    .map(({ id }) => id);

beforeEach(() => {
  storage.clearAll();
  feedStorage.clear();
  useStore.setState({ isOnline: true, apiReachable: true });
});

afterEach(() => {
  endReplicaProcess();
  requirePlatform('rowDatabase').remove(REPLICA_DATABASE);
  apolloCachePersistence.clear();
  clearPositions();
  jest.restoreAllMocks();
});

describe('a 4.10.x store', () => {
  it('lands a list it held whole, with its lines and its position', async () => {
    await persistedHolding();

    expect(rowsOf('shopping_list')).toEqual([LIST, OTHER]);
    expect(rowsOf('shopping_list_item')).toEqual([`${LIST}-a`, `${OTHER}-a`]);
    expect(
      openReplica(REPLICA_SCOPES, ROW_MUTATORS)?.read(
        'SELECT kind, cursor FROM sync_cursor WHERE scope_id = ?',
        [LIST],
      ),
    ).toEqual([{ kind: 'SHOPPING_LIST', cursor: 'latest' }]);
    expect(positionOf(LIST)?.cursor).toBe('latest');
  });

  it('leaves a list it held in part to a full read, never as empty', async () => {
    await persistedHolding();
    heldInPart(OTHER);

    expect(rowsOf('shopping_list')).toEqual([LIST]);
    expect(rowsOf('shopping_list_item')).toEqual([`${LIST}-a`]);
    expect(positionOf(OTHER)).toBeUndefined();
  });

  it('imports nothing at a second open', async () => {
    await persistedHolding();
    const held = JSON.parse(storage.getString(POSITIONS_KEY) ?? '[]') as [
      string,
      unknown,
    ][];
    const otherShard = storage.getString(shardKey(OTHER));
    heldInPart(OTHER);
    expect(rowsOf('shopping_list')).toEqual([LIST]);
    endReplicaProcess();

    // The earlier store now holds OTHER whole, as if written again since.
    storage.set(POSITIONS_KEY, JSON.stringify(held));
    if (otherShard) storage.set(shardKey(OTHER), otherShard);

    expect(rowsOf('shopping_list')).toEqual([LIST]);
  });
});

describe('a 4.9.x store', () => {
  it('lands nothing from a shape this build does not read', async () => {
    await persistedHolding();
    // The persisted shape 4.9.0 and 4.9.1 wrote.
    storage.set(VERSION_KEY, 'shape-8');

    expect(rowsOf('shopping_list')).toEqual([]);
    expect(positionOf(LIST)).toBeUndefined();
  });
});
