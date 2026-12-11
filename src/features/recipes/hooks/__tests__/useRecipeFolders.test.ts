import { anAccount } from '#/test-utils/builders/account';
import { theSaves } from '#/test-utils/builders/recipe';
import { renderHookOnDevice } from '#/test-utils/builders/renderOnDevice';
import { recordApiReachability } from '#store/networkAccessors';
import { useRecipeFolders } from '../useRecipeFolders';

afterEach(() => {
  recordApiReachability(null);
});

describe('useRecipeFolders', () => {
  it('names each folder the saves sit in once, in order, leaving out none', () => {
    const { result } = renderHookOnDevice(() => useRecipeFolders(), {
      seed: [
        anAccount({ id: 'user-1' }),
        theSaves(
          { recipeId: 'recipe-a', folder: 'Weeknight' },
          { recipeId: 'recipe-b', folder: 'holiday' },
          { recipeId: 'recipe-c', folder: 'Weeknight' },
          { recipeId: 'recipe-d', folder: null },
        ),
      ],
    });

    expect(result.current.folders).toEqual(['holiday', 'Weeknight']);
    expect(result.current.unavailable).toBeUndefined();
  });

  it('calls no folders an answer once the account is held', () => {
    const { result } = renderHookOnDevice(() => useRecipeFolders(), {
      seed: [anAccount({ id: 'user-1' }), theSaves()],
    });

    expect(result.current.folders).toEqual([]);
    expect(result.current.unavailable).toBeUndefined();
  });

  it('says offline while the account is not held, never that there are none', () => {
    recordApiReachability(false);

    const { result } = renderHookOnDevice(() => useRecipeFolders());

    expect(result.current.folders).toEqual([]);
    expect(result.current.unavailable?.state).toBe('offline');
  });
});
