import {
  aPantry,
  aPantryItem,
  aPantryItemBatch,
} from '#/test-utils/builders/pantry';
import { renderHookOnDevice } from '#/test-utils/builders/renderOnDevice';
import {
  usePantryItem,
  usePantryItemBatch,
} from '#entities/pantryItem/pantryItemData';

const useHeld = () => ({
  stack: usePantryItem('i1'),
  batch: usePantryItemBatch('b1'),
});

describe('pantry builders', () => {
  it('land what a test states on the device, the rest as the server has it', () => {
    const { result } = renderHookOnDevice(useHeld, {
      seed: [
        aPantry({
          id: 'p1',
          items: [
            aPantryItem({
              id: 'i1',
              name: 'Rice',
              quantity: 2,
              batches: [
                aPantryItemBatch({
                  id: 'b1',
                  quantity: 1,
                  expiresOn: '2027-01-05',
                }),
              ],
            }),
          ],
        }),
      ],
    });

    expect(result.current.stack).toMatchObject({
      pantryId: 'p1',
      name: 'Rice',
      quantity: 2,
    });
    expect(result.current.batch).toMatchObject({
      pantryItemId: 'i1',
      quantity: 1,
      expiresOn: '2027-01-05',
    });
  });

  it('leave nothing on the device for the next test', () => {
    const { result } = renderHookOnDevice(useHeld);

    expect(result.current).toEqual({ stack: null, batch: null });
  });
});
