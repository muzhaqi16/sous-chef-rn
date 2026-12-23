import { act } from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import { theSaves } from '#/test-utils/builders/recipe';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import {
  DeleteRecipeFolderDocument,
  UpdateFavoriteRecipeDocument,
} from '#features/recipes/graphql/recipe.generated';
import { useRecipeSavedMetadata } from '#features/recipes/hooks/useRecipeSavedMetadata';
import { useSavedRecipes } from '#features/recipes/screens/useSavedRecipes';
import { ErrorCode } from '#graphql/generated/schemaTypes';
import { toastService } from '#services/toastService';
import { getNotFoundMessage } from '#utils/errors/notFoundMessage';
import { useFolderActions } from '../useFolderActions';

const moved = {
  deleteRecipeFolder: { __typename: 'DeleteRecipeFolderPayload' },
} as const;

const notFound = {
  deleteRecipeFolder: {
    __typename: 'NotFoundError',
    code: ErrorCode.NotFound,
    message: 'Folder not found',
    resource: null,
  },
} as const;

/** The server takes the move in, as offline or with the API down it is queued. */
const queued = () =>
  new EdgeServer().answers(DeleteRecipeFolderDocument, {
    deleteRecipeFolder: null,
  });

/**
 * The folder actions, a save's own folder edit, and each saved recipe's folder
 * as Saved reads it.
 */
function renderFolders(server: EdgeServer = queued()) {
  const rendered = renderHookOnDevice(
    () => ({
      ...useFolderActions(),
      fileSave: useRecipeSavedMetadata({ recipeId: 'recipe-3' })
        .handleUpdateFolder,
      folders: Object.fromEntries(
        useSavedRecipes().saves.map(save => [save.recipeId, save.folder]),
      ),
    }),
    {
      seed: [
        anAccount({ id: 'user-1' }),
        theSaves(
          { recipeId: 'recipe-1', folder: 'Weeknight' },
          { recipeId: 'recipe-2', folder: 'Weeknight' },
          // A recipe in another folder must not be touched.
          { recipeId: 'recipe-3', folder: 'Favorites' },
        ),
      ],
      link: server.link,
    },
  );
  return { ...rendered, server };
}

beforeEach(() => {
  jest.clearAllMocks();
});

describe('useFolderActions', () => {
  it('is not busy until asked', () => {
    const { result } = renderFolders();

    expect(result.current.running).toBeNull();
  });

  it('is busy from the tap until the move settles', async () => {
    const { result, server } = renderFolders(
      new EdgeServer()
        .answers(UpdateFavoriteRecipeDocument, { updateFavoriteRecipe: null })
        .holds(UpdateFavoriteRecipeDocument)
        .answers(DeleteRecipeFolderDocument, moved)
        .holds(DeleteRecipeFolderDocument),
    );

    act(() => {
      void result.current.fileSave('Weeknight');
    });
    await server.receives(UpdateFavoriteRecipeDocument);

    let renaming: Promise<boolean> | undefined;
    act(() => {
      renaming = result.current.renameFolder('Weeknight', 'Dinners');
    });

    // The move waits behind the save's edit.
    expect(server.requestsFor(DeleteRecipeFolderDocument)).toEqual([]);
    expect(result.current.running).toBe('rename');

    await server.release(UpdateFavoriteRecipeDocument);
    await server.receives(DeleteRecipeFolderDocument);

    expect(result.current.running).toBe('rename');

    await server.release(DeleteRecipeFolderDocument);
    await act(async () => {
      await renaming;
    });

    expect(result.current.running).toBeNull();
  });

  describe('renameFolder', () => {
    it.each([
      ['to the same name', 'Weeknight', 'Weeknight'],
      ['with no folder named', '', 'Dinners'],
    ])('sends nothing %s', async (_, oldName, newName) => {
      const { result, server } = renderFolders();

      let success: boolean | undefined;
      await act(async () => {
        success = await result.current.renameFolder(oldName, newName);
      });

      expect(success).toBe(false);
      expect(server.requestsFor(DeleteRecipeFolderDocument)).toEqual([]);
    });

    it('moves the folder to its new name and says so', async () => {
      const { result, server } = renderFolders(
        new EdgeServer().answers(DeleteRecipeFolderDocument, moved),
      );

      let success: boolean | undefined;
      await act(async () => {
        success = await result.current.renameFolder('Weeknight', 'Dinners');
      });

      expect(success).toBe(true);
      expect(server.requestsFor(DeleteRecipeFolderDocument)).toEqual([
        { input: { folder: 'Weeknight', moveTo: 'Dinners' } },
      ]);
      expect(toastService.success).toHaveBeenCalledWith(
        expect.stringContaining('Renamed "Weeknight" to "Dinners"'),
      );
    });

    it("says why in the app's own words when the server refuses it", async () => {
      const { result } = renderFolders(
        new EdgeServer().answers(DeleteRecipeFolderDocument, notFound),
      );

      let success: boolean | undefined;
      await act(async () => {
        success = await result.current.renameFolder('Weeknight', 'Dinners');
      });

      expect(success).toBe(false);
      // Never the server's `message`, which is English by construction.
      expect(toastService.error).toHaveBeenCalledTimes(1);
      expect(toastService.error).toHaveBeenCalledWith(getNotFoundMessage(null));
    });

    it('carries the recipes to the new folder name', async () => {
      const { result } = renderFolders();

      await act(async () => {
        await result.current.renameFolder('Weeknight', 'Weeknight Dinners');
      });

      // Saved filters by folder, so without this the renamed folder renders
      // empty under a success toast.
      expect(result.current.folders).toEqual({
        'recipe-1': 'Weeknight Dinners',
        'recipe-2': 'Weeknight Dinners',
        'recipe-3': 'Favorites',
      });
    });

    it('puts the recipes back when the rename is refused', async () => {
      const { result } = renderFolders(
        new EdgeServer().answers(DeleteRecipeFolderDocument, {
          deleteRecipeFolder: {
            __typename: 'ValidationError',
            code: ErrorCode.ValidationFailed,
          },
        }),
      );

      await act(async () => {
        await result.current.renameFolder('Weeknight', 'Weeknight Dinners');
      });

      expect(result.current.folders).toEqual({
        'recipe-1': 'Weeknight',
        'recipe-2': 'Weeknight',
        'recipe-3': 'Favorites',
      });
    });
  });

  describe('deleteFolder', () => {
    it('sends nothing with no folder named', async () => {
      const { result, server } = renderFolders();

      let success: boolean | undefined;
      await act(async () => {
        success = await result.current.deleteFolder('');
      });

      expect(success).toBe(false);
      expect(server.requestsFor(DeleteRecipeFolderDocument)).toEqual([]);
    });

    it('deletes the folder and says so', async () => {
      const { result, server } = renderFolders(
        new EdgeServer().answers(DeleteRecipeFolderDocument, moved),
      );

      let success: boolean | undefined;
      await act(async () => {
        success = await result.current.deleteFolder('Weeknight');
      });

      expect(success).toBe(true);
      expect(server.requestsFor(DeleteRecipeFolderDocument)).toEqual([
        { input: { folder: 'Weeknight' } },
      ]);
      expect(toastService.success).toHaveBeenCalledWith(
        expect.stringContaining('Deleted "Weeknight"'),
      );
    });

    it("says why in the app's own words when the server refuses it", async () => {
      const { result } = renderFolders(
        new EdgeServer().answers(DeleteRecipeFolderDocument, notFound),
      );

      let success: boolean | undefined;
      await act(async () => {
        success = await result.current.deleteFolder('Weeknight');
      });

      expect(success).toBe(false);
      expect(toastService.error).toHaveBeenCalledTimes(1);
      expect(toastService.error).toHaveBeenCalledWith(getNotFoundMessage(null));
    });

    it('unfolders the recipes', async () => {
      const { result } = renderFolders();

      await act(async () => {
        await result.current.deleteFolder('Weeknight');
      });

      expect(result.current.folders).toEqual({
        'recipe-1': null,
        'recipe-2': null,
        'recipe-3': 'Favorites',
      });
    });
  });
});
