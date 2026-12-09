import { anAccount } from '#/test-utils/builders/account';
import { theSaves } from '#/test-utils/builders/recipe';
import { renderHookOnDevice } from '#/test-utils/builders/renderOnDevice';
import { useRecipeTags } from '../useRecipeTags';

describe('useRecipeTags', () => {
  it('names each tag on the saves once, sorted case-insensitively', () => {
    const { result } = renderHookOnDevice(() => useRecipeTags(), {
      seed: [
        anAccount({ id: 'user-1' }),
        theSaves(
          { recipeId: 'recipe-a', tags: ['Italian', 'Quick'] },
          { recipeId: 'recipe-b', tags: ['italian', 'Quick'] },
          { recipeId: 'recipe-c', tags: ['Vegetarian'] },
        ),
      ],
    });

    expect(result.current.tags).toEqual([
      'Italian',
      'italian',
      'Quick',
      'Vegetarian',
    ]);
  });

  it('has none while nothing saved carries one', () => {
    const { result } = renderHookOnDevice(() => useRecipeTags(), {
      seed: [anAccount({ id: 'user-1' }), theSaves({ recipeId: 'recipe-a' })],
    });

    expect(result.current.tags).toEqual([]);
  });
});
