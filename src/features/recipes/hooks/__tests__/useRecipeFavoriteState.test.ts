import { ApolloLink } from '@apollo/client';
import { act } from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import { aRecipe, aRecipeAnswer, theSaves } from '#/test-utils/builders/recipe';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import type { Seed } from '#/test-utils/builders/seed';
import { operationLog } from '#/test-utils/operationLog';
import {
  AddRecipeToFavoritesDocument,
  GetRecipeDocument,
} from '#features/recipes/graphql/recipe.generated';
import { useSavedRecipes } from '#features/recipes/screens/useSavedRecipes';
import { ErrorCode } from '#graphql/generated/schemaTypes';
import { toastService } from '#services/toastService';
import { useRecipeData } from '../useRecipeData';
import { useRecipeFavoriteState } from '../useRecipeFavoriteState';

const SOUP = aRecipe({ id: 'r1', name: 'Soup', servings: 2 });

/** The server takes a save in, as offline or with the API down it is queued. */
const queued = () =>
  new EdgeServer().answers(AddRecipeToFavoritesDocument, {
    addRecipeToFavorites: null,
  });

/** The recipe's page and the Saved list, as they read the device. */
function renderFavorite(
  recipeId: string | undefined,
  { seed = [], server = queued() }: { seed?: Seed[]; server?: EdgeServer } = {},
) {
  const onSaved = jest.fn();
  const log = operationLog();
  const rendered = renderHookOnDevice(
    () => {
      const data = useRecipeData({
        recipeId,
        hint: undefined,
        openFailure: null,
      });
      return {
        ...useRecipeFavoriteState({
          recipe: data.backendRecipe,
          savedDetails: data.savedDetails,
          onSaved,
        }),
        saved: useSavedRecipes().saves,
      };
    },
    {
      seed: [anAccount({ id: 'user-1' }), theSaves(), ...seed],
      link: ApolloLink.from([log.link, server.link]),
    },
  );
  /**
   * Saves as the page does, settled once the server's answer has landed and
   * what it started has rendered.
   */
  const save = async (
    ...args: Parameters<
      ReturnType<typeof useRecipeFavoriteState>['handleSaveRecipe']
    >
  ) => {
    act(() => {
      rendered.result.current.handleSaveRecipe(...args);
    });
    await act(() => log.answered(AddRecipeToFavoritesDocument));
  };
  const opened = () => act(() => log.answered(GetRecipeDocument));
  return { ...rendered, server, onSaved, save, opened };
}

beforeEach(() => {
  jest.clearAllMocks();
});

describe('useRecipeFavoriteState', () => {
  it.each([
    ['the person saved', true, 'r1'],
    ['the person has not saved', false, 'other'],
  ])('reads a recipe %s as saved: %s', (_, isSaved, savedId) => {
    const { result } = renderFavorite('r1', {
      seed: [SOUP, theSaves({ recipeId: savedId })],
    });

    expect(result.current.isSaved).toBe(isSaved);
  });

  it('saves nothing, and is not saved, while there is no recipe', () => {
    const { result, server, onSaved } = renderFavorite(undefined);

    act(() => {
      result.current.handleSaveRecipe('Dinner');
    });

    expect(result.current.isSaved).toBe(false);
    expect(result.current.saving).toBe(false);
    expect(server.requestsFor(AddRecipeToFavoritesDocument)).toEqual([]);
    expect(onSaved).not.toHaveBeenCalled();
  });

  it.each([
    [
      'with the folder, tags and notes chosen',
      ['Dinner', ['quick'], 'tasty'] as const,
      { folder: 'Dinner', tags: ['quick'], notes: 'tasty' },
    ],
    [
      'leaving out an empty folder, tags and blank notes',
      [null, [], ' '] as const,
      {},
    ],
  ])(
    'sends the save by the recipe id, %s',
    async (_, [folder, tags, notes], sent) => {
      const { server, save } = renderFavorite('r1', { seed: [SOUP] });

      await save(folder, [...tags], notes);

      expect(server.requestsFor(AddRecipeToFavoritesDocument)).toEqual([
        { input: { id: expect.any(String), recipeId: 'r1', ...sent } },
      ]);
    },
  );

  it('shows a queued save at once, in Saved and as saved on the recipe, and reports it done', async () => {
    const { result, onSaved, save } = renderFavorite('r1', { seed: [SOUP] });

    await save('Dinner', ['quick']);

    expect(result.current.isSaved).toBe(true);
    expect(result.current.saved).toEqual([
      expect.objectContaining({
        folder: 'Dinner',
        tags: ['quick'],
        recipe: expect.objectContaining({ id: 'r1', name: 'Soup' }),
      }),
    ]);
    expect(onSaved).toHaveBeenCalledTimes(1);
    expect(toastService.success).toHaveBeenCalledTimes(1);
    expect(result.current.saving).toBe(false);
  });

  it('lists a save of a recipe the device does not hold by what its page showed', async () => {
    const server = queued().answers(
      GetRecipeDocument,
      aRecipeAnswer({ id: 'r1', name: 'Soup', servings: 2 }),
    );
    const { result, opened, save } = renderFavorite('r1', { server });
    await opened();

    await save();

    expect(result.current.saved.map(saved => saved.recipe)).toEqual([
      expect.objectContaining({ id: 'r1', name: 'Soup', servings: 2 }),
    ]);
  });

  it('takes the save back when the server refuses', async () => {
    const server = new EdgeServer().answers(AddRecipeToFavoritesDocument, {
      addRecipeToFavorites: {
        __typename: 'ValidationError',
        code: ErrorCode.ValidationFailed,
        message: 'bad',
        issues: [{ path: 'recipeId' }],
      },
    });
    const { result, onSaved, save } = renderFavorite('r1', {
      seed: [SOUP],
      server,
    });

    await save();

    expect(result.current.isSaved).toBe(false);
    expect(result.current.saved).toEqual([]);
    expect(onSaved).not.toHaveBeenCalled();
    expect(toastService.error).toHaveBeenCalledTimes(1);
    expect(toastService.success).not.toHaveBeenCalled();
  });
});
