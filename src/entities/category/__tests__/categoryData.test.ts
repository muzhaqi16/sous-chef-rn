import { renderHookOnDevice } from '#/test-utils/builders/renderOnDevice';
import { theReference } from '#/test-utils/builders/reference';
import { useCategories } from '../categoryData';

describe('the categories on the device', () => {
  it('reads each category in use, with its type', () => {
    const { result } = renderHookOnDevice(useCategories, {
      seed: [
        theReference({
          categories: [
            { id: 'c-1', name: 'Dairy', type: 'GENERAL', icon: null },
            { id: 'c-2', name: 'Retired', type: 'GENERAL', isActive: false },
          ],
        }),
      ],
    });

    expect(result.current).toEqual([
      { id: 'c-1', name: 'Dairy', type: 'GENERAL', icon: null },
    ]);
  });
});
