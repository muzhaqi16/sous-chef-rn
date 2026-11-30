import {
  LIST_ROWS_VERSION,
  LIST_ROW_TABLES,
  SHOPPING_LIST_ITEM_TABLE,
} from '#features/shoppingList/offline/listRows.generated';
import { StoreDepartment } from '#graphql/generated/schemaTypes';
import { RowStore } from '../rowStore';
import { decodeRow, encodeColumns, encodeRow, schemaOf } from '../rowTables';

const LINE = {
  __typename: 'ShoppingListItem',
  id: 'line-1',
  version: 3,
  itemName: 'Milk',
  quantity: 2,
  storeDepartment: StoreDepartment.DairyEggs,
  purchaseInfo: { isPurchased: true, movedToPantryAt: null },
  shoppingList: { id: 'list-1', version: 1 },
};

function listStore(): RowStore {
  const store = RowStore.open(
    'row-tables-test',
    schemaOf(LIST_ROWS_VERSION, LIST_ROW_TABLES),
  );
  if (!store) throw new Error('the test host opens every database');
  return store;
}

describe('the list row tables', () => {
  it('reads back a line as it was written', () => {
    const store = listStore();

    store.transaction(tx =>
      tx.put('shopping_list_item', encodeRow(SHOPPING_LIST_ITEM_TABLE, LINE)),
    );
    const [held] = store.read('SELECT * FROM shopping_list_item WHERE id = ?', [
      'line-1',
    ]);
    const line = held && decodeRow(SHOPPING_LIST_ITEM_TABLE, held);

    expect(line).toMatchObject({
      id: 'line-1',
      version: 3,
      itemName: 'Milk',
      quantity: 2,
      storeDepartment: StoreDepartment.DairyEggs,
      purchaseInfo: { isPurchased: true, movedToPantryAt: null },
      listId: 'list-1',
      isPurchased: true,
    });
  });

  it('moves a lifted column with the field it copies', () => {
    expect(
      encodeColumns(SHOPPING_LIST_ITEM_TABLE, {
        purchaseInfo: { isPurchased: false },
      }),
    ).toEqual({
      purchaseInfo: JSON.stringify({ isPurchased: false }),
      isPurchased: 0,
    });
  });

  it('finds the lines to buy through the list index', () => {
    const store = listStore();
    store.transaction(tx =>
      tx.put(
        'shopping_list_item',
        encodeRow(SHOPPING_LIST_ITEM_TABLE, {
          ...LINE,
          id: 'line-2',
          purchaseInfo: { isPurchased: false },
        }),
      ),
    );

    const plan = store
      .read(
        'EXPLAIN QUERY PLAN SELECT id FROM shopping_list_item WHERE listId = ? AND isPurchased = 0 ORDER BY sortOrder',
        ['list-1'],
      )
      .map(row => String(row.detail));

    expect(plan.join(' ')).toContain(
      'shopping_list_item_listId_isPurchased_sortOrder',
    );
  });
});
