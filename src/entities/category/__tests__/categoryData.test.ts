import { renderHookOnDevice } from '#/test-utils/builders/renderOnDevice';
import { theReference } from '#/test-utils/builders/reference';
import { useCategories } from '../categoryData';

describe('the categories on the device', () => {
  it('reads a category with its type', () => {
    const { result } = renderHookOnDevice(useCategories, {
      seed: [
        theReference({
          categories: [
            { id: 'c-1', name: 'Dairy', type: 'GENERAL', icon: null },
          ],
        }),
      ],
    });

    expect(result.current).toEqual([
      { id: 'c-1', name: 'Dairy', type: 'GENERAL', icon: null },
    ]);
  });
});
