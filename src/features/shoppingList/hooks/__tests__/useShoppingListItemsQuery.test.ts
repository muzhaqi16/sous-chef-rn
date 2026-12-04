import { renderHookWithApollo } from '#/test-utils/apolloMockProvider';
import {
  holdListsInReplica,
  landLists,
} from '#/test-utils/fixtures/shoppingListFixtures';
import { useShoppingListItemsQuery } from '../useShoppingListItemsQuery';

holdListsInReplica();

/** Two lists the device holds, the first selected. */
const renderSwitch = () => {
  landLists([
    { __typename: 'ShoppingList', id: 'list-1', name: 'Old list' },
    { __typename: 'ShoppingList', id: 'list-2', name: 'New list' },
  ]);
  const initialProps: { listId: string | undefined } = { listId: 'list-1' };
  return renderHookWithApollo(
    ({ listId }: { listId: string | undefined }) =>
      useShoppingListItemsQuery(listId),
    { operationMocks: [], initialProps },
  );
};

describe('useShoppingListItemsQuery — switching lists', () => {
  it("shows the new list's details at once, none of the old one's", () => {
    const { result, rerender } = renderSwitch();
    expect(result.current.shoppingList?.name).toBe('Old list');

    rerender({ listId: 'list-2' });

    expect(result.current.shoppingList?.name).toBe('New list');
  });

  it('serves nothing of the old list once no list is selected', () => {
    const { result, rerender } = renderSwitch();
    expect(result.current.shoppingList?.name).toBe('Old list');

    rerender({ listId: undefined });

    expect(result.current.shoppingList).toBeNull();
    expect(result.current.notFound).toBe(false);
  });
});
