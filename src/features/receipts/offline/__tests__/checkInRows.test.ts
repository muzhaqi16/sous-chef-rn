import { makeCache } from '#apollo/cache';
import { referenceReaderOf } from '#apollo/pendingWrites/pendingWrites';
import type { PendingWrite } from '#apollo/pendingWrites/types';
import { operationNameOf } from '#apollo/utils/documentOperation';
import { PANTRY_ROW_TABLES } from '#entities/pantryItem/pantryRows.generated';
import {
  LIST_ROW_TABLES,
  SHOPPING_LIST_ITEM_TABLE,
  SHOPPING_LIST_TABLE,
} from '#entities/shoppingList/listRows.generated';
import { CreateReceiptCheckInDocument } from '#features/receipts/hooks/useReceiptCheckIn.generated';
import { RowStore } from '#replica/rowStore';
import { decodeRow, schemaOf } from '#replica/rowTables';
import { RowWrites } from '#replica/rowWrites';
import { RECEIPT_ROW_MUTATORS, type CheckInInputs } from '../localWrites';

/**
 * A receipt check-in is one write over two scopes: the stacks its lines mint
 * and the list lines it ticks show at once, a refusal restores both, a lost
 * reply records once, and a restart replays the one write.
 */

const NOW = '2026-12-01T12:00:00.000Z';
const TABLES = [...LIST_ROW_TABLES, ...PANTRY_ROW_TABLES];
let opened = 0;
let name = '';
let store: RowStore;
let rows: RowWrites;

function reopen(pending: readonly PendingWrite[]) {
  store = RowStore.open(name, schemaOf(TABLES));
  rows = new RowWrites(store, TABLES, RECEIPT_ROW_MUTATORS);
  rows.restore(pending);
}

const checkIn = (): PendingWrite => {
  const operationName = operationNameOf(CreateReceiptCheckInDocument);
  const variables = { input: { id: 'check-in-1' } };
  const given: CheckInInputs = {
    pantryId: 'pantry-1',
    listId: 'list-1',
    now: NOW,
    lines: [
      {
        stack: {
          id: 's-milk',
          row: { pantryId: 'pantry-1', itemName: 'Milk', quantity: 1 },
        },
        listLineId: 'line-1',
      },
      // A line kept out of the pantry still ticks its list line.
      { listLineId: 'line-2' },
      {
        stack: {
          id: 's-eggs',
          row: { pantryId: 'pantry-1', itemName: 'Eggs', quantity: 12 },
        },
      },
    ],
  };
  return {
    id: `${operationName}-${Math.random()}`,
    operationName,
    document: CreateReceiptCheckInDocument,
    variables,
    inputs: {
      ...given,
      ...rows.capture(operationName, variables, {
        given,
        reference: referenceReaderOf(makeCache()),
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

const list = () => {
  const [row] = store.read('SELECT * FROM shopping_list WHERE id = ?', [
    'list-1',
  ]);
  return row ? decodeRow(SHOPPING_LIST_TABLE, row) : null;
};

const stacks = () =>
  store.read('SELECT id FROM pantry_item ORDER BY id').map(({ id }) => id);

const shadowCount = () =>
  store.read('SELECT COUNT(*) AS n FROM row_shadow')[0]?.n;

const serverLine = (id: string, over: Record<string, unknown> = {}) => ({
  table: 'shopping_list_item',
  row: {
    __typename: 'ShoppingListItem',
    id,
    version: 1,
    itemName: id,
    quantity: 1,
    sortOrder: 'a1',
    shoppingList: { id: 'list-1' },
    purchaseInfo: { isPurchased: false, movedToPantryAt: null },
    ...over,
  },
});

const serverStack = (id: string) => ({
  table: 'pantry_item',
  row: { __typename: 'PantryItem', id, version: 1, pantryId: 'pantry-1' },
});

const serverList = (completedItems: number) => ({
  table: 'shopping_list',
  row: {
    __typename: 'ShoppingList',
    id: 'list-1',
    version: 1,
    name: 'Groceries',
    totalItems: 2,
    completedItems,
  },
});

beforeEach(() => {
  opened += 1;
  name = `check-in-rows-test-${opened}`;
  reopen([]);
  rows.applyServer({
    rows: [serverList(0), serverLine('line-1'), serverLine('line-2')],
  });
});

it('shows the stacks and the ticked lines at once', () => {
  rows.begin(checkIn());

  expect(stacks()).toEqual(['s-eggs', 's-milk']);
  expect(line('line-1')?.purchaseInfo).toMatchObject({
    isPurchased: true,
    movedToPantryAt: NOW,
  });
  expect(line('line-2')?.purchaseInfo).toMatchObject({
    isPurchased: true,
    movedToPantryAt: null,
  });
  expect(list()).toMatchObject({ completedItems: 2 });
});

it('restores both the lines and the pantry when refused', () => {
  const write = checkIn();
  rows.begin(write);

  rows.refuse(write.id);

  expect(stacks()).toEqual([]);
  expect(line('line-1')?.purchaseInfo).toMatchObject({ isPurchased: false });
  expect(list()).toMatchObject({ completedItems: 0 });
  expect(shadowCount()).toBe(0);
});

it('records once when the reply is lost and the check-in arrives by the feed', () => {
  const write = checkIn();
  rows.begin(write);

  rows.applyServer({
    rows: [
      serverStack('s-milk'),
      serverStack('s-eggs'),
      serverLine('line-1', {
        version: 2,
        purchaseInfo: { isPurchased: true, movedToPantryAt: NOW },
      }),
      serverLine('line-2', {
        version: 2,
        purchaseInfo: { isPurchased: true, movedToPantryAt: null },
      }),
      serverList(2),
    ],
  });
  rows.confirm(write.id);

  expect(stacks()).toEqual(['s-eggs', 's-milk']);
  expect(list()).toMatchObject({ completedItems: 2 });
  expect(shadowCount()).toBe(0);
});

it('replays the one write after a restart, and settles on its answer', () => {
  const write = checkIn();
  rows.begin(write);

  reopen([write]);
  expect(stacks()).toEqual(['s-eggs', 's-milk']);
  expect(list()).toMatchObject({ completedItems: 2 });

  rows.confirm(write.id, {
    createReceiptCheckIn: {
      results: [
        { pantryItem: serverStack('s-milk').row },
        { pantryItem: serverStack('s-eggs').row },
      ],
    },
  });

  expect(stacks()).toEqual(['s-eggs', 's-milk']);
  expect(shadowCount()).toBe(0);
});
