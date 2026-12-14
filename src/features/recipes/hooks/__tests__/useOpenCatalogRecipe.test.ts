import { act } from '@testing-library/react-native';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { RECIPE_INGREDIENTS_PAGE_SIZE } from '#domain/recipeIngredientsPaging';
import type { CatalogRecipeHint } from '#features/recipes/domain/recipeTarget';
import { OpenCatalogRecipeDocument } from '#features/recipes/graphql/recipe.generated';
import { TopLevelErrorCode } from '#graphql/generated/schemaTypes';
import {
  catalogHintOf,
  useOpenCatalogRecipe,
  type OpenedCatalogRecipe,
} from '../useOpenCatalogRecipe';

const HINT: CatalogRecipeHint = {
  provider: 'SPOONACULAR',
  externalId: '716429',
  name: 'Pasta with Garlic',
  imageUrl: 'https://img.spoonacular.com/recipes/716429-556x370.jpg',
};

/** A server that brings the recipe in as `recipe-1`. */
const opens = () =>
  new EdgeServer().answers(OpenCatalogRecipeDocument, {
    upsertExternalRecipe: {
      __typename: 'UpsertExternalRecipePayload',
      recipe: { id: 'recipe-1' },
    },
  });

async function open(
  hint: CatalogRecipeHint,
  server: EdgeServer = opens(),
): Promise<OpenedCatalogRecipe> {
  const { result } = renderHookOnDevice(() => useOpenCatalogRecipe(), {
    link: server.link,
  });
  let opened: OpenedCatalogRecipe | undefined;
  await act(async () => {
    opened = await result.current.openCatalogRecipe(hint);
  });
  if (!opened) throw new Error('openCatalogRecipe did not settle');
  return opened;
}

/** What the open sent as its input. */
const sentInput = (server: EdgeServer) =>
  server.requestsFor(OpenCatalogRecipeDocument)[0]?.input;

describe('useOpenCatalogRecipe', () => {
  it('names the recipe by provider and id, with the row hints', async () => {
    const server = opens();

    const opened = await open(HINT, server);

    expect(server.requestsFor(OpenCatalogRecipeDocument)).toEqual([
      {
        input: {
          source: 'SPOONACULAR',
          externalId: '716429',
          name: 'Pasta with Garlic',
          imageUrl: HINT.imageUrl,
        },
        // The answer is what the detail screen reads, at the largest page.
        ingredientsFirst: RECIPE_INGREDIENTS_PAGE_SIZE,
      },
    ]);
    expect(opened).toEqual({ opened: true, recipeId: 'recipe-1' });
  });

  // The hit came from the API, so its image is already on the provider's host.
  it('sends the image hint as the hit gave it', async () => {
    const server = opens();

    await open(
      { ...HINT, imageUrl: 'https://cdn.example.com/pasta.jpg' },
      server,
    );

    expect(sentInput(server)).toMatchObject({
      imageUrl: 'https://cdn.example.com/pasta.jpg',
    });
  });

  it('sends a hint without an image without one', async () => {
    const server = opens();

    await open({ ...HINT, imageUrl: undefined }, server);

    expect(sentInput(server)).toEqual(
      expect.not.objectContaining({ imageUrl: expect.anything() }),
    );
  });

  // The API refuses a name over 200 characters, which would fail the open.
  it('cuts a name longer than the API takes', async () => {
    const server = opens();

    await open({ ...HINT, name: 'a'.repeat(250) }, server);

    expect(sentInput(server)).toMatchObject({ name: 'a'.repeat(200) });
  });

  it('reads a removed recipe as not found', async () => {
    const opened = await open(
      HINT,
      new EdgeServer().answers(OpenCatalogRecipeDocument, {
        upsertExternalRecipe: { __typename: 'NotFoundError' },
      }),
    );

    expect(opened).toEqual({ opened: false, failure: 'Recipe not found' });
  });

  it('says why when the day’s new-recipe allowance is spent', async () => {
    const opened = await open(
      HINT,
      new EdgeServer().fails(OpenCatalogRecipeDocument, {
        message: 'Too many new recipes today',
        extensions: {
          code: TopLevelErrorCode.RateLimitExceeded,
          retryAfter: 3600,
        },
      }),
    );

    expect(opened).toEqual({
      opened: false,
      failure:
        "You've opened a lot of new recipes today. Try this one tomorrow; recipes you've opened before still open.",
    });
  });

  it('fails in the app’s own words when the API cannot be reached', async () => {
    const opened = await open(
      HINT,
      new EdgeServer().fails(
        OpenCatalogRecipeDocument,
        new Error('network down'),
      ),
    );

    expect(opened.opened).toBe(false);
    expect(opened).not.toEqual(
      expect.objectContaining({
        failure: expect.stringContaining('network down'),
      }),
    );
  });
});

describe('catalogHintOf', () => {
  it('names a hit by its provider and the provider’s id', () => {
    expect(
      catalogHintOf({
        provider: 'SPOONACULAR',
        providerRecipeId: '716429',
        name: 'Pasta with Garlic',
        imageUrl: 'https://img.spoonacular.com/recipes/716429-556x370.jpg',
      }),
    ).toEqual(HINT);
  });

  it('carries no image for a hit without one', () => {
    expect(
      catalogHintOf({
        provider: 'SPOONACULAR',
        providerRecipeId: '716429',
        name: 'Pasta with Garlic',
        imageUrl: null,
      }),
    ).toEqual({ ...HINT, imageUrl: undefined });
  });
});
