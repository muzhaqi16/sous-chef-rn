import { decodeRow } from '#replica/rowTables';
import { operationNameOf } from '#apollo/utils/documentOperation';
import type { PendingWrite } from '#apollo/pendingWrites/types';
import { registerApolloClient } from '#apollo/clientRegistry';
import { clearPositions, holdPosition } from '#apollo/feed/feedPositions';
import { scopeStorage } from '#apollo/offline/ApolloCachePersistence';
import { SyncPageStatus, SyncScopeKind } from '#graphql/generated/schemaTypes';
import { resetSessionScopedStores } from '#store/sessionScopedStores';
import { UpdateShoppingListItemDocument } from '#features/shoppingList/graphql/shoppingList.generated';
import {
  clientOver,
  line,
  page,
  pulled,
  wholeList,
} from '#/test-utils/feedServer';
import { SHOPPING_LIST_ITEM_TABLE } from '#entities/shoppingList/listRows.generated';
import { endReplicaProcess, restoreReplica } from '#replica/localReplica';
import { heldReplica, heldReplicaWrites } from '#replica/heldReplica';
import { REPLICA_SCOPES } from '#apollo/feed/feedRegistry';
import { ROW_MUTATORS } from '#apollo/pendingWrites/localWriteRegistry';
import { listFeedOnStore } from '../listRowFeed';

// The build holds lists as rows, as launch's restore step reads it.
jest.mock('#config/buildFlags', () => ({
  buildAllows: () => true,
}));

/**
 * The list feed over the row store: a page lands as rows and its position in
 * one transaction, a full read replaces the scope's server rows under the
 * pending writes, and nothing reaches Apollo's cache.
 */

const LIST = 'list-1';

const rename = (id: string, itemName: string): PendingWrite => ({
  id: `rename-${id}`,
  operationName: operationNameOf(UpdateShoppingListItemDocument),
  document: UpdateShoppingListItemDocument,
  variables: { input: { id, version: 1 } },
  inputs: { fields: { itemName } },
});

const shownLine = (id: string) => {
  const [row] =
    heldReplica()?.read('SELECT * FROM shopping_list_item WHERE id = ?', [
      id,
    ]) ?? [];
  return row ? decodeRow(SHOPPING_LIST_ITEM_TABLE, row) : null;
};

const cursorOf = (scope: string) =>
  heldReplica()?.read('SELECT cursor FROM sync_cursor WHERE scope_id = ?', [
    scope,
  ])[0]?.cursor;

const named = (id: string, itemName: string, version = 1) => ({
  ...line(id),
  version,
  itemName,
});

/** A launch over `server`, the lists held as rows. */
function openWith(server: Parameters<typeof clientOver>[0]) {
  const client = clientOver(server);
  registerApolloClient(client);
  restoreReplica(client.cache, REPLICA_SCOPES, ROW_MUTATORS);
  return client;
}

afterEach(() => {
  resetSessionScopedStores();
  endReplicaProcess();
  clearPositions();
  scopeStorage.clear();
});

describe('the list feed over the row store', () => {
  it('lands a page and its position together, and nothing in Apollo', async () => {
    const client = openWith({
      pull: () => pulled([page(LIST, { changed: [named('line-1', 'Milk')] })]),
    });

    const answer = await listFeedOnStore.pull(client, [
      { id: LIST, cursor: 'c0' },
    ]);
    answer.data?.forEach(each => each.apply(client.cache));

    expect(shownLine('line-1')).toMatchObject({ itemName: 'Milk' });
    expect(cursorOf(LIST)).toBe(`${LIST}-next`);
    expect(
      Object.keys(client.cache.extract() as Record<string, unknown>).filter(
        key => key.startsWith('ShoppingListItem:'),
      ),
    ).toEqual([]);
  });

  it('takes away a removed line a pending write held', async () => {
    const client = openWith({
      pull: () =>
        pulled([
          page(LIST, {
            removed: [{ entityType: 'ShoppingListItem', id: 'line-1' }],
          }),
        ]),
    });
    heldReplicaWrites()?.applyServer({
      rows: [{ table: 'shopping_list_item', row: named('line-1', 'Milk') }],
    });
    heldReplicaWrites()?.begin(rename('line-1', 'Oat milk'));

    const answer = await listFeedOnStore.pull(client, [
      { id: LIST, cursor: 'c0' },
    ]);
    answer.data?.forEach(each => each.apply(client.cache));

    // No copy of the server's old line is left to bring it back.
    expect(shownLine('line-1')).toBeNull();
    expect(
      heldReplica()?.read(
        "SELECT row FROM row_shadow WHERE id = 'line-1' AND row IS NOT NULL",
      ),
    ).toEqual([]);
  });

  it('replaces the scope with a full read, the pending writes over it', async () => {
    const client = openWith({
      snapshot: () =>
        wholeList([named('line-1', 'Milk', 2), named('line-2', 'Eggs')]),
    });
    heldReplicaWrites()?.applyServer({
      rows: [
        { table: 'shopping_list_item', row: named('line-1', 'Milk') },
        { table: 'shopping_list_item', row: named('line-3', 'Gone') },
      ],
    });
    heldReplicaWrites()?.begin(rename('line-1', 'Oat milk'));

    const answer = await listFeedOnStore.snapshot(client, LIST);
    answer.data?.replace(client.cache);

    expect(answer.data?.status).toBe(SyncPageStatus.Current);
    expect(shownLine('line-1')).toMatchObject({
      version: 2,
      itemName: 'Oat milk',
    });
    expect(shownLine('line-2')).toMatchObject({ itemName: 'Eggs' });
    expect(shownLine('line-3')).toBeNull();
    expect(cursorOf(LIST)).toBe('snapshot-cursor');
  });

  it('evicts the scope and keeps the writes waiting on it', async () => {
    const client = openWith({});
    const write = rename('line-1', 'Oat milk');
    heldReplicaWrites()?.applyServer({
      rows: [{ table: 'shopping_list_item', row: named('line-1', 'Milk') }],
      also: tx =>
        tx.read(
          "INSERT INTO sync_cursor (scope_id, kind, cursor, snapshot_at) VALUES ('list-1', 'SHOPPING_LIST', 'c1', 0)",
        ),
    });
    heldReplicaWrites()?.begin(write);

    listFeedOnStore.evict(client.cache, LIST);

    expect(shownLine('line-1')).toBeNull();
    expect(cursorOf(LIST)).toBeUndefined();
    expect(heldReplicaWrites()?.holds(write.id)).toBe(true);
  });

  it("keeps no Apollo copy of a held list to vouch for the store's position", async () => {
    const client = openWith({});
    scopeStorage.write(LIST, '{}');
    holdPosition(LIST, {
      kind: SyncScopeKind.ShoppingList,
      cursor: 'c1',
      snapshotAt: 0,
    });

    listFeedOnStore.storage?.save(client.cache, {}, null);

    expect(scopeStorage.has(LIST)).toBe(false);
  });

  it('lands nothing of a page whose transaction fails', async () => {
    openWith({});
    heldReplicaWrites()?.applyServer({
      rows: [{ table: 'shopping_list_item', row: named('line-1', 'Milk') }],
    });

    expect(() =>
      heldReplicaWrites()?.applyServer({
        rows: [{ table: 'shopping_list_item', row: named('line-1', 'Oat', 2) }],
        also: () => {
          throw new Error('the position could not be written');
        },
      }),
    ).toThrow('the position could not be written');

    expect(shownLine('line-1')).toMatchObject({ itemName: 'Milk', version: 1 });
    expect(cursorOf(LIST)).toBeUndefined();
  });
});
