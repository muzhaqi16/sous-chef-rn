import { makeCache } from '#apollo/cache';
import { RowStore } from '#replica/rowStore';
import { decodeRow, schemaOf, type RowTable } from '#replica/rowTables';
import { RowWrites } from '#replica/rowWrites';
import { operationNameOf } from '#apollo/utils/documentOperation';
import { isRecord } from '#utils/isRecord';
import {
  RemoveItemFromShoppingListDocument,
  UpdateShoppingListItemDocument,
} from '#features/shoppingList/graphql/shoppingList.generated';
import type { Settled } from '#apollo/utils/settleMutation';
import { PendingWrites, type LocalWriteSend } from '../pendingWrites';
import { LOCAL_WRITES } from '../localWriteRegistry';

/**
 * The queue reaches every pending write through `PendingWrites`. A write the
 * row store binds shows in its rows, and the queue's confirm, refuse and drop
 * reach it there; any other write stays a layer.
 */

interface LineRow {
  id: string;
  version: number;
  itemName: string | null;
}

const LINE: RowTable<LineRow> = {
  name: 'line',
  typename: 'ShoppingListItem',
  columns: [
    { name: 'id', kind: 'text' },
    { name: 'version', kind: 'integer' },
    { name: 'itemName', kind: 'text', nullable: true },
  ],
  lifted: [],
  indexes: [],
};

const inputOf = (variables: Record<string, unknown>) =>
  isRecord(variables.input) ? variables.input : {};

let opened = 0;
let store: RowStore;
let rows: RowWrites;
let pending: PendingWrites;

const shown = () => {
  const [row] = store.read('SELECT * FROM line WHERE id = ?', ['a']);
  return row ? decodeRow(LINE, row) : null;
};

const rename = (itemName: string) =>
  pending.begin(UpdateShoppingListItemDocument, {
    input: { id: 'a', version: 1, itemName },
  });

beforeEach(() => {
  opened += 1;
  const held = RowStore.open(`routing-test-${opened}`, schemaOf([LINE]));
  store = held;
  rows = new RowWrites(store, [LINE], {
    [operationNameOf(UpdateShoppingListItemDocument)]: {
      apply: (edit, { variables }) =>
        edit.patch(LINE, String(inputOf(variables).id), {
          itemName: String(inputOf(variables).itemName),
        }),
    },
  });
  rows.applyServer({
    rows: [
      {
        table: 'line',
        row: {
          __typename: 'ShoppingListItem',
          id: 'a',
          version: 1,
          itemName: 'Milk',
        },
      },
    ],
  });
  pending = new PendingWrites(makeCache(), LOCAL_WRITES);
  pending.setReplica(rows);
});

describe('a write the row store binds', () => {
  it('shows in the rows, not in a layer', () => {
    const write = rename('Oat milk');

    expect(shown()).toMatchObject({ itemName: 'Oat milk' });
    expect(rows.holds(write.id)).toBe(true);
    expect(pending.get(write.id)).toBe(rows.get(write.id));
  });

  it('lands the answer when the queue confirms it', () => {
    const write = rename('Oat milk');

    pending.confirm(write.id, {
      updateShoppingListItem: {
        __typename: 'UpdateShoppingListItemPayload',
        shoppingListItem: {
          __typename: 'ShoppingListItem',
          id: 'a',
          version: 2,
          itemName: 'Oat milk',
        },
      },
    });

    expect(rows.holds(write.id)).toBe(false);
    expect(shown()).toMatchObject({ version: 2, itemName: 'Oat milk' });
  });

  it("is sent so its answer settles in the rows, never in Apollo's cache", async () => {
    const sends: LocalWriteSend[] = [];
    const unsent: Settled<unknown> = { status: 'failed', data: undefined };
    const send = (variables: Record<string, unknown>) =>
      pending.send(UpdateShoppingListItemDocument, variables, sent => {
        sends.push(sent);
        return Promise.resolve(unsent);
      });

    await send({ input: { id: 'a', version: 1, itemName: 'Oat milk' } });
    pending.setReplica(null);
    await send({ input: { id: 'a', version: 1, itemName: 'Oat milk' } });

    expect(sends.map(({ fetchPolicy }) => fetchPolicy)).toEqual([
      'no-cache',
      undefined,
    ]);
  });

  it("ends on the server's copy when the queue refuses it", () => {
    const write = rename('Oat milk');

    pending.refuse(write.id);

    expect(rows.holds(write.id)).toBe(false);
    expect(shown()).toMatchObject({ version: 1, itemName: 'Milk' });
  });

  it("ends on the server's copy when the queue drops it", () => {
    const write = rename('Oat milk');

    pending.drop(write.id);

    expect(shown()).toMatchObject({ itemName: 'Milk' });
  });

  it('is restored into the rows, and any other write into a layer', () => {
    const bound = {
      id: 'stored-rename',
      operationName: operationNameOf(UpdateShoppingListItemDocument),
      document: UpdateShoppingListItemDocument,
      variables: { input: { id: 'a', version: 1, itemName: 'Oat milk' } },
      inputs: {},
    };
    const other = {
      id: 'stored-removal',
      operationName: operationNameOf(RemoveItemFromShoppingListDocument),
      document: RemoveItemFromShoppingListDocument,
      variables: { input: { id: 'b' } },
      inputs: { listId: 'list-1' },
    };

    pending.restore([bound, other]);

    expect(rows.holds('stored-rename')).toBe(true);
    expect(rows.holds('stored-removal')).toBe(false);
    expect(pending.get('stored-removal')).toBeDefined();
    expect(shown()).toMatchObject({ itemName: 'Oat milk' });
  });

  it('rebuilds the rows once at launch, from the stored queue', () => {
    const launch = new PendingWrites(makeCache(), LOCAL_WRITES);
    const restore = jest.spyOn(rows, 'restore');
    const stored = {
      id: 'stored-rename',
      operationName: operationNameOf(UpdateShoppingListItemDocument),
      document: UpdateShoppingListItemDocument,
      variables: { input: { id: 'a', version: 1, itemName: 'Oat milk' } },
      inputs: {},
    };

    launch.setReplica(rows);
    launch.restore([stored]);

    expect(restore.mock.calls).toEqual([[[stored]]]);
    expect(shown()).toMatchObject({ itemName: 'Oat milk' });
  });

  it('moves a layered write into the rows when the store attaches later', () => {
    const later = new PendingWrites(makeCache(), LOCAL_WRITES);
    later.restore([
      {
        id: 'before-attach',
        operationName: operationNameOf(UpdateShoppingListItemDocument),
        document: UpdateShoppingListItemDocument,
        variables: { input: { id: 'a', version: 1, itemName: 'Oat milk' } },
        inputs: {},
      },
    ]);

    later.setReplica(rows);

    expect(rows.holds('before-attach')).toBe(true);
    expect(shown()).toMatchObject({ itemName: 'Oat milk' });
  });
});

describe('a write the row store holds that changes what stays online', () => {
  const committed = jest.fn();
  const refused = jest.fn();

  beforeEach(() => {
    committed.mockClear();
    refused.mockClear();
    const operation = operationNameOf(UpdateShoppingListItemDocument);
    const known = LOCAL_WRITES[operation];
    if (!known) throw new Error(`No local write for ${operation}`);
    pending = new PendingWrites(makeCache(), {
      ...LOCAL_WRITES,
      [operation]: { ...known, online: { commit: committed, refused } },
    });
    pending.setReplica(rows);
  });

  it('changes it on its answer', () => {
    const write = rename('Oat milk');

    pending.confirm(write.id, { updateShoppingListItem: null });

    expect(committed).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ id: write.id }),
      { updateShoppingListItem: null },
    );
    expect(refused).not.toHaveBeenCalled();
  });

  it('puts it back on a refusal, as its rows go back', () => {
    const write = rename('Oat milk');

    pending.refuse(write.id);

    expect(refused).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ id: write.id }),
    );
    expect(shown()).toMatchObject({ itemName: 'Milk' });
  });
});
