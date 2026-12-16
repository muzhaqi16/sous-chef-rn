import { ListStatus } from '#graphql/generated/schemaTypes';
import { clearPositions, holdPosition } from '#replica/feedPositions';
import { REPLICA_SCOPES } from '#apollo/feed/feedRegistry';
import { ROW_MUTATORS } from '#apollo/pendingWrites/localWriteRegistry';
import { readCopyableList } from '#features/shoppingList/cache/copySource';
import { useOpenListLinesFor } from '#features/shoppingList/hooks/useOpenListLinesFor';
import { useShoppingListTemplates } from '#features/shoppingList/hooks/useShoppingListTemplates';
import { useStoreModeCart } from '#features/shoppingList/hooks/useStoreModeCart';
import { useShoppingListItemDetail } from '#features/shoppingList/screens/useShoppingListItemDetail';
import { heldReplica, heldReplicaWrites } from '#replica/heldReplica';
import {
  endReplicaProcess,
  openReplica,
  writePosition,
} from '#replica/localReplica';
import { resetSessionScopedStores } from '#store/sessionScopedStores';
import { renderHookWithApollo } from '#/test-utils/apolloMockProvider';
import { SHOPPING_LIST_ITEM_DEFAULTS } from '#entities/shoppingList/listRows.generated';

/**
 * With the replica open, the list's readers that wrote or matched against
 * Apollo's cache read the rows: store mode's match, a receipt's open lines,
 * the templates, a copy's source list, and a line's detail screen.
 */

const LIST = 'list-1';

const item = (id: string) => ({
  ...SHOPPING_LIST_ITEM_DEFAULTS.records.item,
  id,
  version: 1,
  name: id,
});

/** One piece, as the server reads it in each system. */
const ONE_PIECE = {
  ...SHOPPING_LIST_ITEM_DEFAULTS.records.quantity,
  value: 1,
  unitId: 'unit-pc',
  unit: { __typename: 'Unit', id: 'unit-pc' },
};

const line = (
  id: string,
  itemId: string,
  isPurchased: boolean,
  over: Record<string, unknown> = {},
) => ({
  table: 'shopping_list_item',
  row: {
    ...SHOPPING_LIST_ITEM_DEFAULTS.fields,
    __typename: 'ShoppingListItem',
    id,
    version: 1,
    itemName: itemId,
    quantity: ONE_PIECE,
    positionKey: id,
    shoppingList: { __typename: 'ShoppingList', id: LIST },
    item: item(itemId),
    priceEstimate: { __typename: 'PriceEstimate', estimated: null },
    suggestedPrice: null,
    purchaseInfo: {
      __typename: 'ShoppingListItemPurchaseInfo',
      isPurchased,
      movedToPantryAt: null,
    },
    ...over,
  },
});

const list = (id: string, over: Record<string, unknown> = {}) => ({
  table: 'shopping_list',
  row: {
    __typename: 'ShoppingList',
    id,
    version: 1,
    name: 'Groceries',
    description: null,
    budgetAmount: null,
    tags: [],
    homeId: 'home-1',
    status: ListStatus.Active,
    templateName: null,
    totalItems: 2,
    completedItems: 1,
    updatedAt: '2026-12-01T00:00:00.000Z',
    ...over,
  },
});

beforeEach(() => {
  openReplica(REPLICA_SCOPES, ROW_MUTATORS);
  heldReplicaWrites()?.applyServer({
    rows: [
      list(LIST),
      list('template-1', {
        name: 'Weekly',
        templateName: 'Weekly shop',
        status: ListStatus.Template,
        totalItems: 5,
      }),
      line('line-milk', 'item-milk', false),
      line('line-eggs', 'item-eggs', true),
    ],
  });
  heldReplica()?.transaction(tx =>
    writePosition(tx, 'SHOPPING_LIST', LIST, 'c1', { at: 0, language: 'en' }),
  );
  // As the feed does when its page lands: the position held in memory too.
  holdPosition(LIST, {
    kind: 'SHOPPING_LIST',
    cursor: 'c1',
    snapshotAt: 0,
    language: 'en',
  });
});

afterEach(() => {
  clearPositions();
  resetSessionScopedStores();
  endReplicaProcess();
});

it("matches a scan in store mode against the list's rows", () => {
  const { result } = renderHookWithApollo(
    () => useStoreModeCart(LIST, { id: 'item-milk', conceptIds: [] }),
    { operationMocks: [] },
  );

  expect(result.current.line?.id).toBe('line-milk');
  expect(result.current.inCart).toBe(false);
});

it('finds a line already in the cart from the rows', () => {
  const { result } = renderHookWithApollo(
    () => useStoreModeCart(LIST, { id: 'item-eggs', conceptIds: [] }),
    { operationMocks: [] },
  );

  expect(result.current.inCart).toBe(true);
});

it("reads a receipt's open lines for its items from the rows", () => {
  const { result } = renderHookWithApollo(
    () => useOpenListLinesFor(LIST, ['item-milk', 'item-eggs']),
    { operationMocks: [] },
  );

  expect(result.current.lines.map(({ id }) => id)).toEqual(['line-milk']);
  expect(result.current.incomplete).toBe(false);
});

it('lists the templates from the rows', () => {
  const { result } = renderHookWithApollo(() => useShoppingListTemplates(), {
    operationMocks: [],
  });

  expect(result.current.templates).toEqual([
    { id: 'template-1', displayName: 'Weekly shop', totalItems: 5 },
  ]);
});

it('copies a list the feed read in full, and not one it read in part', () => {
  const whole = readCopyableList(LIST);
  expect(whole.coverage).toBe('complete');
  expect(
    whole.coverage === 'complete' && whole.list.lines.map(({ id }) => id),
  ).toEqual(['line-milk', 'line-eggs']);

  expect(readCopyableList('template-1').coverage).toBe('partial');
  expect(readCopyableList('list-9').coverage).toBe('none');
});

it("shows a line's detail from its row and asks the network nothing", () => {
  const { result } = renderHookWithApollo(
    () => useShoppingListItemDetail('line-milk', LIST),
    { operationMocks: [] },
  );

  expect(result.current.item?.itemName).toBe('item-milk');
  expect(result.current.notFound).toBe(false);
});

it('reads a line its list was read in full without as not found', () => {
  const { result } = renderHookWithApollo(
    () => useShoppingListItemDetail('line-gone', LIST),
    { operationMocks: [] },
  );

  expect(result.current.item).toBeNull();
  expect(result.current.notFound).toBe(true);
});
