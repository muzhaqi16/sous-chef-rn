import { act } from '@testing-library/react-native';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { seedDevice } from '#/test-utils/builders/seed';
import { aListLine, aShoppingList } from '#/test-utils/builders/shoppingList';
import { UpdateShoppingListItemDocument } from '#features/shoppingList/graphql/shoppingList.generated';
import { useQuantityEditModal } from '../useQuantityEditModal';

/** Milk on list-1, as the server holds it at `version`. */
const milk = (version: number, quantity = 2) =>
  aShoppingList({
    id: 'list-1',
    lines: [aListLine({ id: 'line-1', name: 'Milk', quantity, version })],
  });

/** The quantity sheet, opened on the line. */
function openSheet(server: EdgeServer) {
  const { result } = renderHookOnDevice(() => useQuantityEditModal(), {
    seed: [milk(3)],
    link: server.link,
  });
  act(() => {
    result.current.openForItem('line-1');
  });
  return result;
}

/** A figure in the line's own unit, pieces. */
const PIECES = (value: string) => ({ value, unit: { id: 'unit-pc' } });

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
          quantity: { value: '4', unit: { id: 'unit-pc' } },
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
          quantity: { value: 4, unitId: 'unit-pc', unit: { id: 'unit-pc' } },
          unitLabel: null,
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
      { input: expect.objectContaining({ quantity: PIECES('4'), version: 3 }) },
      { input: expect.objectContaining({ quantity: PIECES('5'), version: 4 }) },
    ]);
  });
});
