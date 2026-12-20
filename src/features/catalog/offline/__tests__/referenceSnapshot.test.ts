import { clientOver, wholeList } from '#/test-utils/feedServer';
import { REPLICA_SCOPES } from '#apollo/feed/feedRegistry';
import { ROW_MUTATORS } from '#apollo/pendingWrites/localWriteRegistry';
import { showReplicaIn } from '#apollo/pendingWrites/pendingWrites';
import { requirePlatform } from '#platform/install';
import { heldReplica } from '#replica/heldReplica';
import {
  endReplicaProcess,
  REPLICA_DATABASE,
  restoreReplica,
} from '#replica/localReplica';
import { absentFieldsOf, decodeRow } from '#replica/rowTables';
import {
  forgetDeviceProfile,
  recordReferenceVersion,
  storeDeviceProfile,
} from '#store/deviceProfile';
import { REFERENCE_TABLES, referenceFeedOnStore } from '../referenceRowFeed';
import { landReferenceSnapshot } from '../referenceSnapshot';
import snapshot from '../shippedReferenceRows.json';

const REFERENCE_SCOPE = 'reference000000000000000000';

const launch = () => {
  const client = clientOver({
    referenceSnapshot: () =>
      wholeList([
        { __typename: 'OfflineLimits', id: REFERENCE_SCOPE },
        { __typename: 'Unit', id: 'unit-server', symbol: 'g', name: 'gram' },
      ]),
  });
  restoreReplica(REPLICA_SCOPES, ROW_MUTATORS, showReplicaIn(client.cache));
  landReferenceSnapshot();
  return client;
};

const held = (sql: string) => heldReplica()!.read(sql);

beforeEach(() =>
  storeDeviceProfile({
    id: 'device-1',
    email: null,
    isEmailVerified: null,
    isOnboarded: true,
  }),
);

afterEach(() => {
  forgetDeviceProfile();
  endReplicaProcess();
  requirePlatform('rowDatabase').remove(REPLICA_DATABASE);
});

describe('the units and categories the app ships', () => {
  // A column the feed gained since the file was made would read as not held.
  it('hold every column their tables do', () => {
    launch();

    const rows = REFERENCE_TABLES.flatMap(table =>
      held(`SELECT * FROM ${table.name}`).map(row =>
        absentFieldsOf(decodeRow<object>(table, row)),
      ),
    );
    expect(rows).toHaveLength(snapshot.rows.length);
    expect(rows.filter(absent => absent.size > 0)).toEqual([]);
  });

  it('replace an older version’s, leaving one it left out', () => {
    launch();
    heldReplica()!.transaction(tx => {
      tx.read("UPDATE unit SET name = 'older' WHERE symbol = 'g'");
      tx.put('store_chain', { id: 'chain-closed', name: 'Closed' });
    });
    const gram = () => held("SELECT name FROM unit WHERE symbol = 'g'");

    endReplicaProcess();
    launch();
    expect(gram()).toEqual([{ name: 'older' }]);

    recordReferenceVersion('an older version');
    endReplicaProcess();
    launch();
    expect(gram()).toEqual([{ name: 'gram' }]);
    expect(
      held("SELECT id FROM store_chain WHERE name = 'Closed'"),
    ).toHaveLength(1);
  });

  it('give way to the server’s once its feed reads them', async () => {
    const client = launch();
    forgetDeviceProfile();
    heldReplica()!.setOwnsRows(false);

    const { data } = await referenceFeedOnStore.snapshots(client, [
      REFERENCE_SCOPE,
    ]);
    data?.[0]?.replace();

    expect(held('SELECT id FROM unit')).toEqual([{ id: 'unit-server' }]);
    expect(held('SELECT id FROM category')).toEqual([]);
  });
});
