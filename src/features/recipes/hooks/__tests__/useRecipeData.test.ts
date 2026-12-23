import { ApolloLink } from '@apollo/client';
import { act } from '@testing-library/react-native';
import { getOperationAST, type DocumentNode } from 'graphql';
import { Observable } from 'rxjs';
import { aRefusal } from '#/test-utils/builders/edgeServer';
import {
  aRecipe,
  aRecipeAnswer,
  aRemovedRecipe,
  theSaves,
  type RecipeSeed,
} from '#/test-utils/builders/recipe';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import type { Seed } from '#/test-utils/builders/seed';
import type { CatalogFetchStatus } from '#entities/recipe/domain/recipe';
import {
  GetRecipeDocument,
  RecipeFiguresDocument,
} from '#features/recipes/graphql/recipe.generated';
import { RECIPE_INGREDIENTS_PAGE_SIZE } from '#domain/recipeIngredientsPaging';
import {
  Diet,
  ExternalSource,
  Intolerance,
  TopLevelErrorCode,
} from '#graphql/generated/schemaTypes';
import { Telemetry } from '#services/telemetry';
import { useStore } from '#store';
import { useRecipeData, type UseRecipeDataParams } from '../useRecipeData';
import type { CatalogRecipeHint } from '#features/recipes/domain/recipeTarget';

const HINT: CatalogRecipeHint = {
  provider: ExternalSource.Spoonacular,
  externalId: '716429',
  name: 'Pasta with Garlic',
  imageUrl: 'https://img.spoonacular.com/recipes/716429-556x370.jpg',
};

const NO_PARAMS: UseRecipeDataParams = {
  recipeId: undefined,
  hint: undefined,
  openFailure: null,
};

/** Where requests go, and how a test awaits a document's first answer. */
interface Network {
  link: ApolloLink;
  answered(document: DocumentNode): Promise<void>;
}

/** A network that answers nothing: every request fails as offline does. */
function unreachable(): Network {
  const told = new Map<string, () => void>();
  const failures = new Map<string, Promise<void>>();
  const failureOf = (name: string) => {
    const known = failures.get(name);
    if (known) return known;
    const failure = new Promise<void>(resolve => told.set(name, resolve));
    failures.set(name, failure);
    return failure;
  };
  const nameOf = (document: DocumentNode) =>
    getOperationAST(document)?.name?.value ?? '';
  return {
    link: new ApolloLink(
      operation =>
        new Observable(observer => {
          observer.error(new Error('Network request failed'));
          void failureOf(operation.operationName ?? '');
          told.get(operation.operationName ?? '')?.();
        }),
    ),
    answered: document => act(() => failureOf(nameOf(document))),
  };
}

function renderData(
  params: Partial<UseRecipeDataParams>,
  {
    seed = [],
    network = new EdgeServer(),
  }: { seed?: Seed[]; network?: Network } = {},
) {
  const rendered = renderHookOnDevice(
    () => useRecipeData({ ...NO_PARAMS, ...params }),
    { seed, link: network.link },
  );
  return {
    ...rendered,
    answered: (document: DocumentNode) => network.answered(document),
  };
}

/** A recipe no held scope reaches, as the server answers it. */
async function renderAnswered(seed: RecipeSeed, answer = aRecipeAnswer(seed)) {
  const server = new EdgeServer().answers(GetRecipeDocument, answer);
  const rendered = renderData({ recipeId: seed.id }, { network: server });
  await rendered.answered(GetRecipeDocument);
  return { server, ...rendered };
}

/** A recipe the device holds, read with no answer from the server. */
const renderHeld = (seed: RecipeSeed, ...more: Seed[]) =>
  renderData({ recipeId: seed.id }, { seed: [aRecipe(seed), ...more] });

afterEach(() => {
  useStore.setState({ isOnline: true, apiReachable: null });
});

describe('useRecipeData', () => {
  describe('a recipe no held scope reaches', () => {
    it('shows what the server answers, read in one request at the largest page', async () => {
      const { server, result } = await renderAnswered({
        id: 'r1',
        name: 'Pasta Carbonara',
        servings: 2,
        totalTimeMinutes: 30,
        description: 'Classic Italian',
        photo: 'https://example.com/pasta.jpg',
      });

      expect(result.current.displayData).toMatchObject({
        title: 'Pasta Carbonara',
        servings: 2,
        readyInMinutes: 30,
        summary: 'Classic Italian',
        image: 'https://example.com/pasta.jpg',
        details: 'complete',
      });
      expect(result.current.backendRecipe?.id).toBe('r1');
      expect(result.current.error).toBeNull();
      expect(server.requestsFor(GetRecipeDocument)).toEqual([
        { id: 'r1', ingredientsFirst: RECIPE_INGREDIENTS_PAGE_SIZE },
      ]);
    });

    it('waits on the recipe itself once its id is known, over the row it was opened from', async () => {
      const server = new EdgeServer();
      const { result } = renderData(
        { recipeId: 'r1', hint: HINT },
        { network: server },
      );
      await server.receives(GetRecipeDocument);

      expect(result.current.displayData).toBeNull();
      expect(result.current.loading).toBe(true);
    });

    it("prefers the server's recipe over the row it was opened from", async () => {
      const server = new EdgeServer().answers(
        GetRecipeDocument,
        aRecipeAnswer({ id: 'r1', name: 'API', catalog: 'SYNCED' }),
      );
      const { result, answered } = renderData(
        { recipeId: 'r1', hint: HINT },
        { network: server },
      );

      await answered(GetRecipeDocument);

      expect(result.current.displayData?.title).toBe('API');
      expect(result.current.loading).toBe(false);
    });

    it('reads one page of a recipe over the ingredient limit, again on a pull, and leaves it marked', async () => {
      const seed = {
        id: 'r1',
        lines: [
          { id: 'i1', name: 'Leek' },
          { id: 'i2', name: 'Stock' },
        ],
      };
      const { server, result } = await renderAnswered(
        seed,
        aRecipeAnswer(seed, { more: true }),
      );
      const shownIds = () =>
        result.current.displayData?.ingredients.map(line => line.id);

      expect(shownIds()).toEqual(['i1', 'i2']);
      expect(result.current.linesUnread).toBe(true);

      await act(() => result.current.refetch());

      const onePage = {
        id: 'r1',
        ingredientsFirst: RECIPE_INGREDIENTS_PAGE_SIZE,
      };
      expect(server.requestsFor(GetRecipeDocument)).toEqual([onePage, onePage]);
      expect(shownIds()).toEqual(['i1', 'i2']);
      expect(result.current.linesUnread).toBe(true);
    });

    it('reports a failed read online, whatever the row it was opened from shows', async () => {
      const { result, answered } = renderData(
        { recipeId: 'r1', hint: HINT },
        { network: unreachable() },
      );

      await answered(GetRecipeDocument);

      expect(result.current.error).not.toBeNull();
      expect(result.current.displayData).toBeNull();
    });

    it('shows what a catalog row named, offline', () => {
      useStore.setState({ isOnline: false, apiReachable: null });
      const { result } = renderData({
        hint: { name: 'Lentil dal', imageUrl: 'https://img/dal.jpg' },
        openFailure: 'Not available offline',
      });

      expect(result.current.displayData).toMatchObject({
        title: 'Lentil dal',
        image: 'https://img/dal.jpg',
        details: 'held',
      });
      expect(result.current.error).toBeNull();
    });
  });

  describe('a recipe the device holds', () => {
    it('opens offline from its row and its lines, in order', () => {
      useStore.setState({ isOnline: false, apiReachable: null });
      const { result } = renderHeld({
        id: 'r1',
        name: 'Leek soup',
        servings: 2,
        lines: [
          { id: 'l1', name: 'Leek' },
          { id: 'l2', name: 'Stock' },
        ],
      });

      expect(result.current.displayData).toMatchObject({
        title: 'Leek soup',
        servings: 2,
        details: 'complete',
      });
      expect(result.current.lines.map(line => line.id)).toEqual(['l1', 'l2']);
      expect(result.current.error).toBeNull();
      expect(result.current.loading).toBe(false);
    });

    it("shows a line's own photo, else its catalog item's", () => {
      const { result } = renderHeld({
        id: 'r1',
        lines: [
          {
            id: 'own',
            name: 'Leek',
            photo: 'https://img/leek.jpg',
            item: { id: 'item-leek', photo: 'https://img/item-leek.jpg' },
          },
          {
            id: 'item',
            name: 'Stock',
            item: { id: 'item-stock', photo: 'https://img/item-stock.jpg' },
          },
          { id: 'none', name: 'Salt' },
        ],
      });

      expect(result.current.lines.map(line => line.imageUrl)).toEqual([
        'https://img/leek.jpg',
        'https://img/item-stock.jpg',
        null,
      ]);
    });

    it('wins over the server, which brings only its figures for the lines', async () => {
      const server = new EdgeServer().answers(RecipeFiguresDocument, {
        recipe: {
          id: 'r1',
          ingredientsConnection: {
            edges: [
              {
                node: {
                  id: 'l1',
                  estimatedTotal: { amount: '2.5', currencyCode: 'EUR' },
                  convertedQuantity: null,
                },
              },
            ],
            pageInfo: { hasNextPage: false, endCursor: null },
          },
        },
      });
      const { result, answered } = renderData(
        { recipeId: 'r1' },
        {
          seed: [
            aRecipe({
              id: 'r1',
              name: 'Held name',
              lines: [{ id: 'l1', name: 'Leek' }],
            }),
          ],
          network: server,
        },
      );

      await answered(RecipeFiguresDocument);

      expect(result.current.lines[0]?.estimatedPrice).toMatchObject({
        amount: 2.5,
        currencyCode: 'EUR',
      });
      expect(result.current.displayData?.title).toBe('Held name');
      expect(result.current.lines[0]?.name).toBe('Leek');
      expect(server.requestsFor(GetRecipeDocument)).toEqual([]);
    });

    // A line with no figures shows none, so the screen cannot tell the failure
    // from an empty answer: it is reported instead.
    it('reports a failed read of its figures, and shows its lines without them', async () => {
      jest.mocked(Telemetry.increment).mockClear();
      const server = new EdgeServer().fails(
        RecipeFiguresDocument,
        aRefusal(TopLevelErrorCode.InternalServerError),
      );
      const { result, answered } = renderData(
        { recipeId: 'r1' },
        {
          seed: [aRecipe({ id: 'r1', lines: [{ id: 'l1', name: 'Leek' }] })],
          network: server,
        },
      );

      await answered(RecipeFiguresDocument);

      expect(Telemetry.increment).toHaveBeenCalledWith(
        'apollo_client_errors_total',
        1,
        {
          operation: getOperationAST(RecipeFiguresDocument)?.name?.value,
          type: 'graphql',
        },
      );
      expect(result.current.error).toBeNull();
      expect(result.current.lines.map(line => line.estimatedPrice)).toEqual([
        null,
      ]);
    });

    it('is not found once the device removed it, whatever the server answers', () => {
      const server = new EdgeServer().answers(
        GetRecipeDocument,
        aRecipeAnswer({ id: 'r1', name: 'Answered name' }),
      );
      const { result } = renderData(
        { recipeId: 'r1' },
        { seed: [aRemovedRecipe('r1')], network: server },
      );

      expect(result.current.displayData).toBeNull();
      expect(result.current.backendRecipe).toBeUndefined();
      expect(result.current.error).toBe('Recipe not found');
    });

    it("shows the person's save as it lands, and then its notes and rating", () => {
      const { result } = renderHeld({ id: 'r1' }, theSaves());
      expect(result.current.savedDetails).toBeNull();

      act(() => theSaves({ recipeId: 'r1', notes: 'Less salt' }).land());
      expect(result.current.savedDetails?.notes).toBe('Less salt');

      act(() =>
        theSaves({
          recipeId: 'r1',
          notes: 'Less salt',
          personalRating: 4,
        }).land(),
      );
      expect(result.current.savedDetails?.personalRating).toBe(4);
    });
  });

  describe('what the page shows of it', () => {
    it.each([
      [
        "an import's tags without the site's page data",
        'https://www.delish.com/lava-cake',
        ['Dessert', 'Gluten-free'],
      ],
      [
        'every tag of a recipe its author typed',
        null,
        [
          'content-type: Recipe',
          'contentId: 0cc62187',
          'Dessert',
          'Gluten-free',
        ],
      ],
    ])('shows %s', (_, sourceUrl, shown) => {
      const { result } = renderHeld({
        id: 'r1',
        sourceUrl,
        tags: [
          'content-type: Recipe',
          'contentId: 0cc62187',
          'Dessert',
          'Gluten-free',
        ],
      });

      expect(result.current.displayData?.tags).toEqual(shown);
    });

    it.each([
      [{ pendingEdit: true, lastEdit: { status: 'PENDING' } }, true, undefined],
      [
        { lastEdit: { status: 'REJECTED', note: 'Keep the original photo.' } },
        false,
        'Keep the original photo.',
      ],
      [{ lastEdit: { status: 'APPROVED', note: 'Thanks' } }, false, undefined],
    ] as const)(
      "the author's edit %j: pending %s, rejected with %s",
      (edit, hasPendingRevision, revisionRejectionNote) => {
        const { result } = renderHeld({ id: 'r1', ...edit });

        expect(result.current.displayData).toMatchObject({
          hasPendingRevision,
          revisionRejectionNote,
        });
      },
    );

    it.each([
      [
        { healthScore: null, diets: [], freeOf: [] },
        {
          healthScore: undefined,
          vegetarian: false,
          vegan: false,
          glutenFree: false,
          dairyFree: false,
        },
      ],
      [
        {
          healthScore: 75,
          diets: [Diet.Vegetarian, Diet.GlutenFree],
          freeOf: [Intolerance.Dairy],
        },
        {
          healthScore: 75,
          vegetarian: true,
          vegan: false,
          glutenFree: true,
          dairyFree: true,
        },
      ],
    ])('reads the health score and diet chips of %j', (recorded, shown) => {
      const { result } = renderHeld({ id: 'r1', ...recorded });

      expect(result.current.displayData).toMatchObject(shown);
    });

    // A member newer than this build's union; the cast is the point.
    const newerStatus: string = 'REFETCHING';
    it.each([
      ['SYNCED', 'complete'],
      ['CLIENT_SUPPLIED', 'complete'],
      ['PENDING', 'pending'],
      ['NOT_FOUND', 'unavailable'],
      [newerStatus as CatalogFetchStatus, 'complete'],
    ] as const)('a catalog recipe %s reads as %s', (catalog, details) => {
      const { result } = renderHeld({ id: 'r1', catalog });

      expect(result.current.displayData?.details).toBe(details);
    });

    it.each([
      ['Foodista.com – The Cooking Encyclopedia Everyone Can Edit', 'Foodista'],
      ['Saveur', 'Saveur'],
      ['foodista', 'Foodista.com'],
      ['foodnetwork.com', 'Food Network'],
    ])(
      'leaves out the author "%s", which "%s" already credits',
      (author, source) => {
        const { result } = renderHeld({
          id: 'r1',
          originalAuthor: author,
          source,
        });

        expect(result.current.displayData?.originalAuthor).toBeUndefined();
        expect(result.current.displayData?.sourceName).toBe(source);
      },
    );

    it.each([
      ['Jen West', 'Pink When'],
      ['Nonna', null],
      ['Nonna', '—'],
    ])('keeps the author "%s" beside a source of %s', (author, source) => {
      const { result } = renderHeld({
        id: 'r1',
        originalAuthor: author,
        source,
      });

      expect(result.current.displayData?.originalAuthor).toBe(author);
    });
  });

  describe('a catalog recipe still being opened', () => {
    it('shows the row’s name and image while its id is on the way', () => {
      const { result } = renderData({ hint: HINT });

      expect(result.current.displayData).toEqual({
        title: 'Pasta with Garlic',
        image: HINT.imageUrl,
        ingredients: [],
        dataAttributions: [],
        hasPendingRevision: false,
        details: 'opening',
      });
      expect(result.current.loading).toBe(true);
      expect(result.current.error).toBeNull();
    });

    it('waits without a title when the row gave none', () => {
      const { result } = renderData({ hint: {} });

      expect(result.current.displayData).toBeNull();
      expect(result.current.loading).toBe(true);
    });

    it('says why the recipe could not be opened', () => {
      const { result } = renderData({
        hint: HINT,
        openFailure: 'Recipe not found',
      });

      expect(result.current.error).toBe('Recipe not found');
      expect(result.current.displayData).toBeNull();
      expect(result.current.loading).toBe(false);
    });

    it('reports "Recipe not found" with neither an id nor a hint', () => {
      const { result } = renderData({});

      expect(result.current.error).toBe('Recipe not found');
      expect(result.current.displayData).toBeNull();
      expect(result.current.loading).toBe(false);
    });
  });

  // `skipToken` keeps serving the last run's data, error and variables.
  describe('an id cleared while its read is skipped', () => {
    const ROW: CatalogRecipeHint = {
      provider: ExternalSource.Spoonacular,
      externalId: 'x',
      name: 'Row',
    };

    const openThenClear = async (network: Network) => {
      let params: UseRecipeDataParams = { ...NO_PARAMS, recipeId: 'r1' };
      const rendered = renderHookOnDevice(() => useRecipeData(params), {
        link: network.link,
      });
      await network.answered(GetRecipeDocument);
      return {
        ...rendered,
        clear: () => {
          params = { recipeId: undefined, hint: ROW, openFailure: null };
          rendered.rerender({});
        },
      };
    };

    it('shows none of the previous recipe', async () => {
      const server = new EdgeServer().answers(
        GetRecipeDocument,
        aRecipeAnswer({ id: 'r1' }),
      );
      const { result, clear } = await openThenClear(server);
      expect(result.current.backendRecipe?.id).toBe('r1');

      clear();

      expect(result.current.backendRecipe).toBeUndefined();
      expect(result.current.displayData).toEqual({
        title: 'Row',
        image: undefined,
        ingredients: [],
        dataAttributions: [],
        hasPendingRevision: false,
        details: 'opening',
      });
      expect(result.current.error).toBeNull();
    });

    it('surfaces none of the previous recipe’s error', async () => {
      const { result, clear } = await openThenClear(unreachable());
      expect(result.current.error).not.toBeNull();

      clear();

      expect(result.current.error).toBeNull();
      expect(result.current.displayData?.details).toBe('opening');
    });
  });
});
