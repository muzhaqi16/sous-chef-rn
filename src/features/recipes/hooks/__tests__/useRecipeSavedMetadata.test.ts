import { act } from '@testing-library/react-native';
import {
  RemoveRecipeFromFavoritesDocument,
  UpdateFavoriteRecipeDocument,
} from '#features/recipes/graphql/recipe.generated';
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
import { useSaveOf } from '#entities/recipe/heldRecipes';
import { toastService } from '#services/toastService';
import { ErrorCode } from '#graphql/generated/schemaTypes';
import { getNotFoundMessage } from '#utils/errors/notFoundMessage';
import { Telemetry } from '#services/telemetry';
import { operationNameOf } from '#apollo/utils/documentOperation';
import { useRecipeSavedMetadata } from '../useRecipeSavedMetadata';

/** A save sitting in a folder, with notes. */
const SAVE = savedRow({
  id: 'sr1',
  recipeId: 'r1',
  folder: 'Weeknight',
  notes: 'Add chilli',
});

/** The hook, and the save as the device holds it. */
const renderWith = (mock: MockedResponse) =>
  renderHookWithApollo(
    () => ({
      ...useRecipeSavedMetadata({ recipeId: 'r1' }),
      save: useSaveOf('r1'),
    }),
    { operationMocks: [mock] },
  );

const unfavoriteMock = (
  answer: 'removed' | 'forbidden',
): ReturnType<typeof recordMock<typeof RemoveRecipeFromFavoritesDocument>> =>
  recordMock(RemoveRecipeFromFavoritesDocument, {
    data: {
      removeRecipeFromFavorites:
        answer === 'removed'
          ? {
              __typename: 'RemoveRecipeFromFavoritesPayload',
              savedRecipe: { __typename: 'SavedRecipe', id: 'sr1' },
            }
          : {
              __typename: 'ForbiddenError',
              code: ErrorCode.Forbidden,
              message: 'no',
            },
    },
  });

const updateMock = () =>
  recordMock(UpdateFavoriteRecipeDocument, {
    data: {
      updateFavoriteRecipe: {
        __typename: 'UpdateFavoriteRecipePayload',
        savedRecipe: { __typename: 'SavedRecipe', ...SAVE },
      },
    },
  });

// Spies on the shared toast service and the global Telemetry auto-mock
// outlive a test otherwise, so an assertion could be satisfied by a call an
// earlier test made.
beforeEach(() => {
  jest.clearAllMocks();
  openReplicaForSeeds();
  landSaves([SAVE]);
});
afterEach(() => {
  dropReplicaForSeeds();
  jest.restoreAllMocks();
});

describe('useRecipeSavedMetadata — unfavorite', () => {
  it('takes the save off the device', async () => {
    const { result } = renderWith(unfavoriteMock('removed').mock);

    await act(async () => {
      await result.current.handleUnfavoriteRecipe();
    });

    expect(result.current.save).toBeNull();
  });

  it('puts the save back when the server refuses', async () => {
    const { result } = renderWith(unfavoriteMock('forbidden').mock);

    await act(async () => {
      await result.current.handleUnfavoriteRecipe();
    });

    expect(result.current.save).toMatchObject({ id: 'sr1' });
  });
});

describe('useRecipeSavedMetadata — editing the save', () => {
  it('sends an explicit null when the folder is removed, and shows it removed', async () => {
    // An undefined value is dropped from the serialized variables, and an
    // absent key means "leave unchanged".
    const update = recordMock(UpdateFavoriteRecipeDocument, { held: true });
    const { result } = renderWith(update.mock);

    await act(async () => {
      void result.current.handleUpdateFolder(null);
    });

    expect(result.current.save?.folder).toBeNull();
    expect(update.fired[0]).toEqual({
      input: expect.objectContaining({ recipeId: 'r1', folder: null }),
    });
  });

  it('keeps the folder name when one is chosen', async () => {
    const update = updateMock();
    const { result } = renderWith(update.mock);

    await act(async () => {
      await result.current.handleUpdateFolder('Sunday');
    });

    expect(update.fired[0]).toEqual({
      input: expect.objectContaining({ folder: 'Sunday' }),
    });
  });

  it('sends an explicit null when notes are emptied', async () => {
    const update = updateMock();
    const { result } = renderWith(update.mock);

    await act(async () => {
      await result.current.handleUpdateNotes('');
    });

    expect(update.fired[0]).toEqual({
      input: expect.objectContaining({ notes: null }),
    });
  });

  it('does not report success when the write was refused', async () => {
    const successToast = jest.spyOn(toastService, 'success');
    const errorToast = jest.spyOn(toastService, 'error');
    const refused = recordMock(UpdateFavoriteRecipeDocument, {
      error: new Error('refused'),
    });

    const { result } = renderWith(refused.mock);

    await act(async () => {
      await result.current.handleUpdateFolder(null);
    });

    expect(successToast).not.toHaveBeenCalled();
    expect(errorToast).toHaveBeenCalledTimes(1);
  });

  it('names what refused the write and puts the folder back', async () => {
    const errorToast = jest.spyOn(toastService, 'error');
    const refused = recordMock(UpdateFavoriteRecipeDocument, {
      data: {
        updateFavoriteRecipe: {
          __typename: 'NotFoundError',
          code: ErrorCode.NotFound,
          resource: null,
        },
      },
    });
    const { result } = renderWith(refused.mock);

    await act(async () => {
      await result.current.handleUpdateFolder('Sunday');
    });

    expect(errorToast).toHaveBeenCalledWith(getNotFoundMessage(null));
    expect(result.current.save?.folder).toBe('Weeknight');
    expect(Telemetry.increment).toHaveBeenCalledWith(
      'mutation_refused_total',
      1,
      {
        operation: operationNameOf(UpdateFavoriteRecipeDocument),
        code: ErrorCode.NotFound,
      },
    );
  });
});
