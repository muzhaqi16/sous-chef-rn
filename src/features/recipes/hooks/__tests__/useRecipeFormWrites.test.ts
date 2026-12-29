import { useState } from 'react';
import { act } from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import {
  aRecipe,
  aRecipeAnswer,
  noOtherRecipes,
} from '#/test-utils/builders/recipe';
import { theUnits, unitIdOf } from '#/test-utils/builders/reference';
import {
  EdgeServer,
  renderHookOnDevice,
  settled,
  type AnswerOf,
} from '#/test-utils/builders/renderOnDevice';
import type { Seed } from '#/test-utils/builders/seed';
import type {
  RecipeContent,
  RecipeLineContent,
  RecipePhoto,
} from '#features/recipes/domain/recipeContent';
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
import { translateIn } from '#i18n';
import { useStore } from '#store';
import { isRecord } from '#utils/isRecord';

const t = translateIn('recipes');

/**
 * An edit is one write: the fields and the ingredient list under the version
 * the edit opened on, so both land or neither does, and a refusal is reported
 * as the server gave it.
 */
const RECIPE_ID = 'recipe-1';

/** A line as the form sends it: nothing but its name unless stated. */
const line = (
  name: string,
  fields: Partial<RecipeLineContent> = {},
): RecipeLineContent => ({
  name,
  quantity: null,
  unitId: null,
  itemId: null,
  originalText: null,
  preparation: null,
  section: null,
  notes: null,
  isOptional: false,
  ...fields,
});

/** A recipe's whole content as the form sends it: blank unless stated. */
const contentOf = (fields: Partial<RecipeContent> = {}): RecipeContent => ({
  name: 'Bread',
  description: null,
  status: 'DRAFT',
  photo: null,
  videoUrl: null,
  servings: null,
  prepTimeMinutes: null,
  cookTimeMinutes: null,
  caloriesPerServing: null,
  difficulty: null,
  recipeCategory: null,
  cuisines: [],
  diets: [],
  healthGoals: [],
  intolerances: [],
  lines: [],
  steps: [],
  notes: null,
  tips: null,
  tags: [],
  originalAuthor: null,
  ...fields,
});

const ANA = anAccount({ id: 'author-1' });

/** A photo the form uploaded: its file on the device, and its upload's key. */
const PICKED = { uri: 'file:///picked.jpg', uploadKey: 'uploads/recipe-photo' };

const goOffline = () =>
  useStore.setState({ isOnline: false, apiReachable: null });

afterEach(() => {
  useStore.setState({ isOnline: true, apiReachable: null });
});

/**
 * The form's writes, over the recipe `open` names (none at first), and the
 * names and total times of the recipes Ana wrote.
 */
const renderWrites = (
  server: EdgeServer,
  { seed = [ANA], recipeId }: { seed?: Seed[]; recipeId?: string } = {},
) =>
  renderHookOnDevice(
    () => {
      const [opened, open] = useState(recipeId);
      const { authored } = useAuthoredRecipeList('author-1');
      return {
        open,
        mine: authored?.map(({ name }) => name),
        minutes: authored?.map(({ totalTimeMinutes }) => totalTimeMinutes),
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
        ...contentOf({
          servings: 2,
          lines: [
            line('Flour', { quantity: 1.5, unitId: 'unit-cup' }),
            line('Salt'),
          ],
          steps: [{ text: 'Knead', section: 'Dough' }],
        }),
        source: null,
        sourceUrl: null,
      }),
    );
    act(() => writes.current.open(mintedId(server)));

    expect(outcome).toEqual({ status: 'ok' });
    expect(writes.current.mine).toEqual(['Bread']);
    expect(writes.current.recipeState).toBe('ready');
    expect(writes.current.editable).toMatchObject({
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

  it("sends a picked photo's upload, and shows the picked file until the stored one lands", async () => {
    const server = new EdgeServer().holds(CreateRecipeDocument);
    const writes = renderWrites(server, { seed: [ANA, noOtherRecipes()] });

    void writes.current.createRecipe({
      ...contentOf({ photo: PICKED }),
      source: null,
      sourceUrl: null,
    });
    await server.requested(CreateRecipeDocument);
    act(() => writes.current.open(mintedId(server)));

    expect(server.requestsFor(CreateRecipeDocument)).toMatchObject([
      { input: { media: { imageUploadKey: PICKED.uploadKey } } },
    ]);
    expect(writes.current.editable?.photo).toEqual({
      uri: PICKED.uri,
      uploadKey: null,
    });
  });

  it('opens a line with the amount, unit and catalog item it was given, an amount of no unit in pieces, offline', async () => {
    goOffline();
    const server = queueing();
    const writes = renderWrites(server, {
      seed: [ANA, noOtherRecipes(), theUnits('g', 'pc')],
    });

    await sent(() =>
      writes.current.createRecipe({
        ...contentOf({
          lines: [
            line('Flour', {
              quantity: 500,
              unitId: unitIdOf('g'),
              itemId: 'item-flour',
            }),
            line('Eggs', { quantity: 3 }),
            line('Salt'),
          ],
        }),
        source: null,
        sourceUrl: null,
      }),
    );
    act(() => writes.current.open(mintedId(server)));

    expect(
      writes.current.editable?.lines.map(({ name, quantity, unit, item }) => [
        name,
        quantity,
        unit?.id,
        item?.id,
      ]),
    ).toEqual([
      ['Flour', 500, unitIdOf('g'), 'item-flour'],
      ['Eggs', 3, unitIdOf('pc'), undefined],
      ['Salt', null, undefined, undefined],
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

  const BREAD_WITH_PHOTO = aRecipe({
    id: RECIPE_ID,
    name: 'Bread',
    photo: 'https://img.example/bread.jpg',
  });

  it('loads the form from the recipe the device holds, offline', () => {
    goOffline();
    const writes = renderWrites(new EdgeServer(), {
      seed: [ANA, BREAD],
      recipeId: RECIPE_ID,
    });

    expect(writes.current.recipeState).toBe('ready');
    expect(writes.current.editable?.name).toBe('Bread');
    expect(writes.current.editable?.lines.map(({ name }) => name)).toEqual([
      'Flour',
      'Salt',
    ]);
  });

  it('replaces the lines as a set and patches the fields, before the server answers', async () => {
    goOffline();
    const writes = renderWrites(queueing(), {
      seed: [ANA, BREAD],
      recipeId: RECIPE_ID,
    });

    const seen = writes.current.editable?.seen ?? null;

    const outcome = await sent(() =>
      writes.current.updateRecipe(RECIPE_ID, {
        content: contentOf({
          name: 'Rye bread',
          lines: [line('Rye flour', { quantity: 2 }), line('Water')],
        }),
        seen,
        linesUnread: false,
      }),
    );

    expect(outcome).toEqual({ status: 'ok' });
    expect(writes.current.editable?.name).toBe('Rye bread');
    expect(writes.current.editable?.lines.map(({ name }) => name)).toEqual([
      'Rye flour',
      'Water',
    ]);
  });

  /** An edit of the bread with this photo, sent to a server that holds it. */
  const editPhoto = async (photo: RecipePhoto | null) => {
    const server = new EdgeServer().holds(UpdateRecipeDocument);
    const writes = renderWrites(server, {
      seed: [ANA, BREAD_WITH_PHOTO],
      recipeId: RECIPE_ID,
    });
    void writes.current.updateRecipe(RECIPE_ID, {
      content: contentOf({ photo }),
      seen: writes.current.editable?.seen ?? null,
      linesUnread: false,
    });
    await server.requested(UpdateRecipeDocument);
    await act(async () => undefined);
    const [request] = server.requestsFor(UpdateRecipeDocument);
    return { writes, media: isRecord(request?.input) && request.input.media };
  };

  it('sends a newly picked photo, and shows its file before the server answers', async () => {
    const { writes, media } = await editPhoto(PICKED);

    expect(media).toMatchObject({ imageUploadKey: PICKED.uploadKey });
    expect(writes.current.editable?.photo).toEqual({
      uri: PICKED.uri,
      uploadKey: null,
    });
  });

  it('removes the photo, and shows none before the server answers', async () => {
    const { writes, media } = await editPhoto(null);

    expect(media).toMatchObject({ imageUploadKey: null });
    expect(writes.current.editable?.photo).toBeNull();
  });

  it('keeps the photo it has, saying nothing of it', async () => {
    const { writes, media } = await editPhoto({
      uri: 'https://img.example/bread.jpg',
      uploadKey: null,
    });

    expect(media).toMatchObject({ imageUploadKey: undefined });
    expect(writes.current.editable?.photo?.uri).toBe(
      'https://img.example/bread.jpg',
    );
  });

  // The API works a total out again from any time it is sent, which would drop
  // the resting time an author's total counts.
  it.each([
    ['leaves times it did not change unsaid', 10, 20, undefined, 90],
    [
      'sends times it changed, and shows the total they make',
      10,
      35,
      { prepTimeMinutes: 10, cookTimeMinutes: 35 },
      45,
    ],
    [
      'clears both times, and keeps the total',
      null,
      null,
      { prepTimeMinutes: null, cookTimeMinutes: null },
      90,
    ],
  ])('%s', async (_, prepTimeMinutes, cookTimeMinutes, timing, total) => {
    goOffline();
    const server = queueing();
    const writes = renderWrites(server, {
      seed: [
        ANA,
        noOtherRecipes(),
        aRecipe({
          id: RECIPE_ID,
          name: 'Bread',
          prepTimeMinutes: 10,
          cookTimeMinutes: 20,
          totalTimeMinutes: 90,
        }),
      ],
      recipeId: RECIPE_ID,
    });

    await sent(() =>
      writes.current.updateRecipe(RECIPE_ID, {
        content: contentOf({ prepTimeMinutes, cookTimeMinutes }),
        seen: writes.current.editable?.seen ?? null,
        linesUnread: false,
      }),
    );

    const [request] = server.requestsFor(UpdateRecipeDocument);
    expect(isRecord(request?.input) && request.input.timing).toEqual(timing);
    expect(writes.current.minutes).toEqual([total]);
  });

  // The form reopens from what the edit left: a line without them would send
  // neither next time, and the server would clear both.
  it('keeps a unit and a catalog item the recipe had not used, offline', async () => {
    goOffline();
    const writes = renderWrites(queueing(), {
      seed: [ANA, BREAD, theUnits('g')],
      recipeId: RECIPE_ID,
    });

    await sent(() =>
      writes.current.updateRecipe(RECIPE_ID, {
        content: contentOf({
          lines: [
            line('Flour', {
              quantity: 500,
              unitId: unitIdOf('g'),
              itemId: 'item-flour',
            }),
          ],
        }),
        seen: writes.current.editable?.seen ?? null,
        linesUnread: false,
      }),
    );

    expect(
      writes.current.editable?.lines.map(({ name, unit, item }) => ({
        name,
        unit: unit?.id,
        item: item?.id,
      })),
    ).toEqual([{ name: 'Flour', unit: unitIdOf('g'), item: 'item-flour' }]);
  });
});

describe('useRecipeFormWrites.updateRecipe', () => {
  /** The form's writes over recipe-1 as the server answered it, at version 3. */
  const opened = async (server: EdgeServer) => {
    server.answers(
      GetRecipeDocument,
      aRecipeAnswer({
        id: RECIPE_ID,
        name: 'Bread',
        version: 3,
        cookTimeMinutes: 40,
      }),
    );
    const writes = renderWrites(server, { recipeId: RECIPE_ID });
    await server.answered(GetRecipeDocument);
    const seen = writes.current.editable?.seen;
    if (!seen) throw new Error('the recipe was not read');
    return { writes, seen };
  };

  it('sends the whole form and its ingredient list in one write, at the version it opened on', async () => {
    const server = applying();
    const { writes, seen } = await opened(server);

    const outcome = await sent(() =>
      writes.current.updateRecipe(RECIPE_ID, {
        content: contentOf({
          description: 'A loaf',
          servings: 2,
          tags: ['easy'],
          diets: ['VEGAN'],
          lines: [
            line('Flour', { quantity: 2, unitId: 'unit-cup' }),
            line('Eggs', { quantity: 3 }),
          ],
          steps: [{ text: 'Knead', section: 'Dough' }],
        }),
        seen,
        linesUnread: false,
      }),
    );

    expect(outcome).toEqual({ status: 'ok' });
    // The answer restates the recipe's ingredients at the largest page.
    expect(server.requestsFor(UpdateRecipeDocument)).toEqual([
      {
        input: {
          id: RECIPE_ID,
          version: 3,
          name: 'Bread',
          description: 'A loaf',
          status: 'DRAFT',
          notes: null,
          tips: null,
          tags: ['easy'],
          attribution: { originalAuthor: null },
          ingredients: [
            {
              name: 'Flour',
              quantity: { value: 2, unit: { id: 'unit-cup' } },
              isOptional: false,
              sortOrder: 0,
            },
            {
              name: 'Eggs',
              quantity: { value: 3, unit: { symbol: 'pc' } },
              isOptional: false,
              sortOrder: 1,
            },
          ],
          instructions: [{ text: 'Knead', section: 'Dough' }],
          media: { videoUrl: null, imageUploadKey: null },
          metadata: { servings: 2, cuisines: [] },
          timing: { prepTimeMinutes: null, cookTimeMinutes: null },
          nutrition: { caloriesPerServing: null },
          dietary: { diets: ['VEGAN'], healthGoals: [], intolerances: [] },
        },
        ingredientsFirst: RECIPE_INGREDIENTS_PAGE_SIZE,
      },
    ]);
  });

  // An omitted field is left as it is, so a blank one is sent as a clear; the
  // API refuses to clear `name` and `servings`, which stay omitted.
  it('clears what the form left blank, and leaves the name and servings it cannot clear', async () => {
    const server = applying();
    const { writes, seen } = await opened(server);

    await sent(() =>
      writes.current.updateRecipe(RECIPE_ID, {
        content: contentOf({ name: '', servings: null }),
        seen,
        linesUnread: false,
      }),
    );

    expect(server.requestsFor(UpdateRecipeDocument)).toEqual([
      {
        input: {
          id: RECIPE_ID,
          version: 3,
          description: null,
          status: 'DRAFT',
          notes: null,
          tips: null,
          tags: [],
          attribution: { originalAuthor: null },
          ingredients: [],
          instructions: [],
          media: { videoUrl: null, imageUploadKey: null },
          metadata: { cuisines: [] },
          timing: { prepTimeMinutes: null, cookTimeMinutes: null },
          nutrition: { caloriesPerServing: null },
          dietary: { diets: [], healthGoals: [], intolerances: [] },
        },
        ingredientsFirst: RECIPE_INGREDIENTS_PAGE_SIZE,
      },
    ]);
  });

  // The list REPLACES the recipe's: the form of a recipe over the limit holds
  // one page of it, and would remove every ingredient past that page.
  it('sends nothing for the form of a recipe over the ingredient limit, and says why', async () => {
    const server = applying();
    const { writes, seen } = await opened(server);

    const outcome = await sent(() =>
      writes.current.updateRecipe(RECIPE_ID, {
        content: contentOf({ lines: [line('Flour', { quantity: 2 })] }),
        seen,
        linesUnread: true,
      }),
    );

    expect(outcome).toEqual({
      status: 'rejected',
      failure: {
        code: null,
        field: null,
        fieldPath: null,
        title: t('labels.error'),
        body: "This recipe has more than 100 ingredients, so it can't be saved in full. Nothing was changed.",
      },
    });
    expect(server.requestsFor(UpdateRecipeDocument)).toEqual([]);
  });

  it('reports the refusal the server gave, on its field', async () => {
    const { writes, seen } = await opened(
      answering({
        __typename: 'ValidationError',
        code: ErrorCode.ValidationFailed,
        message: 'nope',
        issues: [{ path: 'name' }],
      }),
    );

    const outcome = await sent(() =>
      writes.current.updateRecipe(RECIPE_ID, {
        content: contentOf(),
        seen,
        linesUnread: false,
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

  // The API refuses an edit that states no version, so one whose form never
  // read the recipe, or read another, is not sent at all.
  it('fails an edit whose form never read the recipe, without sending it', async () => {
    const server = applying();
    const { writes, seen } = await opened(server);

    const unread = await sent(() =>
      writes.current.updateRecipe(RECIPE_ID, {
        content: contentOf(),
        seen: null,
        linesUnread: false,
      }),
    );
    const another = await sent(() =>
      writes.current.updateRecipe('recipe-2', {
        content: contentOf(),
        seen,
        linesUnread: false,
      }),
    );

    const failure = {
      status: 'rejected',
      failure: expect.objectContaining({
        field: null,
        fieldPath: null,
        body: t('recipes.updateRecipeFailed'),
      }),
    };
    expect(unread).toEqual(failure);
    expect(another).toEqual(failure);
    expect(server.requestsFor(UpdateRecipeDocument)).toEqual([]);
  });

  it('reports an edit made elsewhere since the form loaded', async () => {
    const { writes, seen } = await opened(
      answering({
        __typename: 'ConflictError',
        code: ErrorCode.VersionConflict,
        message: 'stale',
      }),
    );

    const outcome = await sent(() =>
      writes.current.updateRecipe(RECIPE_ID, {
        content: contentOf(),
        seen,
        linesUnread: false,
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
    expect(writes.current.editable?.name).toBe('Bread');
    return { server, writes };
  };

  const reloaded = async (
    writes: Awaited<ReturnType<typeof loaded>>['writes'],
  ) => {
    let read = false;
    await act(async () => {
      const outcome = await writes.current.reloadRecipe();
      read = outcome !== null && !outcome.error;
    });
    return read;
  };

  it('reads the recipe again from the server, and shows what it read', async () => {
    const { server, writes } = await loaded();
    server.answers(
      GetRecipeDocument,
      aRecipeAnswer({ id: RECIPE_ID, name: 'Rye bread', version: 2 }),
    );

    expect(await reloaded(writes)).toBe(true);
    await settled();

    expect(server.requestsFor(GetRecipeDocument)).toHaveLength(2);
    expect(writes.current.editable?.name).toBe('Rye bread');
  });

  // The device still holds the copy the save was refused against: filling the
  // form from it would reset it, edit lost and version still stale.
  it('says so when the recipe could not be re-read', async () => {
    const { server, writes } = await loaded();
    server.fails(GetRecipeDocument, new Error('Network request failed'));

    expect(await reloaded(writes)).toBe(false);
  });
});
