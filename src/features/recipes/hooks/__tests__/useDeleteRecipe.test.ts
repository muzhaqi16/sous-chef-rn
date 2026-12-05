import { act } from '@testing-library/react-native';
import { ErrorCode } from '#graphql/generated/schemaTypes';
import {
  recordMock,
  renderHookWithApollo,
  type MockDataFor,
} from '#/test-utils/apolloMockProvider';
import { heldRecipeLines, useHeldRecipe } from '#entities/recipe/heldRecipes';
import { DeleteRecipeDocument } from '#features/recipes/graphql/recipe.generated';
import { useRecipeManagement } from '#features/recipes/screens/useRecipeManagement';
import { useStore } from '#store';
import {
  landRecipes,
  recipeLineRow,
  recipeRow,
} from '#/test-utils/fixtures/recipeFixtures';
import {
  dropReplicaForSeeds,
  openReplicaForSeeds,
} from '#/test-utils/listRowSeed';
import { useDeleteRecipe } from '../useDeleteRecipe';

jest.mock('#hooks/auth/useIsLoggedOut', () => ({
  useIsLoggedOut: () => false,
}));

const removed: MockDataFor<typeof DeleteRecipeDocument> = {
  deleteRecipe: {
    __typename: 'DeleteRecipePayload',
    converged: false,
    recipe: { __typename: 'Recipe', id: 'recipe-1' },
  },
};

/** The delete, beside My Recipes and the recipe's page as they read it. */
const useScreens = () => ({
  ...useDeleteRecipe(),
  mine: useRecipeManagement('').recipes.map(recipe => recipe.id),
  page: useHeldRecipe('recipe-1').standing,
});

beforeEach(() => {
  openReplicaForSeeds();
  useStore.setState({
    user: {
      id: 'author-1',
      email: 'a@example.com',
      emailVerified: true,
      onBoarded: true,
    },
  });
  landRecipes(
    [
      recipeRow({ id: 'recipe-1', name: 'Soup' }),
      recipeRow({ id: 'recipe-2', name: 'Salad' }),
    ],
    [recipeLineRow({ id: 'line-1', name: 'Leek', recipeId: 'recipe-1' })],
  );
});

afterEach(() => {
  dropReplicaForSeeds();
  useStore.setState({ user: null });
});

describe('useDeleteRecipe', () => {
  it('takes the recipe and its lines off everywhere before the server answers', async () => {
    const held = recordMock(DeleteRecipeDocument, {
      data: removed,
      held: true,
    });
    const { result } = renderHookWithApollo(() => useScreens(), {
      operationMocks: [held.mock],
    });
    expect(result.current.mine.sort()).toEqual(['recipe-1', 'recipe-2']);

    let pending: Promise<boolean> | undefined;
    act(() => {
      pending = result.current.deleteRecipe('recipe-1');
    });
    expect(result.current.mine).toEqual(['recipe-2']);
    // Its page reads it as gone, never as one to ask the server for.
    expect(result.current.page).toBe('removed');
    expect(heldRecipeLines('recipe-1')).toEqual([]);

    await act(async () => {
      held.release();
      await pending;
    });
    expect(result.current.mine).toEqual(['recipe-2']);
    expect(heldRecipeLines('recipe-1')).toEqual([]);
  });

  it('puts the recipe and its lines back when refused', async () => {
    const refused = recordMock(DeleteRecipeDocument, {
      data: {
        deleteRecipe: {
          __typename: 'ForbiddenError',
          code: ErrorCode.Forbidden,
          message: 'Not yours',
        },
      },
    });
    const { result } = renderHookWithApollo(() => useScreens(), {
      operationMocks: [refused.mock],
    });

    let deleted: boolean | undefined;
    await act(async () => {
      deleted = await result.current.deleteRecipe('recipe-1');
    });

    expect(deleted).toBe(false);
    expect(result.current.mine.sort()).toEqual(['recipe-1', 'recipe-2']);
    expect(heldRecipeLines('recipe-1').map(line => line.id)).toEqual([
      'line-1',
    ]);
  });

  it('keeps it gone once the delete lands', async () => {
    const landed = recordMock(DeleteRecipeDocument, { data: removed });
    const { result } = renderHookWithApollo(() => useScreens(), {
      operationMocks: [landed.mock],
    });

    let deleted: boolean | undefined;
    await act(async () => {
      deleted = await result.current.deleteRecipe('recipe-1');
    });

    expect(deleted).toBe(true);
    expect(result.current.mine).toEqual(['recipe-2']);
    expect(result.current.page).toBe('removed');
  });
});
