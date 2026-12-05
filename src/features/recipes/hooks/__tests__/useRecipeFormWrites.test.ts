import type { MockFor } from '#/test-utils/apolloMockProvider';
import {
  inputOf,
  recordMock,
  renderHookWithApollo,
  type MockedResponse,
} from '#/test-utils/apolloMockProvider';
import { drained, drainTimers } from '#/test-utils/drainTimers';
import { useRecipeFormWrites } from '#features/recipes/hooks/useRecipeFormWrites';
import {
  CreateRecipeDocument,
  GetRecipeDocument,
  UpdateRecipeDocument,
} from '#features/recipes/graphql/recipe.generated';
import { heldRecipe, heldRecipeLines } from '#entities/recipe/heldRecipes';
import {
  Difficulty,
  ErrorCode,
  RecipeCategory,
  RecipeStatus,
} from '#graphql/generated/schemaTypes';
import { RECIPE_INGREDIENTS_PAGE_SIZE } from '#domain/recipeIngredientsPaging';
import { t } from '#i18n';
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

/**
 * An edit is one write: the fields and the ingredient list under the version,
 * so both land or neither does, and a refusal is reported as the server gave it.
 */
const RECIPE_ID = 'recipe-1';

const updateMock = (
  payload: Record<string, unknown>,
): MockFor<typeof UpdateRecipeDocument> => ({
  request: { query: UpdateRecipeDocument, variables: () => true },
  result: { data: { updateRecipe: payload } },
});

const appliedUpdate = () =>
  recordMock(UpdateRecipeDocument, {
    data: {
      updateRecipe: {
        __typename: 'UpdateRecipePayload',
        recipe: { id: RECIPE_ID },
      },
    },
  });

const renderWrites = (mocks: MockedResponse[]) =>
  renderHookWithApollo(() => useRecipeFormWrites(undefined), {
    operationMocks: mocks,
  });

const REFUSAL = {
  __typename: 'ValidationError',
  code: ErrorCode.ValidationFailed,
  message: 'nope',
  issues: [{ path: 'name' }],
};

// The app's copy, never the server's `message`: `name` has no `errors.field`
// entry, so the body is the caller's fallback.
const REFUSED_FAILURE = {
  code: ErrorCode.ValidationFailed,
  field: 'name',
  body: t('recipes.updateRecipeFailed'),
};

beforeEach(() => {
  jest.useFakeTimers();
  openReplicaForSeeds();
  useStore.setState({
    user: {
      id: 'author-1',
      email: 'a@example.com',
      emailVerified: true,
      onBoarded: true,
    },
  });
});

afterEach(() => {
  jest.useRealTimers();
  dropReplicaForSeeds();
  useStore.setState({ user: null, apiReachable: true, isOnline: true });
});

// Queued: the offline queue answers with a null payload.
const queuedUpdate = () =>
  recordMock(UpdateRecipeDocument, { data: { updateRecipe: null } });

describe('useRecipeFormWrites.createRecipe', () => {
  it('shows the new recipe and its lines at once, offline', async () => {
    useStore.setState({ apiReachable: false, isOnline: false });
    const create = recordMock(CreateRecipeDocument, {
      data: { createRecipe: null },
    });
    const { result } = renderWrites([create.mock]);
    await drainTimers();

    const outcome = await drained(() =>
      result.current.createRecipe({
        name: 'Bread',
        metadata: { servings: 2 },
        ingredients: [
          { name: 'Flour', quantity: '1 1/2', sortOrder: 0 },
          { name: 'Salt', sortOrder: 1 },
        ],
        instructions: [{ text: 'Knead' }],
      }),
    );

    expect(outcome).toEqual({ status: 'ok' });
    const id = String(create.fired.map(inputOf)[0]?.id);
    expect(heldRecipe(id)).toMatchObject({
      name: 'Bread',
      servings: 2,
      status: RecipeStatus.Draft,
      difficulty: Difficulty.Medium,
      category: RecipeCategory.MainCourse,
      createdById: 'author-1',
      instructions: [expect.objectContaining({ number: 1, text: 'Knead' })],
    });
    expect(
      heldRecipeLines(id).map(({ name, quantity }) => ({ name, quantity })),
    ).toEqual([
      { name: 'Flour', quantity: 1.5 },
      { name: 'Salt', quantity: null },
    ]);
  });
});

describe('useRecipeFormWrites, an edit of a held recipe', () => {
  const landHeld = () =>
    landRecipes(
      [recipeRow({ id: RECIPE_ID, name: 'Bread', version: 3 })],
      [
        recipeLineRow({ id: 'l-1', name: 'Flour', recipeId: RECIPE_ID }),
        recipeLineRow({
          id: 'l-2',
          name: 'Salt',
          recipeId: RECIPE_ID,
          sortOrder: 1,
        }),
      ],
    );

  it('loads the form from the held row, offline', async () => {
    useStore.setState({ apiReachable: false, isOnline: false });
    landHeld();
    const { result } = renderHookWithApollo(() =>
      useRecipeFormWrites(RECIPE_ID),
    );
    await drainTimers();

    expect(result.current.recipeState).toBe('ready');
    expect(result.current.editable?.recipe.name).toBe('Bread');
    expect(result.current.editable?.lines.map(line => line.id)).toEqual([
      'l-1',
      'l-2',
    ]);
  });

  it('replaces the lines as a set and patches the fields, before the server answers', async () => {
    useStore.setState({ apiReachable: false, isOnline: false });
    landHeld();
    const { result } = renderHookWithApollo(
      () => useRecipeFormWrites(RECIPE_ID),
      { operationMocks: [queuedUpdate().mock] },
    );
    await drainTimers();

    const outcome = await drained(() =>
      result.current.updateRecipe(RECIPE_ID, {
        version: 3,
        ingredientsUnread: false,
        name: 'Rye bread',
        ingredients: [
          { name: 'Rye flour', quantity: 2, sortOrder: 0 },
          { name: 'Water', sortOrder: 1 },
        ],
      }),
    );

    expect(outcome).toEqual({ status: 'ok' });
    expect(heldRecipe(RECIPE_ID)?.name).toBe('Rye bread');
    const lines = heldRecipeLines(RECIPE_ID);
    expect(lines.map(line => line.name)).toEqual(['Rye flour', 'Water']);
    expect(lines.map(line => line.id)).not.toContain('l-1');
    expect(lines.map(line => line.id)).not.toContain('l-2');
  });
});

describe('useRecipeFormWrites.updateRecipe', () => {
  it('sends the fields and the ingredient list in one write', async () => {
    const update = appliedUpdate();
    const { result } = renderWrites([update.mock]);
    await drainTimers();
    expect(result.current.updateRecipe).toBeDefined();
    const ingredients = [{ name: 'Flour', quantity: 2, sortOrder: 0 }];

    const outcome = await drained(() =>
      result.current.updateRecipe(RECIPE_ID, {
        version: 3,
        ingredientsUnread: false,
        name: 'Bread',
        ingredients,
      }),
    );

    expect(outcome).toEqual({ status: 'ok' });
    // The answer restates the recipe's ingredients at the largest page.
    expect(update.fired).toEqual([
      {
        input: {
          id: RECIPE_ID,
          version: 3,
          name: 'Bread',
          ingredients,
        },
        ingredientsFirst: RECIPE_INGREDIENTS_PAGE_SIZE,
      },
    ]);
  });

  // The list REPLACES the recipe's: the form of a recipe over the limit holds
  // one page of it, and would remove every ingredient past that page.
  it('sends nothing for the form of a recipe over the ingredient limit, and says why', async () => {
    const update = appliedUpdate();
    const { result } = renderWrites([update.mock]);
    await drainTimers();
    expect(result.current.updateRecipe).toBeDefined();

    const outcome = await drained(() =>
      result.current.updateRecipe(RECIPE_ID, {
        version: 3,
        ingredientsUnread: true,
        name: 'Bread',
        ingredients: [{ name: 'Flour', quantity: 2, sortOrder: 0 }],
      }),
    );

    expect(outcome).toEqual({
      status: 'rejected',
      failure: {
        code: null,
        field: null,
        title: t('labels.error'),
        body: "This recipe has more than 100 ingredients, so it can't be saved in full. Nothing was changed.",
      },
    });
    expect(update.fired).toEqual([]);
  });

  it('reports the refusal the server gave', async () => {
    const { result } = renderWrites([updateMock(REFUSAL)]);
    await drainTimers();
    expect(result.current.updateRecipe).toBeDefined();

    const outcome = await drained(() =>
      result.current.updateRecipe(RECIPE_ID, {
        version: 3,
        ingredientsUnread: false,
      }),
    );

    expect(outcome).toEqual({
      status: 'rejected',
      failure: expect.objectContaining(REFUSED_FAILURE),
    });
  });

  // The API refuses an edit that states no version, so one the form never read
  // is not sent at all.
  it('fails an edit whose version the form never read, without sending it', async () => {
    const update = appliedUpdate();
    const { result } = renderWrites([update.mock]);
    await drainTimers();
    expect(result.current.updateRecipe).toBeDefined();

    const outcome = await drained(() =>
      result.current.updateRecipe(RECIPE_ID, {
        version: null,
        ingredientsUnread: false,
        name: 'Bread',
      }),
    );

    expect(outcome).toEqual({
      status: 'rejected',
      failure: expect.objectContaining({
        field: null,
        body: t('recipes.updateRecipeFailed'),
      }),
    });
    expect(update.fired).toEqual([]);
  });

  it('reports an edit made elsewhere since the form loaded', async () => {
    const { result } = renderWrites([
      updateMock({
        __typename: 'ConflictError',
        code: ErrorCode.VersionConflict,
        message: 'stale',
      }),
    ]);
    await drainTimers();
    expect(result.current.updateRecipe).toBeDefined();

    const outcome = await drained(() =>
      result.current.updateRecipe(RECIPE_ID, {
        version: 3,
        ingredientsUnread: false,
      }),
    );

    expect(outcome).toEqual({
      status: 'rejected',
      failure: expect.objectContaining({
        code: ErrorCode.VersionConflict,
        title: t('errors.changedElsewhereTitle'),
      }),
    });
  });
});

describe('useRecipeFormWrites.reloadRecipe', () => {
  const recipeMock = (
    answer: Pick<MockFor<typeof GetRecipeDocument>, 'result' | 'error'>,
  ): MockFor<typeof GetRecipeDocument> => ({
    request: { query: GetRecipeDocument, variables: () => true },
    ...answer,
  });
  const loaded = recipeMock({
    result: {
      data: { recipe: { id: RECIPE_ID } },
    },
  });

  const renderLoaded = async (reread: MockFor<typeof GetRecipeDocument>) => {
    const view = renderHookWithApollo(() => useRecipeFormWrites(RECIPE_ID), {
      operationMocks: [loaded, reread],
    });
    await drainTimers();
    expect(view.result.current.editable).not.toBeNull();
    return view;
  };

  it('reads the recipe again from the server', async () => {
    const { result } = await renderLoaded(
      recipeMock({
        result: {
          data: {
            recipe: { id: RECIPE_ID, name: 'Stew' },
          },
        },
      }),
    );

    await expect(drained(() => result.current.reloadRecipe())).resolves.toBe(
      true,
    );
    expect(result.current.editable?.recipe.name).toBe('Stew');
  });

  // The device still holds the copy the save was refused against: filling the
  // form from it would reset it, edit lost and version still stale.
  it('says so when the recipe could not be re-read', async () => {
    const { result } = await renderLoaded(
      recipeMock({ error: new Error('Network request failed') }),
    );

    await expect(drained(() => result.current.reloadRecipe())).resolves.toBe(
      false,
    );
  });
});
