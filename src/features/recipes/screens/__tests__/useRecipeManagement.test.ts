import { renderHookWithApollo } from '#/test-utils/apolloMockProvider';
import { landRecipes, recipeRow } from '#/test-utils/fixtures/recipeFixtures';
import {
  dropReplicaForSeeds,
  holdScopes,
  openReplicaForSeeds,
} from '#/test-utils/listRowSeed';
import { SyncScopeKind } from '#graphql/generated/schemaTypes';
import { useStore } from '#store';
import { useRecipeManagement } from '../useRecipeManagement';

jest.mock('#hooks/auth/useIsLoggedOut', () => ({
  useIsLoggedOut: () => false,
}));

const ME = 'author-1';

beforeEach(() => {
  openReplicaForSeeds();
  useStore.setState({
    user: {
      id: ME,
      email: 'a@example.com',
      emailVerified: true,
      onBoarded: true,
    },
    isOnline: true,
    apiReachable: null,
  });
});

afterEach(() => {
  useStore.setState({ user: null, isOnline: true, apiReachable: null });
  dropReplicaForSeeds();
});

const names = (recipes: readonly { name: string }[]) =>
  recipes.map(recipe => recipe.name);

describe('useRecipeManagement', () => {
  it('is loading while the feed has not brought every recipe', () => {
    const { result } = renderHookWithApollo(() => useRecipeManagement(''));

    expect(result.current.loading).toBe(true);
    expect(result.current.hasResult).toBe(false);
  });

  it('offline with nothing held, has no result rather than no recipes', () => {
    useStore.setState({ isOnline: false });
    const { result } = renderHookWithApollo(() => useRecipeManagement(''));

    expect(result.current.loading).toBe(false);
    expect(result.current.hasResult).toBe(false);
  });

  it("lists the person's held recipes and no one else's", () => {
    landRecipes([
      recipeRow({ id: 'r-1', name: 'Pasta' }),
      recipeRow({ id: 'r-2', name: 'Salad' }),
      recipeRow({
        id: 'r-3',
        name: 'Soup',
        createdBy: {
          __typename: 'User',
          id: 'someone-else',
          displayName: 'Bo',
          profile: null,
        },
        createdById: 'someone-else',
      }),
    ]);
    const { result } = renderHookWithApollo(() => useRecipeManagement(''));

    expect(result.current.hasResult).toBe(true);
    expect(names(result.current.recipes)).toEqual(['Pasta', 'Salad']);
  });

  it('holds every recipe it reaches and none of them: empty, not loading', () => {
    holdScopes(SyncScopeKind.Recipe, []);
    const { result } = renderHookWithApollo(() => useRecipeManagement(''));

    expect(result.current.loading).toBe(false);
    expect(result.current.isEmpty).toBe(true);
  });

  it('searches the held recipes on the device', () => {
    landRecipes([
      recipeRow({ id: 'r-1', name: 'Pasta bake' }),
      recipeRow({ id: 'r-2', name: 'Salad', description: 'With pasta' }),
      recipeRow({ id: 'r-3', name: 'Soup' }),
    ]);
    const { result } = renderHookWithApollo(() => useRecipeManagement('pasta'));

    expect(names(result.current.recipes).sort()).toEqual([
      'Pasta bake',
      'Salad',
    ]);
    expect(result.current.isEmpty).toBe(false);
  });
});
