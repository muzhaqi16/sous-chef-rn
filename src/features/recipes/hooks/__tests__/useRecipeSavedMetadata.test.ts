import { act } from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import { theSaves } from '#/test-utils/builders/recipe';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import {
  RemoveRecipeFromFavoritesDocument,
  UpdateFavoriteRecipeDocument,
} from '#features/recipes/graphql/recipe.generated';
import { useSavedRecipes } from '#features/recipes/screens/useSavedRecipes';
import { ErrorCode } from '#graphql/generated/schemaTypes';
import { Telemetry } from '#services/telemetry';
import { toastService } from '#services/toastService';
import { getNotFoundMessage } from '#utils/errors/notFoundMessage';
import { useRecipeSavedMetadata } from '../useRecipeSavedMetadata';

/** The server takes an edit in, as offline or with the API down it is queued. */
const queued = () =>
  new EdgeServer().answers(UpdateFavoriteRecipeDocument, {
    updateFavoriteRecipe: null,
  });

/** The hook, and the save as the Saved list shows it. */
function renderSave(server: EdgeServer) {
  const rendered = renderHookOnDevice(
    () => ({
      ...useRecipeSavedMetadata({ recipeId: 'r1' }),
      save:
        useSavedRecipes().saves.find(save => save.recipeId === 'r1') ?? null,
    }),
    {
      // A save sitting in a folder, with notes.
      seed: [
        anAccount({ id: 'user-1' }),
        theSaves({ recipeId: 'r1', folder: 'Weeknight', notes: 'Add chilli' }),
      ],
      link: server.link,
    },
  );
  return { ...rendered, server };
}

/** What the update sent first. */
const firstUpdate = (server: EdgeServer) =>
  server.requestsFor(UpdateFavoriteRecipeDocument)[0];

beforeEach(() => {
  jest.clearAllMocks();
});

describe('useRecipeSavedMetadata — unfavorite', () => {
  it('takes the save off the Saved list', async () => {
    const { result } = renderSave(
      new EdgeServer().answers(RemoveRecipeFromFavoritesDocument, {
        removeRecipeFromFavorites: {
          __typename: 'RemoveRecipeFromFavoritesPayload',
          savedRecipe: { id: 'saved-r1' },
        },
      }),
    );

    await act(async () => {
      await result.current.handleUnfavoriteRecipe();
    });

    expect(result.current.save).toBeNull();
  });

  it('puts the save back when the server refuses', async () => {
    const { result } = renderSave(
      new EdgeServer().answers(RemoveRecipeFromFavoritesDocument, {
        removeRecipeFromFavorites: {
          __typename: 'ForbiddenError',
          code: ErrorCode.Forbidden,
          message: 'no',
        },
      }),
    );

    await act(async () => {
      await result.current.handleUnfavoriteRecipe();
    });

    expect(result.current.save).toMatchObject({
      recipeId: 'r1',
      folder: 'Weeknight',
    });
  });
});

describe('useRecipeSavedMetadata — editing the save', () => {
  it('sends an explicit null when the folder is removed, and shows it removed', async () => {
    // An undefined value is dropped from the serialized variables, and an
    // absent key means "leave unchanged".
    const { result, server } = renderSave(
      queued().holds(UpdateFavoriteRecipeDocument),
    );

    await act(async () => {
      void result.current.handleUpdateFolder(null);
    });

    expect(result.current.save?.folder).toBeNull();
    expect(firstUpdate(server)).toEqual({
      input: expect.objectContaining({ recipeId: 'r1', folder: null }),
    });
  });

  it('keeps the folder name when one is chosen', async () => {
    const { result, server } = renderSave(queued());

    await act(async () => {
      await result.current.handleUpdateFolder('Sunday');
    });

    expect(firstUpdate(server)).toEqual({
      input: expect.objectContaining({ folder: 'Sunday' }),
    });
    expect(result.current.save?.folder).toBe('Sunday');
  });

  it('sends an explicit null when notes are emptied', async () => {
    const { result, server } = renderSave(queued());

    await act(async () => {
      await result.current.handleUpdateNotes('');
    });

    expect(firstUpdate(server)).toEqual({
      input: expect.objectContaining({ notes: null }),
    });
  });

  it('does not report success when the write was refused', async () => {
    const { result } = renderSave(
      new EdgeServer().fails(
        UpdateFavoriteRecipeDocument,
        new Error('refused'),
      ),
    );

    await act(async () => {
      await result.current.handleUpdateFolder(null);
    });

    expect(toastService.success).not.toHaveBeenCalled();
    expect(toastService.error).toHaveBeenCalledTimes(1);
  });

  it('names what refused the write and puts the folder back', async () => {
    const { result } = renderSave(
      new EdgeServer().answers(UpdateFavoriteRecipeDocument, {
        updateFavoriteRecipe: {
          __typename: 'NotFoundError',
          code: ErrorCode.NotFound,
          resource: null,
        },
      }),
    );

    await act(async () => {
      await result.current.handleUpdateFolder('Sunday');
    });

    expect(toastService.error).toHaveBeenCalledWith(getNotFoundMessage(null));
    expect(result.current.save?.folder).toBe('Weeknight');
    expect(Telemetry.increment).toHaveBeenCalledWith(
      'mutation_refused_total',
      1,
      expect.objectContaining({ code: ErrorCode.NotFound }),
    );
  });
});
