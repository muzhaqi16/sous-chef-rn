import { act } from '@testing-library/react-native';
import {
  inputOf,
  recordMock,
  renderHookWithApollo,
  type MockDataFor,
} from '#/test-utils/apolloMockProvider';
import {
  ForkRecipeDocument,
  UpdateRecipeDocument,
} from '#features/recipes/graphql/recipe.generated';
import { heldRecipe, heldRecipeLines } from '#entities/recipe/heldRecipes';
import { useForkRecipe } from '../useForkRecipe';
import { usePublishRecipe } from '../usePublishRecipe';
import { useStore } from '#store';
import { alertService } from '#services/alertService';
import { toastService } from '#services/toastService';
import { ErrorCode, RecipeStatus } from '#graphql/generated/schemaTypes';
import {
  MAX_RECIPE_INGREDIENTS,
  RECIPE_INGREDIENTS_PAGE_SIZE,
} from '#domain/recipeIngredientsPaging';
import { t } from '#i18n';
import {
  landRecipes,
  recipeLineRow,
  recipeRow,
} from '#/test-utils/fixtures/recipeFixtures';
import {
  dropReplicaForSeeds,
  openReplicaForSeeds,
} from '#/test-utils/listRowSeed';

/** The recipe forked and published: one ingredient, all of it on the device. */
const SOURCE = recipeRow({
  id: 'recipe-1',
  name: 'Soup',
  status: RecipeStatus.Published,
  version: 3,
});

const landSource = (
  lines = [recipeLineRow({ id: 'ri-1', name: 'Tomatoes' })],
) => landRecipes([SOURCE], lines);

const USER = {
  id: 'user-1',
  email: 'tani@example.com',
  emailVerified: true,
  onBoarded: true,
};

beforeEach(() => {
  openReplicaForSeeds();
});

afterEach(() => {
  dropReplicaForSeeds();
  useStore.setState({ user: null, apiReachable: true, isOnline: true });
  jest.clearAllMocks();
});

/** The id a fork sent as its copy's. */
const copyIdOf = (fired: readonly Record<string, unknown>[]) => {
  const [first] = fired;
  return first ? String(inputOf(first).newRecipeId) : '';
};

describe('useForkRecipe', () => {
  beforeEach(() => {
    useStore.setState({ user: USER, apiReachable: false, isOnline: false });
  });

  it('sends the minted id as newRecipeId and shows the copy, with the API unreachable', async () => {
    landSource();
    // Queued: the offline queue answers with a null payload.
    const fork = recordMock(ForkRecipeDocument, { data: { forkRecipe: null } });
    const { result } = renderHookWithApollo(() => useForkRecipe(), {
      operationMocks: [fork.mock],
    });

    let id: string | null = null;
    await act(async () => {
      id = await result.current.forkRecipe('recipe-1');
    });

    expect(id).toBeTruthy();
    // The source is forked FROM `id`; the row it creates is named separately,
    // which is what makes a replay converge instead of forking twice.
    expect(fork.fired.map(inputOf)).toEqual([
      { id: 'recipe-1', newRecipeId: id },
    ]);

    // The copy is the person's draft, held before any server answer.
    expect(heldRecipe(id ?? '')).toMatchObject({
      name: 'Soup (My Version)',
      status: RecipeStatus.Draft,
      forkedFromId: 'recipe-1',
      createdById: 'user-1',
    });
    expect(heldRecipeLines(id ?? '').map(line => line.name)).toEqual([
      'Tomatoes',
    ]);
  });

  it('refuses offline when the device does not hold the source, without firing', async () => {
    const fork = recordMock(ForkRecipeDocument, { data: { forkRecipe: null } });
    const { result } = renderHookWithApollo(() => useForkRecipe(), {
      operationMocks: [fork.mock],
    });

    let id: string | null = 'unset';
    await act(async () => {
      id = await result.current.forkRecipe('recipe-1');
    });

    expect(id).toBeNull();
    expect(fork.fired).toHaveLength(0);
    expect(toastService.error).toHaveBeenCalledWith(
      t('recipes.forkNeedsConnection'),
    );
  });

  it('online, asks the server to copy a recipe the device does not hold', async () => {
    useStore.setState({ apiReachable: true, isOnline: true });
    const fork = recordMock(ForkRecipeDocument, {
      dataFor: (vars): MockDataFor<typeof ForkRecipeDocument> => ({
        forkRecipe: {
          __typename: 'ForkRecipePayload',
          recipe: { id: String(inputOf(vars).newRecipeId), name: 'Copied' },
        },
      }),
    });
    const { result } = renderHookWithApollo(() => useForkRecipe(), {
      operationMocks: [fork.mock],
    });

    let id: string | null = null;
    await act(async () => {
      id = await result.current.forkRecipe('recipe-1');
    });

    expect(fork.fired).toHaveLength(1);
    expect(id).toBe(copyIdOf(fork.fired));
    // The answer's copy lands as the person's row.
    expect(heldRecipe(id ?? '')?.name).toBe('Copied');
  });

  // The server copies at most this many lines, so a copy of more would show a
  // list the server never makes.
  it('refuses a source over the ingredient limit, without firing', async () => {
    landSource(
      Array.from({ length: MAX_RECIPE_INGREDIENTS + 1 }, (_, n) =>
        recipeLineRow({ id: `ri-${n}`, name: `Line ${n}`, sortOrder: n }),
      ),
    );
    const fork = recordMock(ForkRecipeDocument, { data: { forkRecipe: null } });
    const { result } = renderHookWithApollo(() => useForkRecipe(), {
      operationMocks: [fork.mock],
    });

    let id: string | null = 'unset';
    await act(async () => {
      id = await result.current.forkRecipe('recipe-1');
    });

    expect(id).toBeNull();
    expect(fork.fired).toHaveLength(0);
    expect(toastService.error).toHaveBeenCalledTimes(1);
    expect(toastService.error).toHaveBeenCalledWith(
      t('recipes.ingredientsOverLimit', { count: MAX_RECIPE_INGREDIENTS }),
    );
  });

  it('returns null and drops the copy when the fork is rejected', async () => {
    useStore.setState({ apiReachable: true, isOnline: true });
    landSource();
    const fork = recordMock(ForkRecipeDocument, {
      data: {
        forkRecipe: {
          __typename: 'ForbiddenError',
          code: ErrorCode.Forbidden,
          message: 'nope',
        },
      },
    });
    const { result } = renderHookWithApollo(() => useForkRecipe(), {
      operationMocks: [fork.mock],
    });

    let id: string | null = 'unset';
    await act(async () => {
      id = await result.current.forkRecipe('recipe-1');
    });

    expect(id).toBeNull();
    const copyId = copyIdOf(fork.fired);
    expect(heldRecipe(copyId)).toBeNull();
    expect(heldRecipeLines(copyId)).toEqual([]);
    // Reported once, in the app's words.
    expect(alertService.alert).toHaveBeenCalledTimes(1);
    expect(alertService.alert).not.toHaveBeenCalledWith(
      expect.anything(),
      'nope',
    );
  });

  it('drops the copy and reports once when the fork throws', async () => {
    useStore.setState({ apiReachable: true, isOnline: true });
    landSource();
    const fork = recordMock(ForkRecipeDocument, {
      error: new Error('network down'),
    });
    const { result } = renderHookWithApollo(() => useForkRecipe(), {
      operationMocks: [fork.mock],
    });

    let id: string | null = 'unset';
    await act(async () => {
      id = await result.current.forkRecipe('recipe-1');
    });

    expect(id).toBeNull();
    expect(heldRecipe(copyIdOf(fork.fired))).toBeNull();
    expect(alertService.alert).toHaveBeenCalledTimes(1);
  });
});

describe('usePublishRecipe', () => {
  // A submission lands in PENDING_REVIEW until a moderator approves, so the
  // row must not claim the recipe is published while it waits.
  it('shows a submitted draft in review before the server answers', async () => {
    landRecipes([{ ...SOURCE, status: RecipeStatus.Draft }]);
    const { result } = renderHookWithApollo(() => usePublishRecipe(), {
      operationMocks: [
        // Queued signature.
        recordMock(UpdateRecipeDocument, { data: { updateRecipe: null } }).mock,
      ],
    });

    await act(async () => {
      await result.current.setSubmitted('recipe-1', true);
    });

    expect(heldRecipe('recipe-1')?.status).toBe(RecipeStatus.PendingReview);
  });

  it('states the held version, and returns true when the submission is queued offline', async () => {
    landSource();
    const update = recordMock(UpdateRecipeDocument, {
      data: { updateRecipe: null }, // queued signature
    });
    const { result } = renderHookWithApollo(() => usePublishRecipe(), {
      operationMocks: [update.mock],
    });

    let ok: boolean | undefined;
    await act(async () => {
      ok = await result.current.setSubmitted('recipe-1', true);
    });

    expect(ok).toBe(true);
    // The API refuses an edit that states no version.
    expect(update.fired).toEqual([
      {
        input: {
          id: 'recipe-1',
          status: RecipeStatus.Published,
          version: SOURCE.version,
        },
        ingredientsFirst: RECIPE_INGREDIENTS_PAGE_SIZE,
      },
    ]);
  });

  it('returns false and puts the status back when the update is rejected', async () => {
    landSource();
    const update = recordMock(UpdateRecipeDocument, {
      data: {
        updateRecipe: {
          __typename: 'ValidationError',
          code: ErrorCode.ValidationFailed,
          issues: [{ path: 'status' }],
        },
      },
    });
    const { result } = renderHookWithApollo(() => usePublishRecipe(), {
      operationMocks: [update.mock],
    });

    let ok: boolean | undefined;
    await act(async () => {
      ok = await result.current.setSubmitted('recipe-1', false);
    });

    expect(ok).toBe(false);
    // The refusal, not an unsent write, is what failed it.
    expect(update.fired).toHaveLength(1);
    expect(alertService.alert).toHaveBeenCalledTimes(1);
    expect(heldRecipe('recipe-1')?.status).toBe(SOURCE.status);
  });

  it('does not send a status change for a recipe whose version it never read', async () => {
    const update = recordMock(UpdateRecipeDocument, {
      data: { updateRecipe: null },
    });
    const { result } = renderHookWithApollo(() => usePublishRecipe(), {
      operationMocks: [update.mock],
    });

    let ok: boolean | undefined;
    await act(async () => {
      ok = await result.current.setSubmitted('recipe-1', true);
    });

    expect(ok).toBe(false);
    expect(update.fired).toEqual([]);
    expect(alertService.alert).toHaveBeenCalledTimes(1);
  });
});
