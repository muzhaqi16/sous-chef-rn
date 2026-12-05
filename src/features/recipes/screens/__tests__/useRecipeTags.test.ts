import { renderHook } from '@testing-library/react-native';
import { landSaves, savedRow } from '#/test-utils/fixtures/recipeFixtures';
import {
  dropReplicaForSeeds,
  openReplicaForSeeds,
} from '#/test-utils/listRowSeed';
import { useRecipeTags } from '../useRecipeTags';

beforeEach(() => {
  openReplicaForSeeds();
});

afterEach(() => {
  dropReplicaForSeeds();
});

describe('useRecipeTags', () => {
  it('names each tag on the saves once, sorted case-insensitively', () => {
    landSaves([
      savedRow({ recipeId: 'recipe-a', tags: ['Italian', 'Quick'] }),
      savedRow({ recipeId: 'recipe-b', tags: ['italian', 'Quick'] }),
      savedRow({ recipeId: 'recipe-c', tags: ['Vegetarian'] }),
    ]);

    const { result } = renderHook(() => useRecipeTags());

    expect(result.current.tags).toEqual([
      'Italian',
      'italian',
      'Quick',
      'Vegetarian',
    ]);
  });

  it('has none while nothing saved carries one', () => {
    landSaves([savedRow({ recipeId: 'recipe-a' })]);

    const { result } = renderHook(() => useRecipeTags());

    expect(result.current.tags).toEqual([]);
  });
});
