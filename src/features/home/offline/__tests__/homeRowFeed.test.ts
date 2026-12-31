import { registerApolloClient } from '#apollo/clientRegistry';
import { clearPositions } from '#replica/feedPositions';
import { REPLICA_SCOPES } from '#apollo/feed/feedRegistry';
import { ROW_MUTATORS } from '#apollo/pendingWrites/localWriteRegistry';
import { SyncPageStatus } from '#graphql/generated/schemaTypes';
import {
  endReplicaProcess,
  holdsKind,
  restoreReplica,
} from '#replica/localReplica';
import { showReplicaIn } from '#apollo/pendingWrites/pendingWrites';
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
import { storeRows, usualStoreRows } from '#entities/store/storeRows.generated';
import { rowDb } from '#replica/rowDb';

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

const label = (id: string, owner: { homeId?: string; userId?: string }) => ({
  __typename: 'Store',
  id,
  name: `Store ${id}`,
  ownerHomeId: owner.homeId ?? null,
  ownerUserId: owner.userId ?? null,
});

const usual = (
  storeId: string,
  owner: { homeId?: string; userId?: string },
) => ({
  __typename: 'UsualStore',
  id: owner.homeId
    ? `${owner.homeId}:${storeId}`
    : `user:${owner.userId ?? ''}:${storeId}`,
  ownerHomeId: owner.homeId ?? null,
  ownerUserId: owner.userId ?? null,
  store: { __typename: 'Store', id: storeId, name: `Store ${storeId}` },
  chain: null,
});

const storeIds = () => {
  const store = heldReplica();
  return store
    ? rowDb(store)
        .select({ id: storeRows.id })
        .from(storeRows)
        .all()
        .map(({ id }) => id)
        .sort()
    : [];
};

const usualStoreIds = () => {
  const store = heldReplica();
  return store
    ? rowDb(store)
        .select({ id: usualStoreRows.id })
        .from(usualStoreRows)
        .all()
        .map(({ id }) => id)
        .sort()
    : [];
};

/** A launch over `server`, the homes held as rows. */
function openWith(server: Partial<Server>) {
  const client = clientOver(server);
  registerApolloClient(client);
  restoreReplica(REPLICA_SCOPES, ROW_MUTATORS, showReplicaIn(client.cache));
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
    answer.data?.forEach(each => each.apply());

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

    const [answer] =
      (await homeFeedOnStore.snapshots(client, [HOME])).data ?? [];
    answer?.replace();

    expect(answer?.status).toBe(SyncPageStatus.Current);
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
    (await homeFeedOnStore.snapshots(client, [HOME])).data?.[0]?.replace();

    homeFeedOnStore.evict(HOME);

    expect(ids('home_membership')).toEqual([]);
    expect(ids('storage_location')).toEqual([]);
    expect(cursorOf(HOME)).toBeUndefined();
  });

  it('keeps the reach it is told, so the homes read as held', () => {
    openWith({});
    const store = heldReplica();

    homeFeedOnStore.reached?.([]);

    expect(store && holdsKind(store, 'HOME', ['home'])).toBe(true);
  });

  describe("a home's stores", () => {
    const mine = { homeId: HOME };

    it('land from a full read, and a page drops one the feed removes', async () => {
      const client = openWith({
        homeSnapshot: () =>
          wholeList([
            member('m-1'),
            label('s-1', mine),
            usual('s-1', mine),
            usual('s-2', mine),
          ]),
        homePull: () =>
          pulled([
            page(HOME, {
              removed: [{ entityType: 'UsualStore', id: `${HOME}:s-2` }],
            }),
          ]),
      });
      (await homeFeedOnStore.snapshots(client, [HOME])).data?.[0]?.replace();

      expect(storeIds()).toEqual(['s-1']);
      expect(usualStoreIds()).toEqual([`${HOME}:s-1`, `${HOME}:s-2`]);

      const answer = await homeFeedOnStore.pull(client, [
        { id: HOME, cursor: 'c0' },
      ]);
      answer.data?.forEach(each => each.apply());

      expect(usualStoreIds()).toEqual([`${HOME}:s-1`]);
    });

    it("go with an unavailable home, leaving another home's and the person's own", async () => {
      const client = openWith({
        homeSnapshot: () =>
          wholeList([member('m-1'), label('s-1', mine), usual('s-1', mine)]),
      });
      heldReplicaWrites()?.applyServer({
        rows: [
          { table: 'store', row: label('s-9', { homeId: 'home-2' }) },
          { table: 'usual_store', row: usual('s-9', { userId: 'user-1' }) },
        ],
      });
      (await homeFeedOnStore.snapshots(client, [HOME])).data?.[0]?.replace();

      homeFeedOnStore.evict(HOME);

      expect(storeIds()).toEqual(['s-9']);
      expect(usualStoreIds()).toEqual(['user:user-1:s-9']);
    });

    it("leave the person's own when the home is read in full", async () => {
      const client = openWith({
        homeSnapshot: () => wholeList([member('m-1')]),
      });
      heldReplicaWrites()?.applyServer({
        rows: [
          { table: 'usual_store', row: usual('s-9', { userId: 'user-1' }) },
          { table: 'usual_store', row: usual('s-gone', mine) },
        ],
      });

      (await homeFeedOnStore.snapshots(client, [HOME])).data?.[0]?.replace();

      expect(usualStoreIds()).toEqual(['user:user-1:s-9']);
    });
  });
});
