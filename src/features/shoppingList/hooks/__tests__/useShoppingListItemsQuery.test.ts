import { renderHookOnDevice } from '#/test-utils/builders/renderOnDevice';
import { aShoppingList } from '#/test-utils/builders/shoppingList';
import { useShoppingListItemsQuery } from '../useShoppingListItemsQuery';

/** Two lists the device holds, the first selected; `show` selects another. */
const renderSwitch = () => {
  const selected: { listId: string | undefined } = { listId: 'list-1' };
  const { result, rerender } = renderHookOnDevice(
    () => useShoppingListItemsQuery(selected.listId),
    {
      seed: [
        aShoppingList({ id: 'list-1', name: 'Old list' }),
        aShoppingList({ id: 'list-2', name: 'New list' }),
      ],
    },
  );
  return {
    result,
    show: (listId: string | undefined) => {
      selected.listId = listId;
      rerender({});
    },
  };
};

describe('useShoppingListItemsQuery — switching lists', () => {
  it("shows the new list's details at once, none of the old one's", () => {
    const { result, show } = renderSwitch();
    expect(result.current.shoppingList?.name).toBe('Old list');

    show('list-2');

    expect(result.current.shoppingList?.name).toBe('New list');
  });

  it('serves nothing of the old list once no list is selected', () => {
    const { result, show } = renderSwitch();
    expect(result.current.shoppingList?.name).toBe('Old list');

    show(undefined);

    expect(result.current.shoppingList).toBeNull();
    expect(result.current.notFound).toBe(false);
  });
});
