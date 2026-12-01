import type { DocumentNode } from 'graphql';
import { makeCache } from '#apollo/cache';
import { PendingWrites } from '#apollo/pendingWrites/pendingWrites';
import { LOCAL_WRITES } from '#apollo/pendingWrites/localWriteRegistry';
import type { PendingWrite } from '#apollo/pendingWrites/types';
import { RowStore } from '#replica/rowStore';
import { decodeRow, schemaOf } from '#replica/rowTables';
import { RowWrites } from '#replica/rowWrites';
import { operationNameOf } from '#apollo/utils/documentOperation';
import {
  AddItemToShoppingListDocument,
  CreateShoppingListDocument,
  RemoveItemFromShoppingListDocument,
  RemoveItemsFromShoppingListDocument,
  UpdateShoppingListItemDocument,
} from '#features/shoppingList/graphql/shoppingList.generated';
import {
  LIST_ROW_TABLES,
  SHOPPING_LIST_ITEM_TABLE,
  SHOPPING_LIST_TABLE,
} from '../listRows.generated';
import { LIST_ROW_MUTATORS } from '../localWrites';
import { seedFragment } from '#/test-utils/apolloMockProvider';
import { Items_ItemDepartmentFragmentDoc } from '#entities/shoppingList/items.generated';
import { StoreDepartment } from '#graphql/generated/schemaTypes';
import { referenceReaderOf } from '#apollo/pendingWrites/pendingWrites';

/**
 * Each list write's change in the row store: it shows at once, holds across a
 * reopen, and its answer settles it, with nothing written after the answer.
 */

const NOW = '2026-11-29T12:00:00.000Z';
let opened = 0;
let name = '';
let store: RowStore;
let rows: RowWrites;

/**
 * A write as the queue makes it: the caller's inputs, and what its capture
 * reads from the rows and from `reference`, the online tier's cache.
 */
const writeOf = (
  document: DocumentNode,
  variables: Record<string, unknown>,
  given: Record<string, unknown>,
  reference = makeCache(),
): PendingWrite => {
  const operationName = operationNameOf(document);
  return {
    id: `${operationName}-${Math.random()}`,
    operationName,
    document,
    variables,
    inputs: {
      ...given,
      ...rows.capture(operationName, variables, {
        given,
        reference: referenceReaderOf(reference),
      }),
    },
  };
};

const line = (id: string) => {
  const [row] = store.read('SELECT * FROM shopping_list_item WHERE id = ?', [
    id,
  ]);
  return row ? decodeRow(SHOPPING_LIST_ITEM_TABLE, row) : null;
};

const list = (id = 'list-1') => {
  const [row] = store.read('SELECT * FROM shopping_list WHERE id = ?', [id]);
  return row ? decodeRow(SHOPPING_LIST_TABLE, row) : null;
};

const shadowCount = () =>
  store.read('SELECT COUNT(*) AS n FROM row_shadow')[0]?.n;

/** The writes made so far, opened again over the same database. */
function reopen(pending: readonly PendingWrite[]) {
  const again = RowStore.open(name, schemaOf(LIST_ROW_TABLES));
  store = again;
  rows = new RowWrites(store, LIST_ROW_TABLES, LIST_ROW_MUTATORS);
  rows.restore(pending);
}

const serverLine = (
  id: string,
  over: Record<string, unknown> = {},
): Record<string, unknown> & { id: string } => ({
  __typename: 'ShoppingListItem',
  id,
  version: 1,
  itemName: 'Milk',
  quantity: 1,
  sortOrder: 'a1',
  shoppingList: { id: 'list-1' },
  purchaseInfo: { isPurchased: false, movedToPantryAt: null },
  ...over,
});

beforeEach(() => {
  opened += 1;
  name = `row-mutators-test-${opened}`;
  reopen([]);
  rows.applyServer({
    rows: [
      {
        table: 'shopping_list',
        row: {
          __typename: 'ShoppingList',
          id: 'list-1',
          version: 1,
          name: 'Groceries',
          totalItems: 1,
          completedItems: 0,
        },
      },
      { table: 'shopping_list_item', row: serverLine('line-1') },
    ],
  });
});

describe('AddItemToShoppingList', () => {
  const add = () =>
    writeOf(
      AddItemToShoppingListDocument,
      { input: { shoppingListId: 'list-1', items: [{ id: 'new-1' }] } },
      {
        listId: 'list-1',
        rows: [{ id: 'new-1', shoppingListId: 'list-1', itemName: 'Eggs' }],
        now: NOW,
      },
    );

  it('shows the line and counts it at once, and after a reopen', () => {
    const write = add();
    rows.begin(write);

    expect(line('new-1')).toMatchObject({ itemName: 'Eggs', listId: 'list-1' });
    expect(list()).toMatchObject({ totalItems: 2 });

    reopen([write]);
    expect(line('new-1')).toMatchObject({ itemName: 'Eggs' });
    expect(list()).toMatchObject({ totalItems: 2 });
  });

  it("shelves the line in its catalog item's aisle", () => {
    const reference = makeCache();
    seedFragment(reference, {
      fragment: Items_ItemDepartmentFragmentDoc,
      fragmentName: 'items_itemDepartment',
      id: reference.identify({ __typename: 'Item', id: 'item-eggs' }),
      data: { id: 'item-eggs', storeDepartment: StoreDepartment.DairyEggs },
    });
    const variables = {
      input: { shoppingListId: 'list-1', items: [{ id: 'new-1' }] },
    };
    const given = {
      listId: 'list-1',
      rows: [
        {
          id: 'new-1',
          shoppingListId: 'list-1',
          itemName: 'Eggs',
          itemId: 'item-eggs',
        },
      ],
      now: NOW,
    };

    rows.begin(
      writeOf(AddItemToShoppingListDocument, variables, given, reference),
    );

    expect(line('new-1')).toMatchObject({
      storeDepartment: StoreDepartment.DairyEggs,
    });
  });

  it('holds its catalog item whole: what the client holds, else neutral', () => {
    const reference = makeCache();
    seedFragment(reference, {
      fragment: Items_ItemDepartmentFragmentDoc,
      fragmentName: 'items_itemDepartment',
      id: reference.identify({ __typename: 'Item', id: 'item-eggs' }),
      data: { id: 'item-eggs', storeDepartment: StoreDepartment.DairyEggs },
    });

    rows.begin(
      writeOf(
        AddItemToShoppingListDocument,
        { input: { shoppingListId: 'list-1', items: [{ id: 'new-1' }] } },
        {
          listId: 'list-1',
          rows: [
            {
              id: 'new-1',
              shoppingListId: 'list-1',
              itemName: 'Eggs',
              itemId: 'item-eggs',
            },
          ],
          now: NOW,
        },
        reference,
      ),
    );

    expect(line('new-1')?.item).toMatchObject({
      id: 'item-eggs',
      storeDepartment: StoreDepartment.DairyEggs,
      images: [],
      photos: [],
      imageUrl: null,
    });
  });

  it("settles on the server's line and totals", () => {
    const write = add();
    rows.begin(write);

    rows.confirm(write.id, {
      addItemsToShoppingList: {
        __typename: 'AddItemsToShoppingListPayload',
        shoppingList: {
          __typename: 'ShoppingList',
          id: 'list-1',
          version: 2,
          totalItems: 2,
        },
        results: [
          { item: serverLine('new-1', { version: 3, itemName: 'Eggs' }) },
        ],
      },
    });

    expect(line('new-1')).toMatchObject({ version: 3, itemName: 'Eggs' });
    expect(list()).toMatchObject({ totalItems: 2 });
    expect(shadowCount()).toBe(0);
  });
});

describe('UpdateShoppingListItem', () => {
  const tick = () =>
    writeOf(
      UpdateShoppingListItemDocument,
      { input: { id: 'line-1', version: 1 } },
      { purchase: { listId: 'list-1', isPurchased: true, now: NOW } },
    );

  it('ticks the line and counts it at once, and after a reopen', () => {
    const write = tick();
    rows.begin(write);

    expect(line('line-1')).toMatchObject({ isPurchased: true });
    expect(list()).toMatchObject({ completedItems: 1 });

    reopen([write]);
    expect(line('line-1')).toMatchObject({ isPurchased: true });
  });

  it("settles on the server's line", () => {
    const write = tick();
    rows.begin(write);

    rows.confirm(write.id, {
      updateShoppingListItem: {
        __typename: 'UpdateShoppingListItemPayload',
        shoppingListItem: serverLine('line-1', {
          version: 2,
          purchaseInfo: { isPurchased: true, movedToPantryAt: null },
        }),
      },
    });

    expect(line('line-1')).toMatchObject({ version: 2, isPurchased: true });
    expect(shadowCount()).toBe(0);
  });

  it('clears the move to pantry when a tick flips the line', () => {
    rows.applyServer({
      rows: [
        {
          table: 'shopping_list_item',
          row: serverLine('line-1', {
            version: 2,
            purchaseInfo: {
              isPurchased: true,
              movedToPantryAt: '2026-11-28T09:00:00.000Z',
            },
          }),
        },
      ],
    });

    rows.begin(
      writeOf(
        UpdateShoppingListItemDocument,
        { input: { id: 'line-1', version: 2 } },
        { purchase: { listId: 'list-1', isPurchased: false, now: NOW } },
      ),
    );

    expect(line('line-1')?.purchaseInfo).toMatchObject({
      isPurchased: false,
      movedToPantryAt: null,
    });
  });

  it('edits fields, and captures the line as the person saw it', () => {
    const write = writeOf(
      UpdateShoppingListItemDocument,
      { input: { id: 'line-1', version: 1, quantity: '3' } },
      { fields: { quantity: 3, quantityInput: '3' } },
    );
    const captured = rows.capture(write.operationName, write.variables, {
      given: write.inputs,
      reference: referenceReaderOf(makeCache()),
    });

    rows.begin(write);

    expect(line('line-1')).toMatchObject({ quantity: 3 });
    expect(captured).toMatchObject({ baseline: { quantity: 1 } });
  });
});

describe('RemoveItemFromShoppingList and RemoveItemsFromShoppingList', () => {
  it('takes the line away at once, and after a reopen', () => {
    const write = writeOf(
      RemoveItemFromShoppingListDocument,
      { input: { id: 'line-1' } },
      { listId: 'list-1' },
    );
    rows.begin(write);

    expect(line('line-1')).toBeNull();
    expect(list()).toMatchObject({ totalItems: 0 });

    reopen([write]);
    expect(line('line-1')).toBeNull();
  });

  it('settles once the server answers the removal', () => {
    const write = writeOf(
      RemoveItemsFromShoppingListDocument,
      { input: { ids: ['line-1'] } },
      { listId: 'list-1' },
    );
    rows.begin(write);

    // A removal answers its rows' keys and the list's totals, never the rows.
    rows.confirm(write.id, {
      removeItemsFromShoppingList: {
        __typename: 'RemoveItemsFromShoppingListPayload',
        shoppingList: {
          __typename: 'ShoppingList',
          id: 'list-1',
          version: 1,
          totalItems: 0,
        },
      },
    });

    expect(line('line-1')).toBeNull();
    expect(shadowCount()).toBe(0);
  });
});

describe('CreateShoppingList', () => {
  const create = () =>
    writeOf(
      CreateShoppingListDocument,
      { input: { id: 'list-2', name: 'Party' } },
      {
        list: { id: 'list-2', name: 'Party' },
        owner: { id: 'user-1', email: 'test@souschef.dev', displayName: null },
        rows: [{ id: 'chips', shoppingListId: 'list-2', itemName: 'Chips' }],
        now: NOW,
      },
    );

  it('shows the list and its lines at once, and after a reopen', () => {
    const write = create();
    rows.begin(write);

    expect(list('list-2')).toMatchObject({ name: 'Party', totalItems: 1 });
    expect(line('chips')).toMatchObject({ listId: 'list-2' });

    reopen([write]);
    expect(list('list-2')).toMatchObject({ name: 'Party' });
  });

  it("settles on the server's list", () => {
    const write = create();
    rows.begin(write);

    rows.confirm(write.id, {
      createShoppingList: {
        __typename: 'CreateShoppingListPayload',
        shoppingList: {
          __typename: 'ShoppingList',
          id: 'list-2',
          version: 1,
          name: 'Party',
          totalItems: 1,
        },
        itemResults: [
          {
            item: serverLine('chips', {
              itemName: 'Chips',
              shoppingList: { id: 'list-2' },
            }),
          },
        ],
      },
    });

    expect(list('list-2')).toMatchObject({ name: 'Party', version: 1 });
    expect(line('chips')).toMatchObject({ listId: 'list-2' });
    expect(shadowCount()).toBe(0);
  });
});

describe('a catalog merge', () => {
  it('drops the minted line and moves the tick queued behind it onto the kept line', () => {
    const pending = new PendingWrites(makeCache(), LOCAL_WRITES);
    pending.setReplica(rows);
    const add = pending.begin(
      AddItemToShoppingListDocument,
      {
        input: {
          shoppingListId: 'list-1',
          items: [
            { id: 'minted', item: { inline: { id: 'x', name: 'Milk' } } },
          ],
        },
      },
      {
        listId: 'list-1',
        rows: [{ id: 'minted', shoppingListId: 'list-1', itemName: 'Milk' }],
        now: NOW,
      },
    );
    const tick = pending.begin(
      UpdateShoppingListItemDocument,
      { input: { id: 'minted', version: 1 } },
      { purchase: { listId: 'list-1', isPurchased: true, now: NOW } },
    );
    pending.markQueued(add.id);
    pending.markQueued(tick.id);
    expect(line('minted')).toMatchObject({ isPurchased: true });

    pending.confirm(add.id, {
      addItemsToShoppingList: {
        __typename: 'AddItemsToShoppingListPayload',
        results: [
          {
            outcome: 'MERGED',
            item: serverLine('line-1', { version: 2, quantity: 2 }),
          },
        ],
      },
    });
    // The queue moves the writes behind the merged add onto the kept line.
    pending.followQueue([
      { ...tick, variables: { input: { id: 'line-1', version: 2 } } },
    ]);

    expect(line('minted')).toBeNull();
    expect(line('line-1')).toMatchObject({ quantity: 2, isPurchased: true });
  });
});
