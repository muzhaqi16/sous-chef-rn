import { act } from '@testing-library/react-native';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { seedDevice } from '#/test-utils/builders/seed';
import { aListLine, aShoppingList } from '#/test-utils/builders/shoppingList';
import { UpdateShoppingListItemDocument } from '#features/shoppingList/graphql/shoppingList.generated';
import { usePaginatedShoppingItems } from '../usePaginatedShoppingItems';
import { useQuantityEditModal } from '../useQuantityEditModal';

/** Milk on list-1, as the server holds it at `version`. */
const milk = (version: number, quantity = 2) =>
  aShoppingList({
    id: 'list-1',
    lines: [aListLine({ id: 'line-1', name: 'Milk', quantity, version })],
  });

/** The quantity sheet over the list's lines as the screen reads them. */
function openSheet(server: EdgeServer) {
  const { result } = renderHookOnDevice(
    () => {
      const { state } = usePaginatedShoppingItems({ listId: 'list-1' });
      return useQuantityEditModal({
        items: [...state.unpurchased.items, ...state.purchased.items],
      });
    },
    { seed: [milk(3)], link: server.link },
  );
  act(() => {
    result.current.openForItem('line-1');
  });
  return result;
}

describe('the version a quantity is saved at', () => {
  it('is the one an edit made on another device brought, while the sheet was open', async () => {
    const server = new EdgeServer();
    const sheet = openSheet(server);

    act(() => {
      seedDevice(milk(5, 3));
    });
    expect(sheet.current.selectedItem?.quantity).toBe(3);

    act(() => {
      void sheet.current.save('4', null);
    });
    await server.receives(UpdateShoppingListItemDocument);

    expect(server.requestsFor(UpdateShoppingListItemDocument)).toEqual([
      {
        input: expect.objectContaining({
          id: 'line-1',
          quantity: '4',
          version: 5,
        }),
      },
    ]);
  });

  it("is the one the last save's answer returned", async () => {
    const server = new EdgeServer().answers(UpdateShoppingListItemDocument, {
      updateShoppingListItem: {
        __typename: 'UpdateShoppingListItemPayload',
        converged: false,
        shoppingListItem: {
          id: 'line-1',
          version: 4,
          shoppingList: { id: 'list-1' },
          purchaseInfo: { isPurchased: false },
          unit: null,
          unitName: null,
          amount: null,
        },
        shoppingList: { id: 'list-1' },
      },
    });
    const sheet = openSheet(server);

    await act(async () => {
      await sheet.current.save('4', null);
    });
    act(() => {
      sheet.current.openForItem('line-1');
    });
    await act(async () => {
      await sheet.current.save('5', null);
    });

    expect(server.requestsFor(UpdateShoppingListItemDocument)).toEqual([
      { input: expect.objectContaining({ quantity: '4', version: 3 }) },
      { input: expect.objectContaining({ quantity: '5', version: 4 }) },
    ]);
  });
});
