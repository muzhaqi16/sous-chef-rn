import { rowMutatorsOf } from '#apollo/pendingWrites/defineRowWrite';
import { gql } from '@apollo/client';
import type { DocumentNode } from 'graphql';
import { makeCache } from '#apollo/cache';
import { PendingWrites } from '#apollo/pendingWrites/pendingWrites';
import { LOCAL_WRITES } from '#apollo/pendingWrites/localWriteRegistry';
import type { PendingWrite } from '#replica/pendingWrite';
import { RowStore } from '#replica/rowStore';
import { decodeRow, schemaOf } from '#replica/rowTables';
import { RowWrites } from '#replica/rowWrites';
import { operationNameOf } from '#apollo/utils/documentOperation';
import {
  AddItemToShoppingListDocument,
  CancelRecurringDocument,
  CompleteShoppingListDocument,
  CreateRecurringShoppingListDocument,
  CreateShoppingListDocument,
  DeleteShoppingListDocument,
  DeleteShoppingListReminderDocument,
  MarkShoppingListAsTemplateDocument,
  MarkShoppingListAsActiveDocument,
  MarkShoppingListAsDefaultDocument,
  RemoveItemFromShoppingListDocument,
  BulkRemoveItemsFromShoppingListDocument,
  UpdateShoppingListDocument,
  UpdateShoppingListItemDocument,
  UpdateShoppingListReminderDocument,
} from '#features/shoppingList/graphql/shoppingList.generated';
import {
  LIST_ROW_TABLES,
  SHOPPING_LIST_ITEM_TABLE,
  SHOPPING_LIST_TABLE,
} from '#entities/shoppingList/listRows.generated';
import { LIST_ROW_WRITES } from '../localWrites';
import { seedFragment } from '#/test-utils/apolloMockProvider';
import {
  ListStatus,
  RecurringPattern,
  StoreDepartment,
} from '#graphql/generated/schemaTypes';
import { money } from '#/test-utils/fixtures/money';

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
        cache: reference,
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
  rows = new RowWrites(store, LIST_ROW_TABLES, rowMutatorsOf(LIST_ROW_WRITES));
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

/** The online tier holds the catalog's eggs, shelved in dairy. */
const shelveEggs = (reference: ReturnType<typeof makeCache>) =>
  seedFragment(reference, {
    fragment: gql`
      fragment RowMutatorsItemAisle on Item {
        id
        storeDepartment
      }
    `,
    id: reference.identify({ __typename: 'Item', id: 'item-eggs' }),
    data: { id: 'item-eggs', storeDepartment: StoreDepartment.DairyEggs },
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
    shelveEggs(reference);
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
    shelveEggs(reference);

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

  const purchase = (isPurchased: boolean) =>
    writeOf(
      UpdateShoppingListItemDocument,
      { input: { id: 'line-1', version: 2 } },
      { purchase: { listId: 'list-1', isPurchased, now: NOW } },
    );

  it('keeps the stamp gone and the amount bought when the line is ticked again', () => {
    rows.applyServer({
      rows: [
        {
          table: 'shopping_list_item',
          row: serverLine('line-1', {
            version: 2,
            purchaseInfo: {
              isPurchased: true,
              movedToPantryAt: '2026-11-28T09:00:00.000Z',
              purchasedQuantity: 3,
            },
          }),
        },
      ],
    });

    rows.begin(purchase(false));
    rows.begin(purchase(true));

    expect(line('line-1')?.purchaseInfo).toMatchObject({
      isPurchased: true,
      movedToPantryAt: null,
      purchasedQuantity: 3,
    });
  });

  it('counts a line already bought once when its purchase is recorded', () => {
    rows.applyServer({
      rows: [
        {
          table: 'shopping_list',
          row: {
            __typename: 'ShoppingList',
            id: 'list-1',
            version: 2,
            totalItems: 3,
            completedItems: 1,
          },
        },
        {
          table: 'shopping_list_item',
          row: serverLine('line-1', {
            version: 2,
            purchaseInfo: { isPurchased: true, movedToPantryAt: null },
          }),
        },
      ],
    });

    rows.begin(purchase(true));

    expect(list()).toMatchObject({ completedItems: 1 });
    expect(line('line-1')).toMatchObject({ isPurchased: true });
  });

  it('edits fields, and captures the line as the person saw it', () => {
    const write = writeOf(
      UpdateShoppingListItemDocument,
      { input: { id: 'line-1', version: 1, quantity: '3' } },
      { fields: { quantity: 3, quantityInput: '3' } },
    );
    const captured = rows.capture(write.operationName, write.variables, {
      given: write.inputs,
      cache: makeCache(),
    });

    rows.begin(write);

    expect(line('line-1')).toMatchObject({ quantity: 3 });
    expect(captured).toMatchObject({ baseline: { quantity: 1 } });
  });
});

describe('RemoveItemFromShoppingList and BulkRemoveItemsFromShoppingList', () => {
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
      BulkRemoveItemsFromShoppingListDocument,
      { input: { ids: ['line-1'] } },
      { listId: 'list-1' },
    );
    rows.begin(write);

    // A removal answers its rows' keys and the list's totals, never the rows.
    rows.confirm(write.id, {
      bulkRemoveItemsFromShoppingList: {
        __typename: 'BulkRemoveItemsFromShoppingListPayload',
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
  const create = (itemNames: readonly string[] = ['Chips']) =>
    writeOf(
      CreateShoppingListDocument,
      { input: { id: 'list-2', name: 'Party' } },
      {
        list: { id: 'list-2', name: 'Party' },
        owner: { id: 'user-1', email: 'test@souschef.dev', displayName: null },
        rows: itemNames.map(itemName => ({
          id: itemName.toLowerCase(),
          shoppingListId: 'list-2',
          itemName,
        })),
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

  it('takes back the line its answer refused, keeping the rest', () => {
    const write = create(['Chips', 'Salsa', 'Dip']);
    rows.begin(write);

    rows.confirm(write.id, {
      createShoppingList: {
        __typename: 'CreateShoppingListPayload',
        shoppingList: {
          __typename: 'ShoppingList',
          id: 'list-2',
          version: 1,
          name: 'Party',
          totalItems: 2,
        },
        itemResults: [
          {
            index: 0,
            success: true,
            item: serverLine('chips', { shoppingList: { id: 'list-2' } }),
          },
          { index: 1, success: false, item: null },
          {
            index: 2,
            success: true,
            item: serverLine('dip', { shoppingList: { id: 'list-2' } }),
          },
        ],
      },
    });

    expect(line('chips')).toMatchObject({ listId: 'list-2' });
    expect(line('salsa')).toBeNull();
    expect(line('dip')).toMatchObject({ listId: 'list-2' });
  });
});

/** A write of fields on one list row, from the list as the server holds it. */
interface ListFieldsCase {
  document: DocumentNode;
  fields: Record<string, unknown>;
  before?: Record<string, unknown>;
}

const LIST_FIELDS: Record<string, ListFieldsCase> = {
  UpdateShoppingList: {
    document: UpdateShoppingListDocument,
    fields: { name: 'Weekly shop', budgetAmount: money(80), updatedAt: NOW },
  },
  CompleteShoppingList: {
    document: CompleteShoppingListDocument,
    fields: {
      status: ListStatus.Completed,
      completedShopDate: NOW,
    },
  },
  MarkShoppingListAsActive: {
    document: MarkShoppingListAsActiveDocument,
    before: {
      status: ListStatus.Completed,
      completedShopDate: NOW,
    },
    fields: {
      status: ListStatus.Active,
      completedShopDate: null,
    },
  },
  MarkShoppingListAsDefault: {
    document: MarkShoppingListAsDefaultDocument,
    fields: { isDefault: true },
  },
  MarkAsTemplate: {
    document: MarkShoppingListAsTemplateDocument,
    fields: { status: ListStatus.Template, templateName: 'Weekly shop' },
  },
  CreateRecurringShoppingList: {
    document: CreateRecurringShoppingListDocument,
    fields: {
      isRecurring: true,
      recurringPattern: RecurringPattern.Weekly,
      recurringInterval: 1,
    },
  },
  CancelRecurring: {
    document: CancelRecurringDocument,
    before: {
      isRecurring: true,
      recurringPattern: RecurringPattern.Weekly,
      recurringInterval: 1,
    },
    fields: { isRecurring: false },
  },
  UpdateShoppingListReminder: {
    document: UpdateShoppingListReminderDocument,
    fields: { reminderEnabled: true, reminderDate: NOW },
  },
  DeleteShoppingListReminder: {
    document: DeleteShoppingListReminderDocument,
    before: { reminderEnabled: true, reminderDate: NOW },
    fields: { reminderEnabled: false, reminderDate: null },
  },
};

describe.each(Object.entries(LIST_FIELDS))(
  '%s',
  (_name, { document, fields, before }) => {
    const serverList = (over: Record<string, unknown>) => ({
      table: 'shopping_list',
      row: {
        __typename: 'ShoppingList',
        id: 'list-1',
        version: 1,
        name: 'Groceries',
        totalItems: 1,
        completedItems: 0,
        ...over,
      },
    });
    const send = () => {
      if (before) rows.applyServer({ rows: [serverList(before)] });
      return writeOf(
        document,
        { input: { id: 'list-1' } },
        { entity: { __typename: 'ShoppingList', id: 'list-1' }, fields },
      );
    };

    it('shows its fields on the list at once, and after a reopen', () => {
      const write = send();
      rows.begin(write);

      expect(list()).toMatchObject(fields);

      reopen([write]);
      expect(list()).toMatchObject(fields);
    });

    it("settles on the server's list", () => {
      const write = send();
      rows.begin(write);

      rows.confirm(write.id, {
        answer: { ...serverList({ ...fields, version: 2 }).row },
      });

      expect(list()).toMatchObject({ ...fields, version: 2 });
      expect(shadowCount()).toBe(0);
    });
  },
);

it('leaves out a stated field the list does not hold, or of the wrong kind', () => {
  rows.begin(
    writeOf(
      MarkShoppingListAsDefaultDocument,
      { input: { id: 'list-1' } },
      {
        entity: { __typename: 'ShoppingList', id: 'list-1' },
        fields: { isDefault: true, name: 7, notAColumn: 'x' },
      },
    ),
  );

  expect(list()).toMatchObject({ isDefault: true, name: 'Groceries' });
  expect(list()).not.toHaveProperty('notAColumn');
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

describe('a write queued before the replica bound it', () => {
  it('shows its lines once restored, read as it is restored', () => {
    const pending = new PendingWrites(makeCache(), LOCAL_WRITES);
    pending.setReplica(rows);
    // As a build without the replica queued it: the caller's inputs alone.
    const queued: PendingWrite = {
      id: 'queued-add',
      operationName: operationNameOf(AddItemToShoppingListDocument),
      document: AddItemToShoppingListDocument,
      variables: {
        input: { shoppingListId: 'list-1', items: [{ id: 'eggs' }] },
      },
      inputs: {
        listId: 'list-1',
        rows: [{ id: 'eggs', shoppingListId: 'list-1', itemName: 'Eggs' }],
        now: NOW,
      },
    };

    pending.restore([queued]);

    expect(line('eggs')).toMatchObject({ itemName: 'Eggs', listId: 'list-1' });
    expect(list()).toMatchObject({ totalItems: 2 });
  });
});

describe('DeleteShoppingList', () => {
  it('takes the lines that arrived after it was made, once it is answered', () => {
    const remove = writeOf(
      DeleteShoppingListDocument,
      { input: { id: 'list-1' } },
      {},
    );
    rows.begin(remove);

    // A collaborator's line arrives in a pull while the delete waits.
    rows.applyServer({
      rows: [{ table: 'shopping_list_item', row: serverLine('line-2') }],
      readAt: Date.now(),
    });
    expect(line('line-2')).toBeNull();

    rows.confirm(remove.id);

    expect(list()).toBeNull();
    expect(line('line-1')).toBeNull();
    expect(line('line-2')).toBeNull();
    expect(shadowCount()).toBe(0);
  });
});
