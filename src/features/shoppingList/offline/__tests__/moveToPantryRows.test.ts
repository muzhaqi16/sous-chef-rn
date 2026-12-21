import { rowMutatorsOf } from '#apollo/pendingWrites/defineRowWrite';
import { makeCache } from '#apollo/cache';
import type { PendingWrite } from '#replica/pendingWrite';
import { operationNameOf } from '#apollo/utils/documentOperation';
import {
  PANTRY_ITEM_TABLE,
  PANTRY_ROW_TABLES,
} from '#entities/pantryItem/pantryRows.generated';
import { MoveShoppingItemToPantryDocument } from '#features/shoppingList/graphql/shoppingList.generated';
import { referenceRowTables } from '#/test-utils/listRowSeed';
import { RowStore } from '#replica/rowStore';
import { decodeRow, schemaOf } from '#replica/rowTables';
import { RowWrites } from '#replica/rowWrites';
import {
  LIST_ROW_TABLES,
  SHOPPING_LIST_ITEM_TABLE,
  SHOPPING_LIST_TABLE,
} from '#entities/shoppingList/listRows.generated';
import { LIST_ROW_WRITES } from '../localWrites';

/**
 * A move to the pantry is one write over two scopes: the stack it makes and
 * the line it marks or removes show at once, a refusal restores both, a lost
 * reply moves once, and a restart replays the one write.
 */

const NOW = '2026-12-01T12:00:00.000Z';
// The stack a move makes reads its units from the reference data.
const TABLES = [
  ...LIST_ROW_TABLES,
  ...PANTRY_ROW_TABLES,
  ...referenceRowTables(),
];
let opened = 0;
let name = '';
let store: RowStore;
let rows: RowWrites;

function reopen(pending: readonly PendingWrite[]) {
  store = RowStore.open(name, schemaOf(TABLES));
  rows = new RowWrites(store, TABLES, rowMutatorsOf(LIST_ROW_WRITES));
  rows.restore(pending);
}

const move = (
  shouldRemoveFromList = false,
  { pantryItemId = 's-new', now = NOW } = {},
): PendingWrite => {
  const operationName = operationNameOf(MoveShoppingItemToPantryDocument);
  const variables = {
    input: {
      id: 'line-1',
      pantryItemId,
      pantryId: 'pantry-1',
      shouldRemoveFromList,
    },
  };
  const given = {
    row: { pantryId: 'pantry-1', itemName: 'Milk', quantity: 2 },
    listId: 'list-1',
    now,
  };
  return {
    id: `${operationName}-${Math.random()}`,
    operationName,
    document: MoveShoppingItemToPantryDocument,
    variables,
    inputs: {
      ...given,
      ...rows.capture(operationName, variables, {
        given,
        cache: makeCache(),
      }),
    },
  };
};

const line = () => {
  const [row] = store.read('SELECT * FROM shopping_list_item WHERE id = ?', [
    'line-1',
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
  store.read('SELECT id, pantryId FROM pantry_item ORDER BY id');

const shadowCount = () =>
  store.read('SELECT COUNT(*) AS n FROM row_shadow')[0]?.n;

const serverLine = (over: Record<string, unknown> = {}) => ({
  table: 'shopping_list_item',
  row: {
    __typename: 'ShoppingListItem',
    id: 'line-1',
    version: 1,
    itemName: 'Milk',
    quantity: { value: 2, unitId: 'unit-pc', unit: { id: 'unit-pc' } },
    positionKey: 'a1',
    shoppingList: { id: 'list-1' },
    purchaseInfo: { isPurchased: false, movedToPantryAt: null },
    ...over,
  },
});

const serverList = (over: Record<string, unknown> = {}) => ({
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

/** The stack and the line as the server holds them once the move is made. */
const serverMoved = () => [
  {
    table: PANTRY_ITEM_TABLE.name,
    row: {
      __typename: 'PantryItem',
      id: 's-new',
      version: 1,
      pantryId: 'pantry-1',
      itemName: 'Milk',
    },
  },
  serverLine({
    version: 2,
    purchaseInfo: { isPurchased: true, movedToPantryAt: NOW },
  }),
  serverList({ completedItems: 1 }),
];

beforeEach(() => {
  opened += 1;
  name = `move-to-pantry-rows-test-${opened}`;
  reopen([]);
  rows.applyServer({ rows: [serverList(), serverLine()] });
});

it('shows the stack and the line bought and stamped at once', () => {
  rows.begin(move());

  expect(stacks()).toEqual([{ id: 's-new', pantryId: 'pantry-1' }]);
  expect(line()?.purchaseInfo).toMatchObject({
    isPurchased: true,
    movedToPantryAt: NOW,
  });
  expect(list()).toMatchObject({ completedItems: 1 });
});

it('dates the package it opens a stack with, or adds to one, as it dates the line', () => {
  store.setOwnsRows(true);
  rows.begin(move());

  const packageMoments = () =>
    store
      .read('SELECT createdAt FROM pantry_item_batch ORDER BY createdAt')
      .map(({ createdAt }) => createdAt);
  expect(packageMoments()).toEqual([line()?.purchaseInfo.movedToPantryAt]);

  const LATER = '2026-12-02T12:00:00.000Z';
  rows.applyServer({ rows: [serverLine()] });
  rows.begin(move(false, { pantryItemId: 's-joining', now: LATER }));

  expect(stacks()).toEqual([{ id: 's-new', pantryId: 'pantry-1' }]);
  expect(line()?.purchaseInfo.movedToPantryAt).toBe(LATER);
  expect(packageMoments()).toEqual([NOW, LATER]);
});

it('takes a line that leaves the list off it at once', () => {
  rows.begin(move(true));

  expect(stacks()).toEqual([{ id: 's-new', pantryId: 'pantry-1' }]);
  expect(line()).toBeNull();
  expect(list()).toMatchObject({ totalItems: 0 });
});

it('restores both the line and the pantry when refused', () => {
  const write = move(true);
  rows.begin(write);

  rows.refuse(write.id);

  expect(stacks()).toEqual([]);
  expect(line()).toMatchObject({ purchaseInfo: { isPurchased: false } });
  expect(list()).toMatchObject({ totalItems: 1 });
  expect(shadowCount()).toBe(0);
});

it('moves once when the reply is lost and the move arrives by the feed', () => {
  const write = move();
  rows.begin(write);

  // The server made the move; its answer never came, the feed brought it.
  rows.applyServer({ rows: serverMoved() });
  rows.confirm(write.id);

  expect(stacks()).toEqual([{ id: 's-new', pantryId: 'pantry-1' }]);
  expect(list()).toMatchObject({ completedItems: 1 });
  expect(shadowCount()).toBe(0);
});

it('replays the one write after a restart, and settles on its answer', () => {
  const write = move();
  rows.begin(write);

  reopen([write]);
  expect(stacks()).toEqual([{ id: 's-new', pantryId: 'pantry-1' }]);
  expect(line()?.purchaseInfo).toMatchObject({ isPurchased: true });

  const [stack, movedLine] = serverMoved();
  rows.confirm(write.id, {
    moveShoppingItemToPantry: {
      pantryItem: stack?.row,
      shoppingListItem: movedLine?.row,
    },
  });

  expect(stacks()).toEqual([{ id: 's-new', pantryId: 'pantry-1' }]);
  expect(line()).toMatchObject({ version: 2 });
  expect(shadowCount()).toBe(0);
});
