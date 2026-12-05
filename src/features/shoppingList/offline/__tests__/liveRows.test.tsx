import { act, renderHook } from '@testing-library/react-native';
import { operationNameOf } from '#apollo/utils/documentOperation';
import { resetSessionScopedStores } from '#store/sessionScopedStores';
import { UpdateShoppingListItemDocument } from '#features/shoppingList/graphql/shoppingList.generated';
import { keptReadsOf } from '#replica/useLiveRows';
import { endReplicaProcess, openReplica } from '#replica/localReplica';
import { heldReplica, heldReplicaWrites } from '#replica/heldReplica';
import { REPLICA_SCOPES } from '#apollo/feed/feedRegistry';
import { ROW_MUTATORS } from '#apollo/pendingWrites/localWriteRegistry';
import { useListLine } from '../useListLine';
import { useRowListLines } from '../useRowListLines';
import { SHOPPING_LIST_ITEM_DEFAULTS } from '#entities/shoppingList/listRows.generated';

/**
 * A line's cell renders again only when its own row changed; the list, which
 * keeps the shape Apollo's read returns, renders again on any change to it.
 */

const LIST = 'list-1';

const line = (id: string, itemName: string, sortOrder: string) => ({
  table: 'shopping_list_item',
  row: {
    ...SHOPPING_LIST_ITEM_DEFAULTS.fields,
    __typename: 'ShoppingListItem',
    id,
    version: 1,
    itemName,
    sortOrder,
    shoppingList: { __typename: 'ShoppingList', id: LIST },
    purchaseInfo: {
      __typename: 'ShoppingListItemPurchaseInfo',
      isPurchased: false,
      movedToPantryAt: null,
    },
  },
});

beforeEach(() => {
  openReplica(REPLICA_SCOPES, ROW_MUTATORS);
  heldReplicaWrites()?.applyServer({
    rows: [
      {
        table: 'shopping_list',
        row: {
          __typename: 'ShoppingList',
          id: LIST,
          version: 1,
          totalItems: 3,
        },
      },
      line('a', 'Milk', 'a1'),
      line('b', 'Eggs', 'a2'),
      line('c', 'Bread', 'a3'),
    ],
  });
});

afterEach(() => {
  resetSessionScopedStores();
  endReplicaProcess();
});

it('renders the ticked line again, and no other line', () => {
  const renders = { a: 0, b: 0, c: 0, list: 0 };
  const cell = (id: 'a' | 'b' | 'c') =>
    renderHook(() => {
      renders[id] += 1;
      return useListLine(id);
    });
  const cells = { a: cell('a'), b: cell('b'), c: cell('c') };
  const list = renderHook(() => {
    renders.list += 1;
    return useRowListLines(LIST);
  });
  const before = { ...renders };
  expect(
    list.result.current.state.unpurchased.items.map(node => node.id),
  ).toEqual(['a', 'b', 'c']);

  act(() => {
    heldReplicaWrites()?.begin({
      id: 'tick-b',
      operationName: operationNameOf(UpdateShoppingListItemDocument),
      document: UpdateShoppingListItemDocument,
      variables: { input: { id: 'b', version: 1 } },
      inputs: {
        purchase: { listId: LIST, isPurchased: true, now: '2026-11-29' },
      },
    });
  });

  expect(cells.b.result.current).toMatchObject({ isPurchased: true });
  expect(renders.b).toBe(before.b + 1);
  expect(renders.a).toBe(before.a);
  expect(renders.c).toBe(before.c);
  expect(renders.list).toBe(before.list + 1);
  expect(
    list.result.current.state.purchased.items.map(node => node.id),
  ).toEqual(['b']);
});

it('keeps the untouched lines, and the tab an answer leaves alone', () => {
  const list = renderHook(() => useRowListLines(LIST));
  const [a, , c] = list.result.current.state.unpurchased.items;

  act(() => {
    heldReplicaWrites()?.begin({
      id: 'tick-b',
      operationName: operationNameOf(UpdateShoppingListItemDocument),
      document: UpdateShoppingListItemDocument,
      variables: { input: { id: 'b', version: 1 } },
      inputs: {
        purchase: { listId: LIST, isPurchased: true, now: '2026-11-29' },
      },
    });
  });

  const toBuy = list.result.current.state.unpurchased.items;
  expect(toBuy).toEqual([a, c]);
  expect(toBuy[0]).toBe(a);
  expect(toBuy[1]).toBe(c);

  act(() => {
    heldReplicaWrites()?.applyServer({
      rows: [
        {
          table: 'shopping_list_item',
          row: {
            ...line('b', 'Eggs', 'a2').row,
            version: 2,
            purchaseInfo: {
              __typename: 'ShoppingListItemPurchaseInfo',
              isPurchased: true,
              movedToPantryAt: null,
            },
          },
        },
      ],
    });
  });

  expect(list.result.current.state.unpurchased.items).toBe(toBuy);
});

it('keeps a read while a reader of it is mounted, and none after the last', () => {
  const store = heldReplica();
  const kept = () => (store ? keptReadsOf(store) : -1);
  const list = renderHook(() => useRowListLines(LIST));
  const first = renderHook(() => useListLine('a'));
  const second = renderHook(() => useListLine('a'));
  // The list's two tabs and whether it is held, and the one line.
  expect(kept()).toBe(4);

  first.unmount();
  expect(kept()).toBe(4);

  second.unmount();
  list.unmount();
  expect(kept()).toBe(0);
});
