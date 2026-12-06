import { toastService } from '#services/toastService';
import { act } from '@testing-library/react-native';
import { ErrorCode } from '#graphql/generated/schemaTypes';
import { makeCache } from '#apollo/cache';
import {
  recordMock,
  renderHookWithApollo,
  type MockedResponse,
} from '#/test-utils/apolloMockProvider';
import { landSaves, savedRow } from '#/test-utils/fixtures/recipeFixtures';
import {
  dropReplicaForSeeds,
  openReplicaForSeeds,
} from '#/test-utils/listRowSeed';
import { useHeldSaves } from '#entities/recipe/heldRecipes';
import { DeleteRecipeFolderDocument } from '#features/recipes/graphql/recipe.generated';
import { getNotFoundMessage } from '#utils/errors/notFoundMessage';
import { useFolderActions } from '../useFolderActions';

// Inline fragments on the Error interface require possibleTypes for the
// cache to keep `code`/`message` when the concrete return is a NotFoundError /
// ConflictError. The default test cache omits possibleTypes.
function makeCacheWithPossibleTypes() {
  return makeCache();
}

const mockToastSuccess = jest.mocked(toastService.success);
const mockToastError = jest.mocked(toastService.error);

beforeEach(() => {
  jest.clearAllMocks();
});

describe('useFolderActions', () => {
  describe('renameFolder', () => {
    it('returns false if oldName and newName are the same', async () => {
      const { result } = renderHookWithApollo(() => useFolderActions());

      let success: boolean | undefined;
      await act(async () => {
        success = await result.current.renameFolder('A', 'A');
      });

      expect(success).toBe(false);
    });

    it('returns false if oldName is empty', async () => {
      const { result } = renderHookWithApollo(() => useFolderActions());

      let success: boolean | undefined;
      await act(async () => {
        success = await result.current.renameFolder('', 'New');
      });

      expect(success).toBe(false);
    });

    it('calls mutation with moveTo and shows success toast', async () => {
      const del = recordMock(DeleteRecipeFolderDocument, {
        data: {
          deleteRecipeFolder: {
            __typename: 'DeleteRecipeFolderPayload',
          },
        },
      });

      const { result } = renderHookWithApollo(() => useFolderActions(), {
        operationMocks: [del.mock],
      });

      let success: boolean | undefined;
      await act(async () => {
        success = await result.current.renameFolder('Old', 'New');
      });

      expect(success).toBe(true);
      expect(del.fired).toContainEqual({
        input: { folder: 'Old', moveTo: 'New' },
      });
      expect(mockToastSuccess).toHaveBeenCalledWith(
        expect.stringContaining('Renamed "Old" to "New"'),
      );
    });

    it('returns false when mutation returns error union member', async () => {
      const del = recordMock(DeleteRecipeFolderDocument, {
        data: {
          deleteRecipeFolder: {
            __typename: 'NotFoundError',
            code: ErrorCode.NotFound,
            message: 'Folder not found',
            resource: null,
          },
        },
      });

      const { result } = renderHookWithApollo(() => useFolderActions(), {
        operationMocks: [del.mock],
        cache: makeCacheWithPossibleTypes(),
      });

      let success: boolean | undefined;
      await act(async () => {
        success = await result.current.renameFolder('Old', 'New');
      });

      expect(success).toBe(false);
      // The app's own copy for the code the server sent — never the server's
      // `message`, which is English by construction.
      expect(mockToastError).not.toHaveBeenCalledWith('Folder not found');
      expect(mockToastError).toHaveBeenCalledTimes(1);
      expect(mockToastError).toHaveBeenCalledWith(getNotFoundMessage(null));
    });
  });

  describe('deleteFolder', () => {
    it('returns false if folderName is empty', async () => {
      const { result } = renderHookWithApollo(() => useFolderActions());

      let success: boolean | undefined;
      await act(async () => {
        success = await result.current.deleteFolder('');
      });

      expect(success).toBe(false);
    });

    it('calls mutation and shows success toast on delete', async () => {
      const del = recordMock(DeleteRecipeFolderDocument, {
        data: {
          deleteRecipeFolder: {
            __typename: 'DeleteRecipeFolderPayload',
          },
        },
      });

      const { result } = renderHookWithApollo(() => useFolderActions(), {
        operationMocks: [del.mock],
      });

      let success: boolean | undefined;
      await act(async () => {
        success = await result.current.deleteFolder('MyFolder');
      });

      expect(success).toBe(true);
      expect(del.fired).toContainEqual({ input: { folder: 'MyFolder' } });
      expect(mockToastSuccess).toHaveBeenCalledWith(
        expect.stringContaining('Deleted "MyFolder"'),
      );
    });

    it('returns false when mutation returns error union member', async () => {
      const del = recordMock(DeleteRecipeFolderDocument, {
        data: {
          deleteRecipeFolder: {
            __typename: 'NotFoundError',
            code: ErrorCode.NotFound,
            message: 'Folder not found',
            resource: null,
          },
        },
      });

      const { result } = renderHookWithApollo(() => useFolderActions(), {
        operationMocks: [del.mock],
        cache: makeCacheWithPossibleTypes(),
      });

      let success: boolean | undefined;
      await act(async () => {
        success = await result.current.deleteFolder('MyFolder');
      });

      // Production code returns false on non-Success union members.
      expect(success).toBe(false);
      // The app's own copy for the code the server sent — never the server's
      // `message`, which is English by construction.
      expect(mockToastError).not.toHaveBeenCalledWith('Folder not found');
      expect(mockToastError).toHaveBeenCalledTimes(1);
      expect(mockToastError).toHaveBeenCalledWith(getNotFoundMessage(null));
    });
  });

  it('tracks loading state', () => {
    const { result } = renderHookWithApollo(() => useFolderActions());
    expect(result.current.loading).toBe(false);
  });
});

describe('folder actions move the recipes, not just the folder list', () => {
  beforeEach(() => {
    openReplicaForSeeds();
    landSaves([
      savedRow({ id: 'saved-1', recipeId: 'recipe-1', folder: 'Weeknight' }),
      savedRow({ id: 'saved-2', recipeId: 'recipe-2', folder: 'Weeknight' }),
      // A recipe in another folder must not be touched.
      savedRow({ id: 'saved-3', recipeId: 'recipe-3', folder: 'Favorites' }),
    ]);
  });

  afterEach(() => {
    dropReplicaForSeeds();
  });

  /** The hook, and each save's folder as the device holds it. */
  const renderWith = (mock: MockedResponse) =>
    renderHookWithApollo(
      () => ({
        ...useFolderActions(),
        folders: Object.fromEntries(
          (useHeldSaves() ?? []).map(save => [save.id, save.folder]),
        ),
      }),
      { cache: makeCacheWithPossibleTypes(), operationMocks: [mock] },
    );

  // Queued: the answer never arrives, so the rows the write moved are all the
  // person has. This is the offline case.
  const queued = () =>
    recordMock(DeleteRecipeFolderDocument, {
      data: { deleteRecipeFolder: null },
    });

  it('carries the recipes to the new folder name on rename', async () => {
    const { result } = renderWith(queued().mock);

    await act(async () => {
      await result.current.renameFolder('Weeknight', 'Weeknight Dinners');
    });

    // The screen filters `save.folder === selectedFolder`, so without this
    // the renamed folder renders empty under a success toast.
    expect(result.current.folders).toEqual({
      'saved-1': 'Weeknight Dinners',
      'saved-2': 'Weeknight Dinners',
      'saved-3': 'Favorites',
    });
  });

  it('unfolders the recipes on delete', async () => {
    const { result } = renderWith(queued().mock);

    await act(async () => {
      await result.current.deleteFolder('Weeknight');
    });

    expect(result.current.folders).toEqual({
      'saved-1': null,
      'saved-2': null,
      'saved-3': 'Favorites',
    });
  });

  it('puts the recipes back when the rename is refused', async () => {
    const refused = recordMock(DeleteRecipeFolderDocument, {
      data: {
        deleteRecipeFolder: {
          __typename: 'ValidationError',
          code: ErrorCode.ValidationFailed,
        },
      },
    });
    const { result } = renderWith(refused.mock);

    await act(async () => {
      await result.current.renameFolder('Weeknight', 'Weeknight Dinners');
    });

    expect(result.current.folders).toEqual({
      'saved-1': 'Weeknight',
      'saved-2': 'Weeknight',
      'saved-3': 'Favorites',
    });
  });
});
