import { registerApolloClient } from '#apollo/clientRegistry';
import { operationNameOf } from '#apollo/utils/documentOperation';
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
import { heldRow } from '#replica/useRow';
import {
  PANTRY_ITEM_BATCH_DEFAULTS,
  PANTRY_ITEM_BATCH_TABLE,
  PANTRY_ITEM_DEFAULTS,
} from '#entities/pantryItem/pantryRows.generated';
import { CreatePantryItemUsageDocument } from '#features/pantry/graphql/pantry.generated';
import { resetSessionScopedStores } from '#store/sessionScopedStores';
import {
  clientOver,
  page,
  pulled,
  wholeList,
  type Server,
} from '#/test-utils/feedServer';
import { pantryFeedOnStore } from '../pantryRowFeed';

/**
 * The pantry feed over the replica: a page lands as rows and its position in
 * one transaction, a full read replaces the pantry's stacks and their batches,
 * and none of them reach Apollo's cache. No stats are read: the device
 * derives them from these rows.
 */

const PANTRY = 'pantry-1';

const stack = (id: string) => ({
  __typename: 'PantryItem',
  id,
  version: 1,
  pantryId: PANTRY,
  itemId: `item-${id}`,
  storageLocation: { __typename: 'StorageLocation', id: 'loc-1', version: 1 },
});

/** `stack` with every column a write on it reads. */
const aWholeStack = (id: string) => ({
  ...PANTRY_ITEM_DEFAULTS.fields,
  ...stack(id),
  quantity: { __typename: 'Quantity', value: 12 },
  heldQuantity: { __typename: 'Quantity', value: 12, unitId: 'unit-pc' },
  trackingUnit: { __typename: 'Unit', id: 'unit-pc' },
});

const batch = (id: string, pantryItemId: string) => ({
  __typename: 'PantryItemBatch',
  id,
  version: 1,
  pantryItemId,
  quantity: { __typename: 'Quantity', value: 1 },
});

/** `batch` with every column a write on it reads. */
const aWholeBatch = (id: string, pantryItemId: string, quantity: number) => ({
  ...PANTRY_ITEM_BATCH_DEFAULTS.fields,
  ...batch(id, pantryItemId),
  quantity: { __typename: 'Quantity', value: quantity },
});

const ids = (table: string) =>
  heldReplica()
    ?.read(`SELECT id FROM ${table} ORDER BY id`)
    .map(({ id }) => id);

const cursorOf = (scope: string) =>
  heldReplica()?.read('SELECT cursor FROM sync_cursor WHERE scope_id = ?', [
    scope,
  ])[0]?.cursor;

/** A launch over `server`, the pantries held as rows. */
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

describe('the pantry feed over the replica', () => {
  it('lands a page and its position together, and none of its rows in Apollo', async () => {
    const client = openWith({
      pantryPull: () =>
        pulled([
          page(PANTRY, { changed: [stack('s-1'), batch('b-1', 's-1')] }),
        ]),
    });

    const answer = await pantryFeedOnStore.pull(client, [
      { id: PANTRY, cursor: 'c0' },
    ]);
    answer.data?.forEach(each => each.apply());

    expect(ids('pantry_item')).toEqual(['s-1']);
    expect(ids('pantry_item_batch')).toEqual(['b-1']);
    expect(
      heldReplica()?.read(
        'SELECT storageLocationId FROM pantry_item WHERE id = ?',
        ['s-1'],
      )[0]?.storageLocationId,
    ).toBe('loc-1');
    expect(cursorOf(PANTRY)).toBe(`${PANTRY}-next`);
    expect(
      Object.keys(client.cache.extract() as Record<string, unknown>).filter(
        key => key.startsWith('PantryItem'),
      ),
    ).toEqual([]);
  });

  it('lands a batch whose stock moved under the version it holds', async () => {
    const client = openWith({
      pantryPull: () =>
        pulled([
          page(PANTRY, {
            changed: [
              {
                ...batch('b-1', 's-1'),
                quantity: { __typename: 'Quantity', value: 0.5 },
              },
            ],
          }),
        ]),
    });
    heldReplicaWrites()?.applyServer({
      rows: [{ table: 'pantry_item_batch', row: batch('b-1', 's-1') }],
    });

    const answer = await pantryFeedOnStore.pull(client, [
      { id: PANTRY, cursor: 'c0' },
    ]);
    answer.data?.forEach(each => each.apply());

    expect(heldRow(PANTRY_ITEM_BATCH_TABLE, 'b-1')?.quantity.value).toBe(0.5);
  });

  it.each([
    { name: 'a page', read: 'page', cursorIn: 'sync_cursor' },
    {
      name: 'the full read a page asks for',
      read: 'resync',
      cursorIn: 'sync_cursor',
    },
    {
      name: 'a full read no page asked for',
      read: 'full',
      cursorIn: 'sync_cursor',
    },
    {
      name: 'a full read after the rows changed shape',
      read: 'full',
      cursorIn: 'lapsed_cursor',
    },
  ])(
    'takes a use still waiting for its answer off once, when $name holds it',
    async ({ read, cursorIn }) => {
      const drawn = { ...aWholeBatch('b-1', 's-1', 10), version: 2 };
      const applied = [
        {
          __typename: 'SyncApplied',
          operationId: 'write-use',
          entityType: 'PantryItemBatch',
          entityId: 'b-1',
          version: 2,
        },
      ];
      const client = openWith({
        pantryPull: () =>
          pulled([
            page(
              PANTRY,
              read === 'resync'
                ? {
                    status: SyncPageStatus.ResyncRequired,
                    cursor: null,
                    applied,
                  }
                : { changed: [drawn], applied },
            ),
          ]),
        pantrySnapshot: () =>
          wholeList([stack('s-1'), drawn], { cursor: 'kept' }),
      });
      heldReplica()?.transaction(tx =>
        tx.read(
          `INSERT INTO ${cursorIn} (scope_id, kind, cursor) VALUES (?, 'PANTRY', 'c0')`,
          [PANTRY],
        ),
      );
      const rows = heldReplicaWrites();
      rows?.applyServer({
        rows: [
          { table: 'pantry_item', row: aWholeStack('s-1') },
          {
            table: 'pantry_item_batch',
            row: aWholeBatch('b-1', 's-1', 12),
          },
        ],
      });
      rows?.begin({
        id: 'write-use',
        operationName: operationNameOf(CreatePantryItemUsageDocument),
        document: CreatePantryItemUsageDocument,
        variables: { input: { pantryItemId: 's-1', targetBatchId: 'b-1' } },
        inputs: {
          delta: -2,
          stated: null,
          usedUnitId: null,
          batchId: 'b-1',
          now: '2026-12-22T12:00:00.000Z',
          ownsRows: false,
        },
      });
      const held = () =>
        heldRow(PANTRY_ITEM_BATCH_TABLE, 'b-1')?.quantity.value;
      expect(held()).toBe(10);

      if (read === 'page') {
        const pull = await pantryFeedOnStore.pull(client, [
          { id: PANTRY, cursor: 'c0' },
        ]);
        pull.data?.forEach(each => each.apply());
      } else {
        const whole = await pantryFeedOnStore.snapshots(client, [PANTRY]);
        whole.data.forEach(each => each.replace());
      }

      expect(held()).toBe(10);
    },
  );

  it("replaces a pantry's stacks and their batches with a full read", async () => {
    const client = openWith({
      pantrySnapshot: () =>
        wholeList([stack('s-1'), batch('b-1', 's-1')], { cursor: 'kept' }),
    });
    heldReplicaWrites()?.applyServer({
      rows: [
        { table: 'pantry_item', row: stack('s-gone') },
        { table: 'pantry_item_batch', row: batch('b-gone', 's-gone') },
      ],
    });

    const [answer] =
      (await pantryFeedOnStore.snapshots(client, [PANTRY])).data ?? [];
    answer?.replace();

    expect(answer?.status).toBe(SyncPageStatus.Current);
    expect(ids('pantry_item')).toEqual(['s-1']);
    expect(ids('pantry_item_batch')).toEqual(['b-1']);
    expect(cursorOf(PANTRY)).toBe('kept');
  });

  it('takes away a pantry it evicts, with its batches and position', async () => {
    const client = openWith({
      pantrySnapshot: () =>
        wholeList([stack('s-1'), batch('b-1', 's-1')], { cursor: 'kept' }),
    });
    (await pantryFeedOnStore.snapshots(client, [PANTRY])).data?.[0]?.replace();

    pantryFeedOnStore.evict(PANTRY);

    expect(ids('pantry_item')).toEqual([]);
    expect(ids('pantry_item_batch')).toEqual([]);
    expect(cursorOf(PANTRY)).toBeUndefined();
  });

  it('keeps the reach it is told, so the pantries read as held', () => {
    openWith({});
    const store = heldReplica();

    pantryFeedOnStore.reached?.([]);

    expect(store && holdsKind(store, 'PANTRY', ['pantry'])).toBe(true);
  });
});
