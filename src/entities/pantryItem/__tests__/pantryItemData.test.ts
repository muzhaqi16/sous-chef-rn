import { renderHook } from '@testing-library/react-native';
import {
  aPantry,
  aPantryItem,
  aPantryItemBatch,
} from '#/test-utils/builders/pantry';
import { seedDevice } from '#/test-utils/builders/seed';
import { usePantryItem, usePantryItemBatch } from '../pantryItemData';

describe('pantry item data', () => {
  it('reads an item and its batch the device holds', () => {
    seedDevice(
      aPantry({
        id: 'p1',
        items: [
          aPantryItem({
            id: 'i1',
            name: 'Rice',
            quantity: 2,
            batches: [aPantryItemBatch({ id: 'b1', isOpened: true })],
          }),
        ],
      }),
    );

    const item = renderHook(() => usePantryItem('i1')).result.current;
    const batch = renderHook(() => usePantryItemBatch('b1')).result.current;

    expect(item).toMatchObject({ id: 'i1', itemName: 'Rice', quantity: 2 });
    expect(batch).toMatchObject({
      id: 'b1',
      pantryItemId: 'i1',
      isOpened: true,
      status: 'ACTIVE',
    });
  });

  it('reads nothing for an id the device does not hold', () => {
    seedDevice();

    expect(renderHook(() => usePantryItem('i9')).result.current).toBeNull();
    expect(
      renderHook(() => usePantryItemBatch(null)).result.current,
    ).toBeNull();
  });
});
