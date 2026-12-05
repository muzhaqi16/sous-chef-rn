import { toastService } from '#services/toastService';
import { act } from '@testing-library/react-native';
import { ErrorCode } from '#graphql/generated/schemaTypes';
import {
  recordMock,
  renderHookWithApollo,
  type MockedResponse,
} from '#/test-utils/apolloMockProvider';
import { drainTimers } from '#/test-utils/drainTimers';
import {
  landRecipes,
  landSaves,
  recipeRow,
  savedRow,
} from '#/test-utils/fixtures/recipeFixtures';
import {
  dropReplicaForSeeds,
  openReplicaForSeeds,
} from '#/test-utils/listRowSeed';
import { AddRecipeToFavoritesDocument } from '#features/recipes/graphql/recipe.generated';
import { useSavedRecipes } from '#features/recipes/screens/useSavedRecipes';
import { useSaveOf } from '#entities/recipe/heldRecipes';
import type { RecipeRow } from '#entities/recipe/recipeRows.generated';
import { useStore } from '#store';
import { useRecipeFavoriteState } from '../useRecipeFavoriteState';

const mockToastSuccess = jest.mocked(toastService.success);
const mockToastError = jest.mocked(toastService.error);

// The SavedRecipe's permanent id is client-minted; a known one lets the
// assertions name it.
const SAVED_RECIPE_ID = 'client-saved-1';
const SERVER_SAVED_ID = 'server-saved-2';
jest.mock('#utils/generateEntityId', () => ({
  generateEntityId: jest.fn(() => 'client-saved-1'),
}));

const SOUP = recipeRow({ id: 'backend-1', name: 'Soup', servings: 2 });

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  openReplicaForSeeds();
  useStore.setState({
    user: {
      id: 'user-1',
      email: 'cook@example.com',
      emailVerified: true,
      onBoarded: true,
    },
  });
  landSaves([]);
});

afterEach(() => {
  dropReplicaForSeeds();
  useStore.setState({ user: null, isOnline: true, apiReachable: null });
  jest.useRealTimers();
});

/** The recipe's page and the Saved list, as they read the device. */
function renderFavorite(
  open: RecipeRow | undefined,
  {
    operationMocks = [],
    onSaved = jest.fn(),
  }: { operationMocks?: MockedResponse[]; onSaved?: () => void } = {},
) {
  return renderHookWithApollo(
    () => ({
      ...useRecipeFavoriteState({
        recipe: open,
        savedDetails: useSaveOf(open?.id ?? null),
        onSaved,
      }),
      saved: useSavedRecipes().saves,
    }),
    { operationMocks },
  );
}

/**
 * `queued` resolves the field as null (offline, API down), `created` echoes the
 * client-minted id, `converged` answers with the save the person already had,
 * `rejected` is a refusal.
 */
const favoriteMock = (
  outcome: 'queued' | 'created' | 'converged' | 'rejected',
) =>
  recordMock(AddRecipeToFavoritesDocument, {
    data: {
      addRecipeToFavorites:
        outcome === 'queued'
          ? null
          : outcome === 'rejected'
          ? {
              __typename: 'ValidationError',
              code: ErrorCode.ValidationFailed,
              message: 'bad',
              issues: [{ path: 'recipeId' }],
            }
          : {
              __typename: 'AddRecipeToFavoritesPayload',
              savedRecipe: {
                ...savedRow({
                  id:
                    outcome === 'converged' ? SERVER_SAVED_ID : SAVED_RECIPE_ID,
                  recipeId: 'backend-1',
                }),
              },
            },
    },
  });

/** Every save that fires ends in a toast, which marks it settled. */
async function save(
  result: { current: ReturnType<typeof useRecipeFavoriteState> },
  ...args: Parameters<
    ReturnType<typeof useRecipeFavoriteState>['handleSaveRecipe']
  >
) {
  act(() => {
    result.current.handleSaveRecipe(...args);
  });
  await drainTimers();
  expect(
    mockToastSuccess.mock.calls.length + mockToastError.mock.calls.length,
  ).toBe(1);
  await drainTimers();
  expect(result.current.saving).toBe(false);
}

describe('useRecipeFavoriteState', () => {
  describe('isSaved', () => {
    it('is true for a recipe the person saved', () => {
      landSaves([savedRow({ recipeId: 'backend-1' })]);
      const { result } = renderFavorite(SOUP);
      expect(result.current.isSaved).toBe(true);
    });

    it('is false for a recipe the person has not saved', () => {
      landSaves([savedRow({ recipeId: 'other-recipe' })]);
      const { result } = renderFavorite(SOUP);
      expect(result.current.isSaved).toBe(false);
    });

    it('is false while there is no recipe yet', () => {
      const { result } = renderFavorite(undefined);
      expect(result.current.isSaved).toBe(false);
    });
  });

  describe('handleSaveRecipe', () => {
    it('does nothing while there is no recipe to save', () => {
      const favorite = recordMock(AddRecipeToFavoritesDocument);
      const onSaved = jest.fn();
      const { result } = renderFavorite(undefined, {
        operationMocks: [favorite.mock],
        onSaved,
      });

      act(() => {
        result.current.handleSaveRecipe('Dinner');
      });

      expect(favorite.fired).toHaveLength(0);
      expect(result.current.saving).toBe(false);
      expect(onSaved).not.toHaveBeenCalled();
    });

    it('favorites the recipe by its id with the chosen folder, tags and notes', async () => {
      const favorite = favoriteMock('queued');
      const { result } = renderFavorite(SOUP, {
        operationMocks: [favorite.mock],
      });

      await save(result, 'Dinner', ['quick'], 'tasty');

      expect(favorite.fired).toEqual([
        {
          input: {
            id: SAVED_RECIPE_ID,
            recipeId: 'backend-1',
            folder: 'Dinner',
            tags: ['quick'],
            notes: 'tasty',
          },
        },
      ]);
    });

    it('leaves out an empty folder, tags and blank notes', async () => {
      const favorite = favoriteMock('queued');
      const { result } = renderFavorite(SOUP, {
        operationMocks: [favorite.mock],
      });

      await save(result, null, [], ' ');

      expect(favorite.fired).toEqual([
        { input: { id: SAVED_RECIPE_ID, recipeId: 'backend-1' } },
      ]);
    });
  });

  describe('a save on the device', () => {
    it('shows at once offline, in Saved and as saved on the recipe', async () => {
      landRecipes([SOUP]);
      const onSaved = jest.fn();
      const { result } = renderFavorite(SOUP, {
        operationMocks: [favoriteMock('queued').mock],
        onSaved,
      });

      await save(result, 'Dinner', ['quick']);

      expect(result.current.isSaved).toBe(true);
      expect(result.current.saved).toEqual([
        expect.objectContaining({
          id: SAVED_RECIPE_ID,
          folder: 'Dinner',
          tags: ['quick'],
          recipe: expect.objectContaining({ id: 'backend-1', name: 'Soup' }),
        }),
      ]);
      // Queued is not a failure: the save reports itself done.
      expect(onSaved).toHaveBeenCalledTimes(1);
      expect(mockToastSuccess).toHaveBeenCalledTimes(1);
    });

    it('lists a save of a recipe the device does not hold from its card', async () => {
      const { result } = renderFavorite(SOUP, {
        operationMocks: [favoriteMock('queued').mock],
      });

      await save(result);

      expect(result.current.saved.map(saved => saved.recipe)).toEqual([
        expect.objectContaining({ id: 'backend-1', name: 'Soup', servings: 2 }),
      ]);
    });

    it('takes the save back when the server refuses', async () => {
      const onSaved = jest.fn();
      const { result } = renderFavorite(SOUP, {
        operationMocks: [favoriteMock('rejected').mock],
        onSaved,
      });

      await save(result);

      expect(result.current.isSaved).toBe(false);
      expect(result.current.saved).toEqual([]);
      expect(onSaved).not.toHaveBeenCalled();
      expect(mockToastError).toHaveBeenCalledTimes(1);
      expect(mockToastSuccess).not.toHaveBeenCalled();
    });

    it('keeps one save when the server echoes the minted id', async () => {
      const { result } = renderFavorite(SOUP, {
        operationMocks: [favoriteMock('created').mock],
      });

      await save(result);

      expect(result.current.saved.map(saved => saved.id)).toEqual([
        SAVED_RECIPE_ID,
      ]);
    });

    it('shows the save the server converged on, once', async () => {
      const { result } = renderFavorite(SOUP, {
        operationMocks: [favoriteMock('converged').mock],
      });

      await save(result);

      expect(result.current.isSaved).toBe(true);
      expect(result.current.saved.map(saved => saved.id)).toEqual([
        SERVER_SAVED_ID,
      ]);
    });
  });
});
