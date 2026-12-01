import type { TypedDocumentNode } from '@apollo/client';
import { renderHookWithApollo } from '#/test-utils/apolloMockProvider';
import { resetSessionScopedStores } from '#store/sessionScopedStores';
import { StoreDepartment } from '#graphql/generated/schemaTypes';
import { SortableItem_ItemFragmentDoc } from '#features/shoppingList/components/SortableShoppingList/SortableItem.generated';
import { UseMoveToAisleModal_ItemFragmentDoc } from '#features/shoppingList/hooks/useMoveToAisleModal.generated';
import { UsePurchaseAmountModal_ItemFragmentDoc } from '#features/shoppingList/hooks/usePurchaseAmountModal.generated';
import { UseQuantityEditModal_ItemFragmentDoc } from '#features/shoppingList/hooks/useQuantityEditModal.generated';
import { endReplicaProcess, openReplica } from '#replica/localReplica';
import { heldReplicaWrites } from '#replica/heldReplica';
import { REPLICA_SCOPES } from '#apollo/feed/feedRegistry';
import { ROW_MUTATORS } from '#apollo/pendingWrites/localWriteRegistry';
import { useLineFragment } from '../useRowFragment';

/**
 * With `localReplica` on, a line's cell and sheets read their fragments from
 * the row store: each gets the fields its own fragment selects.
 */

const LINE = {
  __typename: 'ShoppingListItem',
  id: 'line-1',
  version: 3,
  itemName: 'Milk',
  quantity: 2,
  quantityInput: '2',
  category: 'Dairy',
  unitName: 'gal',
  storeDepartment: StoreDepartment.DairyEggs,
  storeDepartmentOverride: null,
  shoppingList: { __typename: 'ShoppingList', id: 'list-1' },
  purchaseInfo: {
    __typename: 'ShoppingListItemPurchaseInfo',
    isPurchased: false,
    movedToPantryAt: null,
  },
  item: { __typename: 'Item', id: 'item-milk', imageUrl: null, images: [] },
  priceEstimate: { __typename: 'PriceEstimate', estimated: null },
};

beforeEach(() => {
  openReplica(REPLICA_SCOPES, ROW_MUTATORS);
  heldReplicaWrites()?.applyServer({
    rows: [{ table: 'shopping_list_item', row: LINE }],
  });
});

afterEach(() => {
  resetSessionScopedStores();
  endReplicaProcess();
});

it.each<[string, TypedDocumentNode<{ id: string }>]>([
  ['SortableItem_item', SortableItem_ItemFragmentDoc],
  ['useMoveToAisleModal_item', UseMoveToAisleModal_ItemFragmentDoc],
  ['usePurchaseAmountModal_item', UsePurchaseAmountModal_ItemFragmentDoc],
  ['useQuantityEditModal_item', UseQuantityEditModal_ItemFragmentDoc],
])('reads %s from the row store', (fragmentName, fragment) => {
  const { result } = renderHookWithApollo(
    () => useLineFragment({ fragment, fragmentName, id: 'line-1' }),
    { operationMocks: [] },
  );

  expect(result.current.complete).toBe(true);
  expect(result.current.data).toMatchObject({
    __typename: 'ShoppingListItem',
    id: 'line-1',
  });
});

it('gives the fields a cell shows', () => {
  const { result } = renderHookWithApollo(
    () =>
      useLineFragment({
        fragment: SortableItem_ItemFragmentDoc,
        fragmentName: 'SortableItem_item',
        id: 'line-1',
      }),
    { operationMocks: [] },
  );

  expect(result.current.data).toMatchObject({
    itemName: 'Milk',
    quantity: 2,
    purchaseInfo: { isPurchased: false },
    item: { id: 'item-milk' },
  });
});

it('reads a line the store does not hold as incomplete', () => {
  const { result } = renderHookWithApollo(
    () =>
      useLineFragment({
        fragment: SortableItem_ItemFragmentDoc,
        fragmentName: 'SortableItem_item',
        id: 'line-9',
      }),
    { operationMocks: [] },
  );

  expect(result.current.complete).toBe(false);
});

it('reads a line lacking a field the fragment needs as incomplete', () => {
  const { storeDepartment: _department, ...lacking } = LINE;
  heldReplicaWrites()?.applyServer({
    rows: [{ table: 'shopping_list_item', row: { ...lacking, id: 'line-2' } }],
  });

  const { result } = renderHookWithApollo(
    () =>
      useLineFragment({
        fragment: UseMoveToAisleModal_ItemFragmentDoc,
        fragmentName: 'useMoveToAisleModal_item',
        id: 'line-2',
      }),
    { operationMocks: [] },
  );

  expect(result.current.complete).toBe(false);
  expect(result.current.dataState).toBe('partial');
});
