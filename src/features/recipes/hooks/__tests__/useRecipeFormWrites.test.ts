import { useState } from 'react';
import { act } from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import {
  aRecipe,
  aRecipeAnswer,
  noOtherRecipes,
} from '#/test-utils/builders/recipe';
import {
  EdgeServer,
  renderHookOnDevice,
  type AnswerOf,
} from '#/test-utils/builders/renderOnDevice';
import type { Seed } from '#/test-utils/builders/seed';
import {
  useRecipeFormWrites,
  type RecipeWriteOutcome,
} from '#features/recipes/hooks/useRecipeFormWrites';
import {
  CreateRecipeDocument,
  GetRecipeDocument,
  UpdateRecipeDocument,
} from '#features/recipes/graphql/recipe.generated';
import { useAuthoredRecipeList } from '#features/recipes/offline/recipeData';
import { ErrorCode } from '#graphql/generated/schemaTypes';
import { RECIPE_INGREDIENTS_PAGE_SIZE } from '#domain/recipeIngredientsPaging';
import { t } from '#i18n';
import { useStore } from '#store';
import { isRecord } from '#utils/isRecord';

/**
 * An edit is one write: the fields and the ingredient list under the version,
 * so both land or neither does, and a refusal is reported as the server gave it.
 */
const RECIPE_ID = 'recipe-1';

const ANA = anAccount({ id: 'author-1' });

const goOffline = () =>
  useStore.setState({ isOnline: false, apiReachable: null });

afterEach(() => {
  useStore.setState({ isOnline: true, apiReachable: null });
});

/**
 * The form's writes, over the recipe `open` names (none at first), and the
 * names of the recipes Ana wrote.
 */
const renderWrites = (
  server: EdgeServer,
  { seed = [ANA], recipeId }: { seed?: Seed[]; recipeId?: string } = {},
) =>
  renderHookOnDevice(
    () => {
      const [opened, open] = useState(recipeId);
      return {
        open,
        mine: useAuthoredRecipeList('author-1')?.map(({ name }) => name),
        ...useRecipeFormWrites(opened),
      };
    },
    { seed, link: server.link },
  ).result;

/** What a write the form sends comes to, once what it changed has rendered. */
const sent = async (write: () => Promise<RecipeWriteOutcome>) => {
  let outcome: RecipeWriteOutcome | undefined;
  await act(async () => {
    outcome = await write();
  });
  return outcome;
};

/** The id the device minted for the first recipe it sent. */
const mintedId = (server: EdgeServer) => {
  const [input] = server
    .requestsFor(CreateRecipeDocument)
    .map(request => request.input);
  return isRecord(input) && typeof input.id === 'string' ? input.id : '';
};

// The offline queue answers a write it keeps with a null payload.
const queueing = () =>
  new EdgeServer()
    .answers(CreateRecipeDocument, { createRecipe: null })
    .answers(UpdateRecipeDocument, { updateRecipe: null });

/** The server answering every edit with `updateRecipe`. */
const answering = (
  updateRecipe: AnswerOf<typeof UpdateRecipeDocument>['updateRecipe'],
) => new EdgeServer().answers(UpdateRecipeDocument, { updateRecipe });

const applying = () =>
  answering({
    __typename: 'UpdateRecipePayload',
    recipe: { id: RECIPE_ID },
  });

describe('useRecipeFormWrites.createRecipe', () => {
  it("lists the new recipe as Ana's and opens it with its lines at once, offline", async () => {
    goOffline();
    const server = queueing();
    const writes = renderWrites(server, { seed: [ANA, noOtherRecipes()] });
    expect(writes.current.mine).toEqual([]);

    const outcome = await sent(() =>
      writes.current.createRecipe({
        name: 'Bread',
        metadata: { servings: 2 },
        ingredients: [
          { name: 'Flour', quantity: '1 1/2', sortOrder: 0 },
          { name: 'Salt', sortOrder: 1 },
        ],
        instructions: [{ text: 'Knead' }],
      }),
    );
    act(() => writes.current.open(mintedId(server)));

    expect(outcome).toEqual({ status: 'ok' });
    expect(writes.current.mine).toEqual(['Bread']);
    expect(writes.current.recipeState).toBe('ready');
    expect(writes.current.editable?.recipe).toMatchObject({
      name: 'Bread',
      servings: 2,
    });
    expect(
      writes.current.editable?.lines.map(({ name, quantity }) => ({
        name,
        quantity,
      })),
    ).toEqual([
      { name: 'Flour', quantity: 1.5 },
      { name: 'Salt', quantity: null },
    ]);
  });
});

describe('useRecipeFormWrites, an edit of a held recipe', () => {
  const BREAD = aRecipe({
    id: RECIPE_ID,
    name: 'Bread',
    lines: [
      { id: 'l-1', name: 'Flour' },
      { id: 'l-2', name: 'Salt' },
    ],
  });

  it('loads the form from the recipe the device holds, offline', () => {
    goOffline();
    const writes = renderWrites(new EdgeServer(), {
      seed: [ANA, BREAD],
      recipeId: RECIPE_ID,
    });

    expect(writes.current.recipeState).toBe('ready');
    expect(writes.current.editable?.recipe.name).toBe('Bread');
    expect(writes.current.editable?.lines.map(line => line.id)).toEqual([
      'l-1',
      'l-2',
    ]);
  });

  it('replaces the lines as a set and patches the fields, before the server answers', async () => {
    goOffline();
    const writes = renderWrites(queueing(), {
      seed: [ANA, BREAD],
      recipeId: RECIPE_ID,
    });

    const outcome = await sent(() =>
      writes.current.updateRecipe(RECIPE_ID, {
        version: 1,
        ingredientsUnread: false,
        name: 'Rye bread',
        ingredients: [
          { name: 'Rye flour', quantity: 2, sortOrder: 0 },
          { name: 'Water', sortOrder: 1 },
        ],
      }),
    );

    expect(outcome).toEqual({ status: 'ok' });
    expect(writes.current.editable?.recipe.name).toBe('Rye bread');
    const lines = writes.current.editable?.lines ?? [];
    expect(lines.map(line => line.name)).toEqual(['Rye flour', 'Water']);
    expect(lines.map(line => line.id)).not.toContain('l-1');
    expect(lines.map(line => line.id)).not.toContain('l-2');
  });
});

describe('useRecipeFormWrites.updateRecipe', () => {
  it('sends the fields and the ingredient list in one write', async () => {
    const server = applying();
    const writes = renderWrites(server);
    const ingredients = [{ name: 'Flour', quantity: 2, sortOrder: 0 }];

    const outcome = await sent(() =>
      writes.current.updateRecipe(RECIPE_ID, {
        version: 3,
        ingredientsUnread: false,
        name: 'Bread',
        ingredients,
      }),
    );

    expect(outcome).toEqual({ status: 'ok' });
    // The answer restates the recipe's ingredients at the largest page.
    expect(server.requestsFor(UpdateRecipeDocument)).toEqual([
      {
        input: { id: RECIPE_ID, version: 3, name: 'Bread', ingredients },
        ingredientsFirst: RECIPE_INGREDIENTS_PAGE_SIZE,
      },
    ]);
  });

  // The list REPLACES the recipe's: the form of a recipe over the limit holds
  // one page of it, and would remove every ingredient past that page.
  it('sends nothing for the form of a recipe over the ingredient limit, and says why', async () => {
    const server = applying();
    const writes = renderWrites(server);

    const outcome = await sent(() =>
      writes.current.updateRecipe(RECIPE_ID, {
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
    expect(server.requestsFor(UpdateRecipeDocument)).toEqual([]);
  });

  it('reports the refusal the server gave, on its field', async () => {
    const writes = renderWrites(
      answering({
        __typename: 'ValidationError',
        code: ErrorCode.ValidationFailed,
        message: 'nope',
        issues: [{ path: 'name' }],
      }),
    );

    const outcome = await sent(() =>
      writes.current.updateRecipe(RECIPE_ID, {
        version: 3,
        ingredientsUnread: false,
      }),
    );

    // `name` has no `errors.field` entry, so the body is the caller's fallback.
    expect(outcome).toEqual({
      status: 'rejected',
      failure: expect.objectContaining({
        code: ErrorCode.ValidationFailed,
        field: 'name',
        body: t('recipes.updateRecipeFailed'),
      }),
    });
  });

  // The API refuses an edit that states no version, so one the form never read
  // is not sent at all.
  it('fails an edit whose version the form never read, without sending it', async () => {
    const server = applying();
    const writes = renderWrites(server);

    const outcome = await sent(() =>
      writes.current.updateRecipe(RECIPE_ID, {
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
    expect(server.requestsFor(UpdateRecipeDocument)).toEqual([]);
  });

  it('reports an edit made elsewhere since the form loaded', async () => {
    const writes = renderWrites(
      answering({
        __typename: 'ConflictError',
        code: ErrorCode.VersionConflict,
        message: 'stale',
      }),
    );

    const outcome = await sent(() =>
      writes.current.updateRecipe(RECIPE_ID, {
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
  /** The form of a recipe the device does not hold, loaded from the server. */
  const loaded = async () => {
    const server = new EdgeServer().answers(
      GetRecipeDocument,
      aRecipeAnswer({ id: RECIPE_ID, name: 'Bread' }),
    );
    const writes = renderWrites(server, { recipeId: RECIPE_ID });
    await server.answered(GetRecipeDocument);
    expect(writes.current.editable?.recipe.name).toBe('Bread');
    return { server, writes };
  };

  const reloaded = async (
    writes: Awaited<ReturnType<typeof loaded>>['writes'],
  ) => {
    let read: boolean | undefined;
    await act(async () => {
      read = await writes.current.reloadRecipe();
    });
    return read;
  };

  it('reads the recipe again from the server', async () => {
    const { server, writes } = await loaded();

    expect(await reloaded(writes)).toBe(true);
    expect(server.requestsFor(GetRecipeDocument)).toHaveLength(2);
  });

  // The device still holds the copy the save was refused against: filling the
  // form from it would reset it, edit lost and version still stale.
  it('says so when the recipe could not be re-read', async () => {
    const { server, writes } = await loaded();
    server.fails(GetRecipeDocument, new Error('Network request failed'));

    expect(await reloaded(writes)).toBe(false);
  });
});
