import { act } from '@testing-library/react-native';
import { renderHookOnDevice } from '#/test-utils/builders/renderOnDevice';
import { aListLine, aShoppingList } from '#/test-utils/builders/shoppingList';
import type { PurchaseAmounts } from '#entities/shoppingList/domain/purchase';
import { usePaginatedShoppingItems } from '../usePaginatedShoppingItems';
import { usePurchaseAmountModal } from '../usePurchaseAmountModal';

/** Two litres of milk to buy, estimated at 1.20 a litre. */
const milk = aListLine({
  id: 'line-1',
  name: 'Milk',
  quantity: 2,
  unit: 'L',
  estimate: { amount: 1.2, currencyCode: 'USD' },
});

/** The sheet over the lines the list shows. */
function onList(
  lines = [milk],
  recordPurchase: (
    lineId: string,
    amounts: PurchaseAmounts,
  ) => Promise<boolean> = jest.fn().mockResolvedValue(true),
) {
  return renderHookOnDevice(
    () => {
      const { state } = usePaginatedShoppingItems({ listId: 'list-1' });
      return usePurchaseAmountModal({
        items: state.unpurchased.items,
        recordPurchase,
      });
    },
    { seed: [aShoppingList({ id: 'list-1', lines })] },
  ).result;
}

describe('usePurchaseAmountModal', () => {
  it('opens on a line, filled from it', () => {
    const sheet = onList();
    expect(sheet.current.visible).toBe(false);

    act(() => {
      sheet.current.openForItem('line-1');
    });

    expect(sheet.current.visible).toBe(true);
    expect(sheet.current.selectedItem).toEqual({
      id: 'line-1',
      itemName: 'Milk',
      requestedQuantity: 2,
      unitName: 'L',
      estimatedPrice: 1.2,
    });
  });

  it('opens on no line the list does not show', () => {
    const sheet = onList();

    act(() => {
      sheet.current.openForItem('line-9');
    });

    expect(sheet.current.visible).toBe(false);
    expect(sheet.current.selectedItem).toBeNull();
  });

  it('records the amount and the price of one from the total paid, then closes', async () => {
    const recordPurchase = jest.fn().mockResolvedValue(true);
    const sheet = onList([milk], recordPurchase);

    act(() => {
      sheet.current.openForItem('line-1');
    });
    await act(async () => {
      // 3 for 7.50 in all: the API stores 2.50 for one.
      await sheet.current.confirm(3, 7.5, null);
    });

    expect(recordPurchase).toHaveBeenCalledWith('line-1', {
      purchasedQuantity: 3,
      purchasedPrice: 2.5,
      picked: null,
    });
    expect(sheet.current.visible).toBe(false);
    expect(sheet.current.isLoading).toBe(false);
  });

  it('stays open on the line when the purchase is refused', async () => {
    const sheet = onList([milk], jest.fn().mockResolvedValue(false));

    act(() => {
      sheet.current.openForItem('line-1');
    });
    await act(async () => {
      await sheet.current.confirm(3, 7.5, null);
    });

    expect(sheet.current.selectedItem?.id).toBe('line-1');
    expect(sheet.current.visible).toBe(true);
    expect(sheet.current.isLoading).toBe(false);
  });

  it('closes without recording when skipped', () => {
    const recordPurchase = jest.fn();
    const sheet = onList([milk], recordPurchase);

    act(() => {
      sheet.current.openForItem('line-1');
    });
    act(() => {
      sheet.current.close();
    });

    expect(sheet.current.visible).toBe(false);
    expect(sheet.current.selectedItem).toBeNull();
    expect(recordPurchase).not.toHaveBeenCalled();
  });

  it('names a line with no name an item', () => {
    const sheet = onList([aListLine({ id: 'line-1', name: '' })]);

    act(() => {
      sheet.current.openForItem('line-1');
    });

    expect(sheet.current.selectedItem?.itemName).toBe('Item');
  });
});
