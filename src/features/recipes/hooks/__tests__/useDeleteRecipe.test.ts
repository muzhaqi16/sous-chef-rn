import { act } from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import { aRecipe } from '#/test-utils/builders/recipe';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import {
  DeleteRecipeDocument,
  GetRecipeDocument,
} from '#features/recipes/graphql/recipe.generated';
import { useRecipeManagement } from '#features/recipes/screens/useRecipeManagement';
import { ErrorCode } from '#graphql/generated/schemaTypes';
import { translateIn } from '#i18n';
import { useRecipeData } from '../useRecipeData';
import { useDeleteRecipe } from '../useDeleteRecipe';

const t = translateIn('recipes');

const removed = {
  deleteRecipe: {
    __typename: 'DeleteRecipePayload',
    converged: false,
    recipe: { __typename: 'Recipe', id: 'recipe-1' },
  },
} as const;

/** The delete, beside My Recipes and the recipe's page as they read the device. */
function renderDelete(server: EdgeServer) {
  return renderHookOnDevice(
    () => {
      const page = useRecipeData({
        recipeId: 'recipe-1',
        hint: undefined,
        openFailure: null,
      });
      return {
        ...useDeleteRecipe(),
        mine: useRecipeManagement('').recipes.map(recipe => recipe.id),
        pageError: page.error,
        pageLines: page.lines.map(line => line.name),
      };
    },
    {
      seed: [
        anAccount({ id: 'author-1' }),
        aRecipe({
          id: 'recipe-1',
          name: 'Soup',
          lines: [{ id: 'line-1', name: 'Leek' }],
        }),
        aRecipe({ id: 'recipe-2', name: 'Salad' }),
      ],
      link: server.link,
    },
  );
}

describe('useDeleteRecipe', () => {
  it('takes the recipe and its lines off everywhere before the server answers', async () => {
    const server = new EdgeServer()
      .answers(DeleteRecipeDocument, removed)
      .holds(DeleteRecipeDocument);
    const { result } = renderDelete(server);
    expect(result.current.mine.sort()).toEqual(['recipe-1', 'recipe-2']);
    expect(result.current.pageLines).toEqual(['Leek']);

    let pending: Promise<boolean> | undefined;
    act(() => {
      pending = result.current.deleteRecipe('recipe-1');
    });
    expect(result.current.mine).toEqual(['recipe-2']);
    // Its page reads it as gone, never as one to ask the server for.
    expect(result.current.pageError).toBe(t('recipes.recipeNotFound'));
    expect(result.current.pageLines).toEqual([]);
    expect(server.requestsFor(GetRecipeDocument)).toEqual([]);

    await server.release(DeleteRecipeDocument);
    await act(async () => {
      await pending;
    });
    expect(result.current.mine).toEqual(['recipe-2']);
    expect(result.current.pageError).toBe(t('recipes.recipeNotFound'));
  });

  it('puts the recipe and its lines back when refused', async () => {
    const server = new EdgeServer().answers(DeleteRecipeDocument, {
      deleteRecipe: {
        __typename: 'ForbiddenError',
        code: ErrorCode.Forbidden,
        message: 'Not yours',
      },
    });
    const { result } = renderDelete(server);

    let deleted: boolean | undefined;
    await act(async () => {
      deleted = await result.current.deleteRecipe('recipe-1');
    });

    expect(deleted).toBe(false);
    expect(result.current.mine.sort()).toEqual(['recipe-1', 'recipe-2']);
    expect(result.current.pageLines).toEqual(['Leek']);
  });

  it('sends the delete by its id, and keeps it gone once the delete lands', async () => {
    const server = new EdgeServer().answers(DeleteRecipeDocument, removed);
    const { result } = renderDelete(server);

    let deleted: boolean | undefined;
    await act(async () => {
      deleted = await result.current.deleteRecipe('recipe-1');
    });

    expect(deleted).toBe(true);
    expect(server.requestsFor(DeleteRecipeDocument)).toEqual([
      { input: { id: 'recipe-1' } },
    ]);
    expect(result.current.mine).toEqual(['recipe-2']);
    expect(result.current.pageError).toBe(t('recipes.recipeNotFound'));
  });
});
