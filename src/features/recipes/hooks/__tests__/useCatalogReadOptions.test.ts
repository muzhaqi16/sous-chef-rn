import { act } from '@testing-library/react-native';
import type { OperationVariables } from '@apollo/client';
import {
  EdgeServer,
  renderHookOnDevice,
  settled,
  type AnswerOf,
} from '#/test-utils/builders/renderOnDevice';
import { useCatalogIdeas } from '#features/recipes/offline/discoveryData';
import {
  catalogFetchKey,
  recordCatalogFetch,
  useCatalogFetchTimesStore,
} from '#features/recipes/store/catalogFetchTimes';
import { CatalogRecipesByIngredientsDocument } from '../useCatalogDiscovery.generated';

const HOUR_MS = 60 * 60 * 1000;
const STEW = ['beef', 'carrot'];
const SOUP = ['leek'];
const OMELETTE = ['egg'];

type IdeasAnswer = AnswerOf<typeof CatalogRecipesByIngredientsDocument>;

const ideas = (name: string): IdeasAnswer => ({
  catalogRecipesByIngredients: {
    matches: [
      {
        usedIngredientCount: 1,
        missedIngredientCount: 0,
        recipe: {
          provider: 'SPOONACULAR',
          providerRecipeId: name,
          name,
          imageUrl: null,
          servings: 2,
          totalTimeMinutes: null,
          likes: null,
        },
      },
    ],
    isCatalogAvailable: true,
  },
});

/** The catalog could not be asked: the API answers with nothing from it. */
const CATALOG_DOWN: IdeasAnswer = {
  catalogRecipesByIngredients: { matches: [], isCatalogAvailable: false },
};

const forStew = (sent: OperationVariables) =>
  JSON.stringify(sent.ingredientNames) === JSON.stringify(STEW);

/** A server with a stew for `STEW` (unless `stew` says otherwise) and a soup for the rest. */
const serving = (stew: () => IdeasAnswer = () => ideas('Stew')) =>
  new EdgeServer().answersFrom(CatalogRecipesByIngredientsDocument, sent =>
    forStew(sent) ? stew() : ideas('Leek soup'),
  );

/**
 * The pantry's ideas for `STEW`, read again after the pantry changes to
 * `SOUP` (`change`) and back (`changeBack`), or after no ideas are wanted
 * (`pause`), over one device. Another read, of `OMELETTE`, asks once
 * `thenOmelette` says, behind any request the ideas have sent.
 */
async function readIdeas(server: EdgeServer) {
  let ingredients: string[] | null = STEW;
  let omelette = false;
  const view = renderHookOnDevice(
    () => {
      const shownIdeas = useCatalogIdeas(
        ingredients ? 'pantry' : 'none',
        ingredients ?? [],
        null,
      );
      useCatalogIdeas(omelette ? 'pantry' : 'none', OMELETTE, null);
      return shownIdeas;
    },
    { link: server.link, realLinks: true },
  );
  await server.answered(CatalogRecipesByIngredientsDocument);
  await settled();
  const show = async (next: string[] | null) => {
    ingredients = next;
    view.rerender({});
    await settled();
  };
  return {
    result: view.result,
    change: async () => {
      await show(SOUP);
      await server.answered(CatalogRecipesByIngredientsDocument, 2);
    },
    changeBack: () => show(STEW),
    pause: () => show(null),
    thenOmelette: async (nth: number) => {
      omelette = true;
      view.rerender({});
      await server.receives(CatalogRecipesByIngredientsDocument, nth);
    },
  };
}

/** How often the ideas for `STEW` were asked for. */
const askedForStew = (server: EdgeServer) =>
  server.requestsFor(CatalogRecipesByIngredientsDocument).filter(forStew)
    .length;

/** The pantries asked about, in order. */
const askedAbout = (server: EdgeServer) =>
  server
    .requestsFor(CatalogRecipesByIngredientsDocument)
    .map(sent => sent.ingredientNames);

/** The page's first recipe, by name. */
const shown = (page: ReturnType<typeof useCatalogIdeas>['page']) => {
  const [first] = page?.results ?? [];
  return first?.source === 'pantry' ? first.match.recipe.name : undefined;
};

/** The answer for `STEW` arrived this long ago. */
const stewArrivedAgo = (server: EdgeServer, ms: number) => {
  const [sent] = server.requestsFor(CatalogRecipesByIngredientsDocument);
  if (!sent) throw new Error('The ideas were never asked for');
  act(() => {
    recordCatalogFetch(
      catalogFetchKey('catalogRecipesByIngredients', sent),
      Date.now() - ms,
    );
  });
};

beforeEach(() => {
  useCatalogFetchTimesStore.setState({ fetchedAt: {} });
});

describe('the catalog read options, as the pantry ideas read them', () => {
  it('shows a page held for under a day without asking again', async () => {
    const server = serving();
    const { result, change, changeBack, thenOmelette } = await readIdeas(
      server,
    );
    stewArrivedAgo(server, 2 * HOUR_MS);

    await change();
    await changeBack();

    expect(shown(result.current.page)).toBe('Stew');
    await thenOmelette(3);
    expect(askedAbout(server)).toEqual([STEW, SOUP, OMELETTE]);
  });

  it('shows a page held for over a day while asking for it again', async () => {
    const server = serving();
    const { result, change, changeBack } = await readIdeas(server);
    stewArrivedAgo(server, 25 * HOUR_MS);

    await change();
    server.holds(CatalogRecipesByIngredientsDocument);
    await changeBack();
    await server.receives(CatalogRecipesByIngredientsDocument, 3);

    expect(shown(result.current.page)).toBe('Stew');
    expect(askedForStew(server)).toBe(2);
    await server.release(CatalogRecipesByIngredientsDocument);
  });

  it('shows a page with no recorded arrival while asking for it again', async () => {
    const server = serving();
    const { result, change, changeBack } = await readIdeas(server);
    act(() => {
      useCatalogFetchTimesStore.setState({ fetchedAt: {} });
    });

    await change();
    server.holds(CatalogRecipesByIngredientsDocument);
    await changeBack();
    await server.receives(CatalogRecipesByIngredientsDocument, 3);

    expect(shown(result.current.page)).toBe('Stew');
    expect(askedForStew(server)).toBe(2);
    await server.release(CatalogRecipesByIngredientsDocument);
  });

  it('asks again, unseen, for a page held from when the catalog was down', async () => {
    let catalogUp = false;
    const server = serving(() => (catalogUp ? ideas('Stew') : CATALOG_DOWN));
    const { result, change, changeBack } = await readIdeas(server);

    await change();
    catalogUp = true;
    server.holds(CatalogRecipesByIngredientsDocument);
    await changeBack();
    await server.receives(CatalogRecipesByIngredientsDocument, 3);

    expect(result.current.page).toBeUndefined();
    expect(result.current.waiting).toBe(true);
    await server.release(CatalogRecipesByIngredientsDocument);
    await server.answered(CatalogRecipesByIngredientsDocument, 3);
    await settled();
    expect(shown(result.current.page)).toBe('Stew');
    expect(askedForStew(server)).toBe(2);
  });

  it('asks once for a page that comes back without the catalog', async () => {
    const server = serving(() => CATALOG_DOWN);

    const { result, thenOmelette } = await readIdeas(server);

    expect(result.current.page?.isCatalogAvailable).toBe(false);
    await thenOmelette(2);
    expect(askedAbout(server)).toEqual([STEW, OMELETTE]);
  });

  it('asks nothing while no ideas are wanted', async () => {
    const server = serving();
    const { result, pause, thenOmelette } = await readIdeas(server);

    await pause();

    expect(result.current.page).toBeUndefined();
    await thenOmelette(2);
    expect(askedAbout(server)).toEqual([STEW, OMELETTE]);
  });
});
