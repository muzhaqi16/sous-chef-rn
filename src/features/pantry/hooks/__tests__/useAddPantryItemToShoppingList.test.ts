import { act } from '@testing-library/react-native';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { theKitchenUnits } from '#/test-utils/builders/reference';
import { aShoppingList } from '#/test-utils/builders/shoppingList';
import {
  useAddPantryItemToShoppingList,
  type StackToRestock,
} from '#features/pantry/hooks/useAddPantryItemToShoppingList';
import { usePaginatedShoppingItems } from '#features/shoppingList/hooks/usePaginatedShoppingItems';
import { AddItemToShoppingListDocument } from '#features/shoppingList/graphql/shoppingList.generated';

/** Paprika kept in grams, with no level set. */
const paprika: StackToRestock = {
  itemId: 'catalog-paprika',
  name: 'Paprika',
  unitId: 'unit-g',
  unit: {
    id: 'unit-g',
    name: 'gram',
    symbol: 'g',
    type: 'WEIGHT',
    isDisplayedAsFraction: false,
    commonFractions: null,
    isContainer: false,
  },
  heldQuantity: 40,
  minQuantity: null,
  restockQuantity: null,
};

describe('useAddPantryItemToShoppingList', () => {
  it.each([
    {
      stack: 'short of its restock level by that much',
      levels: { restockQuantity: 290 },
      sent: { quantity: { value: 250, unit: { id: 'unit-g' } } },
      unitLabel: 'g',
    },
    {
      stack: 'with no level by its name alone',
      levels: {},
      sent: {},
      unitLabel: null,
    },
  ])('lists a stack $stack', async ({ levels, sent, unitLabel }) => {
    const server = new EdgeServer();
    const { result } = renderHookOnDevice(
      () => ({
        ...useAddPantryItemToShoppingList(),
        toBuy: usePaginatedShoppingItems({ listId: 'list-1' }).state.unpurchased
          .items,
      }),
      {
        seed: [aShoppingList({ id: 'list-1' }), theKitchenUnits()],
        link: server.link,
      },
    );

    act(() => {
      void result.current.addToList('list-1', { ...paprika, ...levels });
    });
    await server.receives(AddItemToShoppingListDocument);

    expect(server.requestsFor(AddItemToShoppingListDocument)).toEqual([
      {
        input: {
          shoppingListId: 'list-1',
          items: [
            {
              id: expect.any(String),
              item: { itemId: 'catalog-paprika' },
              ...sent,
            },
          ],
        },
      },
    ]);
    expect(result.current.toBuy).toMatchObject([
      { itemName: 'Paprika', unitLabel },
    ]);
  });
});
