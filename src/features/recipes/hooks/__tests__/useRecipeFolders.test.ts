import { renderHook } from '@testing-library/react-native';
import { useStore } from '#store';
import { landSaves, savedRow } from '#/test-utils/fixtures/recipeFixtures';
import {
  dropReplicaForSeeds,
  openReplicaForSeeds,
} from '#/test-utils/listRowSeed';
import { useRecipeFolders } from '../useRecipeFolders';

beforeEach(() => {
  openReplicaForSeeds();
});

afterEach(() => {
  dropReplicaForSeeds();
  useStore.setState({ isOnline: true, apiReachable: null });
});

describe('useRecipeFolders', () => {
  it('names each folder the saves sit in once, in order, leaving out none', () => {
    landSaves([
      savedRow({ recipeId: 'recipe-a', folder: 'Weeknight' }),
      savedRow({ recipeId: 'recipe-b', folder: 'holiday' }),
      savedRow({ recipeId: 'recipe-c', folder: 'Weeknight' }),
      savedRow({ recipeId: 'recipe-d', folder: null }),
    ]);

    const { result } = renderHook(() => useRecipeFolders());

    expect(result.current.folders).toEqual(['holiday', 'Weeknight']);
    expect(result.current.unavailable).toBeUndefined();
  });

  it('calls no folders an answer once the account is held', () => {
    landSaves([]);

    const { result } = renderHook(() => useRecipeFolders());

    expect(result.current.folders).toEqual([]);
    expect(result.current.unavailable).toBeUndefined();
  });

  it('says offline while the account is not held, never that there are none', () => {
    useStore.setState({ isOnline: false });

    const { result } = renderHook(() => useRecipeFolders());

    expect(result.current.unavailable?.state).toBe('offline');
  });
});
