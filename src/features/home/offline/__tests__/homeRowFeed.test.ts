import { registerApolloClient } from '#apollo/clientRegistry';
import { clearPositions } from '#apollo/feed/feedPositions';
import { REPLICA_SCOPES } from '#apollo/feed/feedRegistry';
import { ROW_MUTATORS } from '#apollo/pendingWrites/localWriteRegistry';
import { SyncPageStatus } from '#graphql/generated/schemaTypes';
import {
  endReplicaProcess,
  holdsKind,
  restoreReplica,
} from '#replica/localReplica';
import { heldReplica, heldReplicaWrites } from '#replica/heldReplica';
import { resetSessionScopedStores } from '#store/sessionScopedStores';
import {
  clientOver,
  page,
  pulled,
  wholeList,
  type Server,
} from '#/test-utils/feedServer';
import { homeFeedOnStore } from '../homeRowFeed';

// The build holds homes as rows, as launch's restore step reads it.
jest.mock('#config/buildFlags', () => ({
  buildAllows: () => true,
}));

/**
 * The home feed over the replica: a page lands as rows and its position in
 * one transaction, a full read replaces the home's rows, and none of them
 * reach Apollo's cache. The feed alone fills them: no summary is read.
 */

const HOME = 'home-1';

const location = (id: string, name: string) => ({
  __typename: 'StorageLocation',
  id,
  version: 1,
  homeId: HOME,
  name,
});

const member = (id: string) => ({
  __typename: 'Membership',
  id,
  version: 1,
  homeId: HOME,
});

const ids = (table: string) =>
  heldReplica()
    ?.read(`SELECT id FROM ${table} WHERE homeId = ? ORDER BY id`, [HOME])
    .map(({ id }) => id);

const cursorOf = (scope: string) =>
  heldReplica()?.read('SELECT cursor FROM sync_cursor WHERE scope_id = ?', [
    scope,
  ])[0]?.cursor;

/** A launch over `server`, the homes held as rows. */
function openWith(server: Partial<Server>) {
  const client = clientOver(server);
  registerApolloClient(client);
  restoreReplica(client.cache, REPLICA_SCOPES, ROW_MUTATORS);
  return client;
}

afterEach(() => {
  resetSessionScopedStores();
  endReplicaProcess();
  clearPositions();
});

describe('the home feed over the replica', () => {
  it('lands a page and its position together, and none of its rows in Apollo', async () => {
    const client = openWith({
      homePull: () =>
        pulled([page(HOME, { changed: [location('loc-1', 'Fridge')] })]),
    });

    const answer = await homeFeedOnStore.pull(client, [
      { id: HOME, cursor: 'c0' },
    ]);
    answer.data?.forEach(each => each.apply(client.cache));

    expect(ids('storage_location')).toEqual(['loc-1']);
    expect(cursorOf(HOME)).toBe(`${HOME}-next`);
    expect(
      Object.keys(client.cache.extract() as Record<string, unknown>).filter(
        key => key.startsWith('StorageLocation:'),
      ),
    ).toEqual([]);
  });

  it("replaces a home's rows with a full read", async () => {
    const client = openWith({
      homeSnapshot: () =>
        wholeList([member('m-1'), location('loc-1', 'Fridge')], {
          cursor: 'kept',
        }),
    });
    heldReplicaWrites()?.applyServer({
      rows: [{ table: 'home_membership', row: member('m-gone') }],
    });

    const answer = await homeFeedOnStore.snapshot(client, HOME);
    answer.data?.replace(client.cache);

    expect(answer.data?.status).toBe(SyncPageStatus.Current);
    expect(ids('home_membership')).toEqual(['m-1']);
    expect(ids('storage_location')).toEqual(['loc-1']);
    expect(cursorOf(HOME)).toBe('kept');
  });

  it('takes away a home it evicts, with its rows and position', async () => {
    const client = openWith({
      homeSnapshot: () =>
        wholeList([member('m-1'), location('loc-1', 'Fridge')], {
          cursor: 'kept',
        }),
    });
    (await homeFeedOnStore.snapshot(client, HOME)).data?.replace(client.cache);

    homeFeedOnStore.evict(client.cache, HOME);

    expect(ids('home_membership')).toEqual([]);
    expect(ids('storage_location')).toEqual([]);
    expect(cursorOf(HOME)).toBeUndefined();
  });

  it('keeps the reach it is told, so the homes read as held', () => {
    openWith({});
    const store = heldReplica();

    homeFeedOnStore.reached?.([]);

    expect(store && holdsKind(store, 'HOME')).toBe(true);
  });
});
