import { NEUTRAL_LOCAL_SHOPPING_LIST_ITEM } from '#entities/shoppingList/shoppingListItemRowNeutral.generated';
import { AddItemToShoppingListDocument } from '#features/shoppingList/graphql/shoppingList.generated';
import { RowStore } from '#replica/rowStore';
import { decodeRow, schemaOf, type RowTable } from '#replica/rowTables';
import { RowWrites, type RowEdit } from '#replica/rowWrites';
import {
  LIST_ROW_TABLES,
  SHOPPING_LIST_ITEM_TABLE,
} from '#entities/shoppingList/listRows.generated';

type LineTable = typeof SHOPPING_LIST_ITEM_TABLE;
type RowOf<T> = T extends RowTable<infer R, unknown> ? R : never;
type FieldsOf<T> = T extends RowTable<unknown, infer F> ? F : never;

/** `RowEdit`'s own writes, bound to the line table's types. */
const lineWrites = (edit: RowEdit) => ({
  put: edit.put<RowOf<LineTable>, FieldsOf<LineTable>>,
  patch: edit.patch<RowOf<LineTable>, FieldsOf<LineTable>>,
});
type LinePut = Parameters<ReturnType<typeof lineWrites>['put']>[1];
type LinePatch = Parameters<ReturnType<typeof lineWrites>['patch']>[2];

/**
 * Compiles only for a value the type `T` refuses: if a write ever widens to
 * any record, every call below stops compiling and the typecheck fails.
 */
const refusedBy =
  <T>() =>
  <V>(value: V & (V extends T ? never : unknown)): V =>
    value;

describe('row writes are typed by their table', () => {
  it('puts a whole line, which reads back with its lifted columns', () => {
    // The neutral a create completes from is a whole line in the row's shape.
    const line: LinePut = {
      ...NEUTRAL_LOCAL_SHOPPING_LIST_ITEM,
      id: 'line-1',
      itemName: 'Milk',
      shoppingList: { __typename: 'ShoppingList', id: 'list-1', version: 1 },
    };
    const tidy: LinePatch = { notes: 'Oat' };
    const store = RowStore.open('row-writes-typed', schemaOf(LIST_ROW_TABLES));
    const rows = new RowWrites(store, LIST_ROW_TABLES, {
      PutLine: {
        apply: edit => {
          lineWrites(edit).put(SHOPPING_LIST_ITEM_TABLE, line);
          lineWrites(edit).patch(SHOPPING_LIST_ITEM_TABLE, line.id, tidy);
        },
      },
    });

    rows.begin({
      id: 'write-1',
      operationName: 'PutLine',
      document: AddItemToShoppingListDocument,
      variables: {},
      inputs: {},
    });

    const [held] = store.read('SELECT * FROM shopping_list_item');
    expect(held && decodeRow(SHOPPING_LIST_ITEM_TABLE, held)).toMatchObject({
      itemName: 'Milk',
      notes: 'Oat',
      listId: 'list-1',
      isPurchased: false,
    });
  });

  it('refuses a line put without every field it holds', () => {
    const partial = refusedBy<LinePut>()({ id: 'line-1', itemName: 'Milk' });

    expect(partial.id).toBe('line-1');
  });

  it('refuses a patch with a column of the wrong kind', () => {
    const wrongKind = refusedBy<LinePatch>()({ itemName: 42 });
    const notAColumn = refusedBy<LinePatch>()({ aisle: 'dairy' });

    expect(wrongKind.itemName).toBe(42);
    expect(notAColumn.aisle).toBe('dairy');
  });
});
