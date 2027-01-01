import { rowMutatorsOf } from '#apollo/pendingWrites/defineRowWrite';
import { PIECE_ID, piecesOf } from '#/test-utils/builders/quantity';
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
  CancelShoppingListRecurrenceDocument,
  CompleteShoppingListDocument,
  UpdateShoppingListRecurrenceDocument,
  CreateShoppingListDocument,
  DeleteShoppingListDocument,
  DeleteShoppingListReminderDocument,
  MarkShoppingListAsTemplateDocument,
  MarkShoppingListAsActiveDocument,
  MarkShoppingListAsDefaultDocument,
  RemoveItemFromShoppingListDocument,
  BulkDeleteShoppingListsDocument,
  BulkRemoveItemsFromShoppingListDocument,
  UpdateShoppingListDocument,
  UpdateShoppingListItemDocument,
  UpdateShoppingListReminderDocument,
} from '#features/shoppingList/graphql/shoppingList.generated';
import {
  LIST_ROW_TABLES,
  SHOPPING_LIST_ITEM_DEFAULTS,
  SHOPPING_LIST_ITEM_TABLE,
  SHOPPING_LIST_TABLE,
} from '#entities/shoppingList/listRows.generated';
import { PANTRY_ROW_TABLES } from '#entities/pantryItem/pantryRows.generated';
import { RECIPE_ROW_TABLES } from '#entities/recipe/recipeRows.generated';
import { LIST_ROW_WRITES } from '../localWrites';
import { seedFragment } from '#/test-utils/apolloMockProvider';
import { referenceRowTables } from '#/test-utils/listRowSeed';
import { referenceRows } from '#/test-utils/builders/reference';
import {
  ListStatus,
  RecurringPattern,
  StoreDepartment,
  UnitType,
} from '#graphql/generated/schemaTypes';
import { money } from '#/test-utils/fixtures/money';

/**
 * Each list write's change in the row store: it shows at once, holds across a
 * reopen, and its answer settles it, with nothing written after the answer.
 */

const NOW = '2026-11-29T12:00:00.000Z';
const TODAY = '2026-11-29';
// A phone that owns its rows adds amounts up by the units held beside them.
const TABLES = [
  ...LIST_ROW_TABLES,
  ...PANTRY_ROW_TABLES,
  ...RECIPE_ROW_TABLES,
  ...referenceRowTables(),
];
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
  const again = RowStore.open(name, schemaOf(TABLES));
  store = again;
  rows = new RowWrites(store, TABLES, rowMutatorsOf(LIST_ROW_WRITES));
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
  quantity: piecesOf(1),
  positionKey: 'a1',
  shoppingList: { id: 'list-1' },
  purchaseInfo: { isPurchased: false, movedToPantryAt: null },
  ...over,
});

const gramsOf = (value: number) => ({
  __typename: 'Quantity',
  value,
  unitId: 'unit-g',
  unit: { __typename: 'Unit', id: 'unit-g' },
});

/** The list holds flour in grams, and the device the units it is weighed in. */
const holdFlour = (over: Record<string, unknown> = {}) =>
  rows.applyServer({
    rows: [
      ...referenceRows({
        units: [
          { id: 'unit-g', symbol: 'g', type: UnitType.Weight },
          {
            id: 'unit-kg',
            symbol: 'kg',
            type: UnitType.Weight,
            baseUnitId: 'unit-g',
            conversionFactor: 1000,
          },
        ],
      }),
      {
        table: 'shopping_list_item',
        row: serverLine('flour', {
          itemName: 'Flour',
          quantity: gramsOf(500),
          priceEstimate: SHOPPING_LIST_ITEM_DEFAULTS.fields.priceEstimate,
          ...over,
        }),
      },
    ],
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
          ownerships: [{ id: 'owned-user-1', userId: 'user-1' }],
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

  describe('of a food the list holds', () => {
    /** Two kilos of flour, typed as the list does not write it. */
    const addFlour = () =>
      writeOf(
        AddItemToShoppingListDocument,
        { input: { shoppingListId: 'list-1', items: [{ id: 'new-1' }] } },
        {
          listId: 'list-1',
          rows: [
            {
              id: 'new-1',
              shoppingListId: 'list-1',
              itemName: 'flour',
              quantity: 2,
              unitId: 'unit-kg',
            },
          ],
          now: NOW,
        },
      );

    it('joins its line where the phone owns its rows, once over a reopen', () => {
      holdFlour();
      store.setOwnsRows(true);
      const write = addFlour();

      rows.begin(write);
      const joined = { itemName: 'Flour', quantity: { value: 2500 } };
      expect(line('new-1')).toBeNull();
      expect(line('flour')).toMatchObject(joined);
      expect(list()).toMatchObject({ totalItems: 1 });

      reopen([write]);
      expect(line('new-1')).toBeNull();
      expect(line('flour')).toMatchObject(joined);
      expect(list()).toMatchObject({ totalItems: 1 });
    });

    it.each([
      ['bought', null],
      ['bought and moved to the pantry', '2026-11-28T09:00:00.000Z'],
    ])('puts a line %s back to buy, in the amount added', (_is, movedAt) => {
      holdFlour({
        purchaseInfo: { isPurchased: true, movedToPantryAt: movedAt },
      });
      rows.applyServer({
        rows: [
          {
            table: 'shopping_list',
            row: {
              __typename: 'ShoppingList',
              id: 'list-1',
              version: 2,
              totalItems: 2,
              completedItems: 1,
            },
          },
        ],
      });
      store.setOwnsRows(true);

      rows.begin(addFlour());

      expect(line('new-1')).toBeNull();
      expect(line('flour')).toMatchObject({
        isPurchased: false,
        purchaseInfo: { isPurchased: false, movedToPantryAt: null },
        quantity: { value: 2, unitId: 'unit-kg' },
      });
      expect(list()).toMatchObject({ totalItems: 2, completedItems: 0 });
    });

    it('makes its own line where a server decides what it joins', () => {
      holdFlour();

      rows.begin(addFlour());

      expect(line('new-1')).toMatchObject({
        itemName: 'flour',
        quantity: { value: 2 },
      });
      expect(line('flour')).toMatchObject({ quantity: { value: 500 } });
      expect(list()).toMatchObject({ totalItems: 2 });
    });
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

  it('clears the move to pantry and the bought package’s size on an un-tick', () => {
    rows.applyServer({
      rows: [
        {
          table: 'shopping_list_item',
          row: serverLine('line-1', {
            version: 2,
            packageSize: gramsOf(500),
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

    expect(line('line-1')).toMatchObject({
      packageSize: null,
      purchaseInfo: { isPurchased: false, movedToPantryAt: null },
    });
  });

  const purchase = (isPurchased: boolean) =>
    writeOf(
      UpdateShoppingListItemDocument,
      { input: { id: 'line-1', version: 2 } },
      { purchase: { listId: 'list-1', isPurchased, now: NOW } },
    );

  it('starts a new purchase when a line put back to buy is ticked again', () => {
    rows.applyServer({
      rows: [
        {
          table: 'shopping_list_item',
          row: serverLine('line-1', {
            version: 2,
            purchaseInfo: {
              isPurchased: true,
              movedToPantryAt: '2026-11-28T09:00:00.000Z',
              purchasedAt: '2026-11-27T09:00:00.000Z',
              purchasedQuantity: { value: 3, unitId: PIECE_ID },
            },
          }),
        },
      ],
    });

    rows.begin(purchase(false));
    expect(line('line-1')?.purchaseInfo).toMatchObject({
      isPurchased: false,
      purchasedAt: null,
      purchasedQuantity: null,
    });
    rows.begin(purchase(true));

    expect(line('line-1')?.purchaseInfo).toMatchObject({
      isPurchased: true,
      movedToPantryAt: null,
      purchasedAt: NOW,
      purchasedQuantity: null,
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

  it('states the share of the list bought as a percentage, as the API does', () => {
    rows.applyServer({
      rows: [
        {
          table: 'shopping_list',
          row: {
            __typename: 'ShoppingList',
            id: 'list-1',
            version: 2,
            totalItems: 4,
            completedItems: 1,
          },
        },
      ],
    });

    rows.begin(tick());

    expect(list()).toMatchObject({ completedItems: 2, completionPercent: 50 });
  });

  it('edits fields, and captures the line as the person saw it', () => {
    const write = writeOf(
      UpdateShoppingListItemDocument,
      {
        input: {
          id: 'line-1',
          version: 1,
          quantity: { value: '3', unit: { id: PIECE_ID } },
        },
      },
      { fields: { quantity: piecesOf(3), quantityInput: '3' } },
    );
    const captured = rows.capture(write.operationName, write.variables, {
      given: write.inputs,
      cache: makeCache(),
    });

    rows.begin(write);

    expect(line('line-1')).toMatchObject({
      quantity: { value: 3 },
      quantityInput: '3',
    });
    expect(captured).toMatchObject({ baseline: { quantity: { value: 1 } } });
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
  const create = (
    over: { homeId?: string } = {},
    lines: readonly { id: string; itemName: string }[] = [
      { id: 'chips', itemName: 'Chips' },
    ],
  ) =>
    writeOf(
      CreateShoppingListDocument,
      { input: { id: 'list-2', name: 'Party' } },
      {
        list: { id: 'list-2', name: 'Party', ...over },
        owner: { id: 'user-1', email: 'test@souschef.dev', displayName: null },
        rows: lines.map(row => ({ ...row, shoppingListId: 'list-2' })),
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

  it.each([
    ['holds a food once where the phone owns its rows', true, 1],
    ['holds each line for the server to join', false, 2],
  ])('%s', (_case, ownsRows, totalItems) => {
    store.setOwnsRows(ownsRows);

    rows.begin(
      create({}, [
        { id: 'chips', itemName: 'Chips' },
        { id: 'more-chips', itemName: 'chips' },
      ]),
    );

    expect(list('list-2')).toMatchObject({ totalItems });
    expect(line('chips')).toMatchObject({
      quantity: { value: ownsRows ? 2 : 1 },
    });
  });

  it.each([
    ['moves what is bought to the pantry of its home', { homeId: 'home-1' }],
    ['moves nothing at once with no home to have a pantry', {}],
  ])('%s', (_case, home) => {
    rows.begin(create(home));

    expect(list('list-2')).toMatchObject({
      canMoveToPantry: 'homeId' in home,
    });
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
      completedAt: NOW,
    },
  },
  MarkShoppingListAsActive: {
    document: MarkShoppingListAsActiveDocument,
    before: {
      status: ListStatus.Completed,
      completedAt: NOW,
      totalPrice: money(42),
    },
    fields: {
      status: ListStatus.Active,
      completedAt: null,
      totalPrice: null,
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
    document: UpdateShoppingListRecurrenceDocument,
    fields: {
      isRecurring: true,
      recurringPattern: RecurringPattern.Weekly,
      recurringInterval: 1,
    },
  },
  CancelRecurring: {
    document: CancelShoppingListRecurrenceDocument,
    before: {
      isRecurring: true,
      recurringPattern: RecurringPattern.Weekly,
      recurringInterval: 1,
    },
    fields: { isRecurring: false },
  },
  UpdateShoppingListReminder: {
    document: UpdateShoppingListReminderDocument,
    fields: { isReminderEnabled: true, reminderOn: TODAY },
  },
  DeleteShoppingListReminder: {
    document: DeleteShoppingListReminderDocument,
    before: { isReminderEnabled: true, reminderOn: TODAY },
    fields: { isReminderEnabled: false, reminderOn: null },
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

describe('a list completed with what was not bought moved to another', () => {
  // The API computes a moved line's id the same way from these two.
  const OTHER = 'tz4a98xxat96iws9zmbrgj3a';
  const CARROTS = 'pfh0haxfpzowht3oi213cqos';
  const MOVED_CARROTS = 'leaf1e292fa767db2e59b119e8e122ca';

  const aList = (id: string, over: Record<string, unknown>) => ({
    table: 'shopping_list',
    row: { __typename: 'ShoppingList', id, version: 1, ...over },
  });
  const aLine = (id: string, over: Record<string, unknown> = {}) => ({
    table: 'shopping_list_item',
    row: serverLine(id, { priceEstimate: anEstimate('USD'), ...over }),
  });
  const anEstimate = (currencyCode: string) => ({
    __typename: 'PriceEstimate',
    unitPrice: {
      __typename: 'UnitPrice',
      money: { __typename: 'CurrencyAmount', amount: '2.5', currencyCode },
      per: { __typename: 'Quantity', value: 1, unitId: PIECE_ID },
    },
  });
  const ALDI = {
    __typename: 'ShoppingListItemStoreInfo',
    preferredStore: { __typename: 'Store', id: 'aldi', name: 'Aldi' },
  };
  const isBought = { isPurchased: true, movedToPantryAt: null };

  /** The list has carrots to buy and milk bought; the other holds bread. */
  const holdLists = (other: Record<string, unknown> = {}) =>
    rows.applyServer({
      rows: [
        aList('list-1', {
          name: 'Groceries',
          currencyCode: 'USD',
          homeId: 'home-1',
          totalItems: 2,
          completedItems: 1,
        }),
        aList(OTHER, {
          name: 'Costco',
          currencyCode: 'USD',
          homeId: 'home-1',
          totalItems: 1,
          completedItems: 0,
          ...other,
        }),
        aLine('line-1', { version: 2, purchaseInfo: isBought }),
        aLine(CARROTS, {
          itemName: 'Carrots',
          notes: 'Organic',
          categoryName: 'Vegetables',
          brand: {
            __typename: 'Brand',
            id: 'brand-2',
            name: 'Ada',
            version: 1,
          },
          storeInfo: ALDI,
        }),
        aLine('bread', { itemName: 'Bread', shoppingList: { id: OTHER } }),
      ],
    });

  const complete = () =>
    writeOf(
      CompleteShoppingListDocument,
      {
        input: {
          id: 'list-1',
          version: 1,
          moveUnboughtToShoppingListId: OTHER,
        },
      },
      {
        entity: { __typename: 'ShoppingList', id: 'list-1' },
        fields: { status: ListStatus.Completed, completedAt: NOW },
      },
    );

  const expectMoved = () => {
    expect(line(CARROTS)).toBeNull();
    expect(line(MOVED_CARROTS)).toMatchObject({
      listId: OTHER,
      isPurchased: false,
      itemName: 'Carrots',
      notes: 'Organic',
      storeInfo: ALDI,
      priceEstimate: anEstimate('USD'),
    });
    expect(line('line-1')).toMatchObject({ listId: 'list-1' });
    expect(list()).toMatchObject({
      status: ListStatus.Completed,
      totalItems: 1,
      completedItems: 1,
    });
    expect(list(OTHER)).toMatchObject({ totalItems: 2, completedItems: 0 });
  };

  it('shows each item where it goes at once, and after a reopen', () => {
    holdLists();
    const write = complete();

    rows.begin(write);
    expectMoved();

    reopen([write]);
    expectMoved();
  });

  it('leaves an item ticked before it with its shop', () => {
    holdLists();
    rows.begin(
      writeOf(
        UpdateShoppingListItemDocument,
        { input: { id: CARROTS, version: 1 } },
        { purchase: { listId: 'list-1', isPurchased: true, now: NOW } },
      ),
    );

    rows.begin(complete());

    expect(line(CARROTS)).toMatchObject({
      listId: 'list-1',
      isPurchased: true,
    });
    expect(line(MOVED_CARROTS)).toBeNull();
  });

  it('adds its amount alone to a line still to buy, where the phone owns its rows', () => {
    store.setOwnsRows(true);
    holdLists();
    const own = {
      itemName: 'Carrots',
      shoppingList: { id: OTHER },
      notes: 'Peeled',
      categoryName: 'Snacks',
      brand: { __typename: 'Brand', id: 'brand-1', name: 'Bolt', version: 1 },
    };
    rows.applyServer({ rows: [aLine('carrots-there', own)] });

    rows.begin(complete());

    expect(line(MOVED_CARROTS)).toBeNull();
    expect(line('carrots-there')).toMatchObject({
      quantity: { value: 2 },
      notes: 'Peeled',
      categoryName: 'Snacks',
      brand: { name: 'Bolt' },
      storeInfo: null,
    });
  });

  it.each([
    [
      'its estimate to a list in another currency',
      { currencyCode: 'EUR' },
      { priceEstimate: { unitPrice: null }, storeInfo: ALDI },
    ],
    [
      'its store to another home’s list',
      { homeId: 'home-2' },
      {
        priceEstimate: anEstimate('USD'),
        storeInfo: { preferredStore: null },
      },
    ],
  ])('takes an item without %s', (_what, other, kept) => {
    holdLists(other);

    rows.begin(complete());

    expect(line(MOVED_CARROTS)).toMatchObject(kept);
  });

  it.each([
    [
      'on the line the move made',
      serverLine(MOVED_CARROTS, { shoppingList: { id: OTHER } }),
      { [CARROTS]: null, [MOVED_CARROTS]: OTHER },
    ],
    [
      'on the line that list had',
      serverLine('bread', { version: 2, shoppingList: { id: OTHER } }),
      { [CARROTS]: null, [MOVED_CARROTS]: null, bread: OTHER },
    ],
    [
      'back on its list, where the server could not move it',
      null,
      { [CARROTS]: 'list-1', [MOVED_CARROTS]: null },
    ],
  ])('settles an item %s', (_where, landed, listOf) => {
    holdLists();
    const write = complete();
    rows.begin(write);

    rows.confirm(write.id, {
      completeShoppingList: {
        __typename: 'CompleteShoppingListPayload',
        movedLines: [
          {
            __typename: 'MoveUnboughtLineOutcome',
            shoppingListItemId: CARROTS,
            didSucceed: landed !== null,
            shoppingListItem: landed,
          },
        ],
      },
    });

    expect(
      Object.fromEntries(
        Object.keys(listOf).map(id => [id, line(id)?.listId ?? null]),
      ),
    ).toEqual(listOf);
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
            item: serverLine('line-1', { version: 2, quantity: piecesOf(2) }),
          },
        ],
      },
    });
    // The queue moves the writes behind the merged add onto the kept line.
    pending.followQueue([
      { ...tick, variables: { input: { id: 'line-1', version: 2 } } },
    ]);

    expect(line('minted')).toBeNull();
    expect(line('line-1')).toMatchObject({
      quantity: { value: 2 },
      isPurchased: true,
    });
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

describe('the lists one person owns', () => {
  const ownedBy = (userId: string) => [{ id: `owned-${userId}`, userId }];
  const heldList = (id: string, over: Record<string, unknown> = {}) => ({
    table: 'shopping_list',
    row: {
      __typename: 'ShoppingList',
      id,
      version: 1,
      name: id,
      status: ListStatus.Active,
      isDefault: false,
      updatedAt: NOW,
      ownerships: ownedBy('user-1'),
      ...over,
    },
  });

  beforeEach(() => {
    rows.applyServer({
      rows: [
        heldList('list-1', { isDefault: true }),
        heldList('older', { updatedAt: '2026-11-01T12:00:00.000Z' }),
        heldList('newest', { updatedAt: '2026-12-01T12:00:00.000Z' }),
        heldList('template', {
          status: ListStatus.Template,
          updatedAt: '2026-12-02T12:00:00.000Z',
        }),
        heldList('completed', {
          status: ListStatus.Completed,
          updatedAt: '2026-12-03T12:00:00.000Z',
        }),
        heldList('archived', {
          status: ListStatus.Archived,
          updatedAt: '2026-12-04T12:00:00.000Z',
        }),
        heldList('shared', {
          isDefault: true,
          ownerships: ownedBy('user-2'),
        }),
      ],
    });
  });

  describe.each([
    [
      'a list marked',
      'older',
      MarkShoppingListAsDefaultDocument,
      {
        entity: { __typename: 'ShoppingList', id: 'older' },
        fields: { isDefault: true },
      },
    ],
    [
      'a list made as it',
      'list-2',
      CreateShoppingListDocument,
      {
        list: { id: 'list-2', name: 'Party', isDefault: true },
        owner: { id: 'user-1' },
        rows: [],
        now: NOW,
      },
    ],
  ])('have a default that moves to %s', (_case, id, document, given) => {
    const take = () => writeOf(document, { input: { id } }, given);

    it('at once, and after a reopen, leaving another person’s', () => {
      const write = take();
      rows.begin(write);

      expect(list(id)).toMatchObject({ isDefault: true });
      expect(list('list-1')).toMatchObject({ isDefault: false });
      expect(list('shared')).toMatchObject({ isDefault: true });

      reopen([write]);
      expect(list('list-1')).toMatchObject({ isDefault: false });
    });

    it('and stays there once answered, which names no displaced one', () => {
      const write = take();
      rows.begin(write);

      rows.confirm(write.id, {
        answer: heldList(id, { isDefault: true, version: 2 }).row,
      });

      expect(list(id)).toMatchObject({ isDefault: true });
      expect(list('list-1')).toMatchObject({ isDefault: false });
      expect(shadowCount()).toBe(0);
    });
  });

  const onlyDefault = () =>
    writeOf(DeleteShoppingListDocument, { input: { id: 'list-1' } }, {});
  const several =
    (...ids: string[]) =>
    () =>
      writeOf(BulkDeleteShoppingListsDocument, { input: { ids } }, {});
  it.each([
    [
      'pass their default to the latest left, on this phone alone',
      true,
      onlyDefault,
      ['newest'],
    ],
    [
      'pass it to none deleted at the same time',
      true,
      several('list-1', 'newest', 'shared'),
      ['older'],
    ],
    [
      'pass it to none when no other is in use',
      true,
      several('list-1', 'newest', 'older', 'shared'),
      [],
    ],
    [
      'leave the next default to the server that holds them',
      false,
      onlyDefault,
      [],
    ],
  ])('%s, as the default is deleted', (_case, ownsRows, remove, next) => {
    store.setOwnsRows(ownsRows);

    rows.begin(remove());

    expect(
      ['newest', 'older', 'template', 'completed', 'archived'].filter(
        id => list(id)?.isDefault,
      ),
    ).toEqual(next);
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
