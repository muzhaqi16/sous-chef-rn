import { act } from '@testing-library/react-native';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { aShoppingList } from '#/test-utils/builders/shoppingList';
import { useAddPantryItemToShoppingList } from '#features/pantry/hooks/useAddPantryItemToShoppingList';
import { AddItemToShoppingListDocument } from '#features/shoppingList/graphql/shoppingList.generated';

const CATALOG_ITEM_ID = 'catalog-tomatoes';

describe('useAddPantryItemToShoppingList', () => {
  // `item` is a oneOf reference the server resolves as a CATALOG item, so a
  // pantry stack's id there is refused on every attempt.
  it('sends the id it is given as a catalog item reference, apart from the row id', async () => {
    const server = new EdgeServer();
    const { result } = renderHookOnDevice(
      () => useAddPantryItemToShoppingList(),
      { seed: [aShoppingList({ id: 'list-1' })], link: server.link },
    );

    act(() => {
      void result.current.addToList('list-1', CATALOG_ITEM_ID, {
        itemName: 'tomatoes',
      });
    });
    await server.receives(AddItemToShoppingListDocument);

    const [sent] = server.requestsFor(AddItemToShoppingListDocument);
    expect(sent).toMatchObject({
      input: {
        shoppingListId: 'list-1',
        items: [{ item: { itemId: CATALOG_ITEM_ID } }],
      },
    });
    expect(sent).not.toMatchObject({
      input: { items: [{ id: CATALOG_ITEM_ID }] },
    });
  });
});
