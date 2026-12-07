import { ApolloLink } from '@apollo/client';
import type { DocumentNode } from 'graphql';
import { act } from '@testing-library/react-native';
import { Observable } from 'rxjs';
import { anAccount } from '#/test-utils/builders/account';
import { aHome } from '#/test-utils/builders/home';
import { aPantry, aPantryItem } from '#/test-utils/builders/pantry';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { operationLog } from '#/test-utils/operationLog';
import type {
  DiscoveryDiet,
  RecipeResult,
} from '#features/recipes/domain/discovery';
import {
  Diet,
  ExternalSource,
  Intolerance,
} from '#graphql/generated/schemaTypes';
import { useCatalogDiscovery } from '../useCatalogDiscovery';
import {
  CatalogRecipesByIngredientsDocument,
  RandomCatalogRecipesDocument,
} from '../useCatalogDiscovery.generated';

const DIET: DiscoveryDiet = {
  diets: [Diet.Vegan],
  intolerances: [Intolerance.Dairy],
};

const hit = (id: number) => ({
  provider: ExternalSource.Spoonacular,
  providerRecipeId: String(id),
  name: `Recipe ${id}`,
});

const ids = (count: number) =>
  Array.from({ length: count }, (_, index) => index + 1);

const draw = (count: number, catalogAvailable = true, from = 1) => ({
  randomCatalogRecipes: {
    recipes: ids(count).map(id => hit(from + id - 1)),
    catalogAvailable,
  },
});

const matches = (count: number, catalogAvailable = true) => ({
  catalogRecipesByIngredients: {
    matches: ids(count).map(id => ({
      usedIngredientCount: 2,
      missedIngredientCount: 1,
      recipe: hit(id),
    })),
    catalogAvailable,
  },
});

/**
 * The API, answering what a test states on the server, failing every request
 * while `down`, and holding every request while `holding` until released.
 */
function catalogApi() {
  const server = new EdgeServer();
  const log = operationLog();
  const plan = { down: false, holding: false };
  const waiting: Array<() => void> = [];
  const ahead = new ApolloLink(
    (operation, forward) =>
      new Observable(observer => {
        const send = () => {
          if (plan.down) observer.error(new Error('network down'));
          else forward(operation).subscribe(observer);
        };
        if (plan.holding) waiting.push(send);
        else send();
      }),
  );
  return {
    server,
    plan,
    link: ApolloLink.from([log.link, ahead, server.link]),
    /** Waits for `document`'s nth answer, a failure included, to render. */
    answered: async (document: DocumentNode, nth = 1) => {
      await act(async () => {
        await log.answered(document, nth);
      });
    },
    release: () => {
      plan.holding = false;
      for (const send of waiting.splice(0)) send();
    },
  };
}

type Api = ReturnType<typeof catalogApi>;

/** The person's home with one pantry holding `names`. */
const pantryHolding = (names: readonly string[]) => [
  anAccount({ id: 'user-1' }),
  aHome({ id: 'home-1', pantries: ['pantry-1'] }),
  aPantry({
    id: 'pantry-1',
    homeId: 'home-1',
    items: names.map((name, index) =>
      aPantryItem({ id: `stack-${index}`, name }),
    ),
  }),
];

interface DiscoveryOptions {
  names?: readonly string[];
  /** Null until the person's dietary profile has answered. */
  diet?: DiscoveryDiet | null;
  enabled?: boolean;
}

const renderDiscovery = (
  api: Api,
  { names = [], diet = DIET, enabled = true }: DiscoveryOptions = {},
) =>
  renderHookOnDevice(() => useCatalogDiscovery(diet, { enabled }), {
    link: api.link,
    seed: pantryHolding(names),
  });

const listed = (rows: readonly RecipeResult[]) =>
  rows.map(row => {
    switch (row.source) {
      case 'random':
        return row.hit.providerRecipeId;
      case 'pantry':
        return row.match.recipe.providerRecipeId;
      default:
        return row.source;
    }
  });

describe('useCatalogDiscovery', () => {
  it('asks for random catalog recipes, screened by the profile, for an empty pantry', async () => {
    const api = catalogApi();
    api.server.answers(RandomCatalogRecipesDocument, draw(2));
    const { result } = renderDiscovery(api);

    await api.answered(RandomCatalogRecipesDocument);

    expect(api.server.requestsFor(RandomCatalogRecipesDocument)).toEqual([
      { diets: [Diet.Vegan], intolerances: [Intolerance.Dairy], first: 25 },
    ]);
    expect(api.server.requestsFor(CatalogRecipesByIngredientsDocument)).toEqual(
      [],
    );
    expect(listed(result.current.rows)).toEqual(['1', '2']);
    expect(result.current).toMatchObject({
      mode: 'random',
      loading: false,
      failed: false,
      hasPantryItems: false,
    });
  });

  it('waits for the profile before it asks for ideas for an empty pantry', () => {
    const api = catalogApi();
    const { result } = renderDiscovery(api, { diet: null });

    expect(result.current).toMatchObject({ mode: 'none', loading: true });
    expect(api.server.received).toEqual([]);
  });

  it("asks for what the pantry's items make, naming them as the API counts them", async () => {
    const api = catalogApi();
    api.server.answers(CatalogRecipesByIngredientsDocument, matches(1));
    const { result } = renderDiscovery(api, {
      names: ['Beans, black', 'Milk', 'milk', 'eggs'],
    });

    await api.answered(CatalogRecipesByIngredientsDocument);

    // Split at commas, each once, and sorted as the API sorts them.
    expect(api.server.requestsFor(CatalogRecipesByIngredientsDocument)).toEqual(
      [{ ingredients: ['beans', 'black', 'eggs', 'milk'], first: 25 }],
    );
    expect(api.server.requestsFor(RandomCatalogRecipesDocument)).toEqual([]);
    expect(result.current.mode).toBe('pantry');
    expect(listed(result.current.rows)).toEqual(['1']);
    expect(result.current.hasPantryItems).toBe(true);
    expect(result.current.pantryItems).toEqual(
      expect.arrayContaining([{ id: 'stack-0', name: 'Beans, black' }]),
    );
  });

  it("names at most 20 of the pantry's items, as the API refuses more", async () => {
    const api = catalogApi();
    api.server.answers(CatalogRecipesByIngredientsDocument, matches(1));
    renderDiscovery(api, { names: ids(25).map(id => `item ${id}`) });

    await api.answered(CatalogRecipesByIngredientsDocument);

    const [sent] = api.server.requestsFor(CatalogRecipesByIngredientsDocument);
    expect(sent?.ingredients).toHaveLength(20);
  });

  it('shows 15 recipes at a time', async () => {
    const api = catalogApi();
    api.server.answers(RandomCatalogRecipesDocument, draw(25));
    const { result } = renderDiscovery(api);
    await api.answered(RandomCatalogRecipesDocument);
    expect(result.current.rows).toHaveLength(15);
    expect(result.current.discoveryHasMore).toBe(true);

    act(() => result.current.loadMoreDiscovery());

    expect(result.current.rows).toHaveLength(25);
    expect(result.current.discoveryHasMore).toBe(false);
  });

  it('shows the first screenful of a new list, even one as long as the last', async () => {
    const api = catalogApi();
    api.server.answers(RandomCatalogRecipesDocument, draw(25));
    let diet: DiscoveryDiet = DIET;
    const { result, rerender } = renderHookOnDevice(
      () => useCatalogDiscovery(diet),
      { link: api.link, seed: pantryHolding([]) },
    );
    await api.answered(RandomCatalogRecipesDocument);
    act(() => result.current.loadMoreDiscovery());
    expect(result.current.rows).toHaveLength(25);

    api.server.answers(RandomCatalogRecipesDocument, draw(25, true, 26));
    diet = { diets: [Diet.Vegetarian], intolerances: [] };
    rerender({});
    await api.answered(RandomCatalogRecipesDocument, 2);

    expect(listed(result.current.rows)).toEqual(
      ids(15).map(id => String(25 + id)),
    );
  });

  it('is loading until the API answers', async () => {
    const api = catalogApi();
    api.server.answers(RandomCatalogRecipesDocument, draw(1));
    api.plan.holding = true;
    const { result } = renderDiscovery(api);
    expect(result.current.loading).toBe(true);

    api.release();
    await api.answered(RandomCatalogRecipesDocument);

    expect(result.current.loading).toBe(false);
    expect(result.current.rows).toHaveLength(1);
  });

  it.each([
    {
      name: 'says it failed when the API cannot answer',
      down: true,
      answer: draw(0),
      failed: true,
    },
    {
      name: 'says it failed when the catalog could not be asked and nothing came back',
      down: false,
      answer: draw(0, false),
      failed: true,
    },
    {
      name: 'does not say it failed for an answer with no recipes in it',
      down: false,
      answer: draw(0),
      failed: false,
    },
  ])('$name', async ({ down, answer, failed }) => {
    const api = catalogApi();
    api.server.answers(RandomCatalogRecipesDocument, answer);
    api.plan.down = down;
    const { result } = renderDiscovery(api);

    await api.answered(RandomCatalogRecipesDocument);

    expect(result.current).toMatchObject({
      loading: false,
      rows: [],
      discoveryHasMore: false,
      failed,
    });
  });

  it('asks the API again on refresh, refreshing until it answers', async () => {
    const api = catalogApi();
    api.server.answers(CatalogRecipesByIngredientsDocument, matches(1));
    const { result } = renderDiscovery(api, { names: ['tomato'] });
    await api.answered(CatalogRecipesByIngredientsDocument);
    expect(result.current.refreshing).toBe(false);

    api.plan.holding = true;
    let refreshed: Promise<void> = Promise.resolve();
    act(() => {
      refreshed = result.current.refresh();
    });
    expect(result.current.refreshing).toBe(true);
    expect(result.current.loading).toBe(false);

    api.release();
    await act(() => refreshed);

    expect(
      api.server.requestsFor(CatalogRecipesByIngredientsDocument),
    ).toHaveLength(2);
    expect(result.current.refreshing).toBe(false);
  });

  it('keeps its rows when a refresh comes back without the catalog', async () => {
    const api = catalogApi();
    api.server.answers(CatalogRecipesByIngredientsDocument, matches(3));
    const { result } = renderDiscovery(api, { names: ['tomato'] });
    await api.answered(CatalogRecipesByIngredientsDocument);

    api.server.answers(CatalogRecipesByIngredientsDocument, matches(0, false));
    await act(() => result.current.refresh());

    expect(
      api.server.requestsFor(CatalogRecipesByIngredientsDocument),
    ).toHaveLength(2);
    expect(result.current.rows).toHaveLength(3);
    expect(result.current.failed).toBe(false);
  });

  it('reorders the random draw it holds on refresh, asking for nothing', async () => {
    const api = catalogApi();
    api.server.answers(RandomCatalogRecipesDocument, draw(25));
    const { result } = renderDiscovery(api);
    await api.answered(RandomCatalogRecipesDocument);
    act(() => result.current.loadMoreDiscovery());

    // Falling ranks reverse the draw.
    let rank = 1;
    const random = jest.spyOn(Math, 'random').mockImplementation(() => {
      rank -= 0.01;
      return rank;
    });
    await act(() => result.current.refresh());
    random.mockRestore();

    expect(api.server.requestsFor(RandomCatalogRecipesDocument)).toHaveLength(
      1,
    );
    expect(listed(result.current.rows)).toEqual(
      ids(25).reverse().slice(0, 15).map(String),
    );
  });

  it('asks the API again on refresh when its random draw came without the catalog', async () => {
    const api = catalogApi();
    api.server.answers(RandomCatalogRecipesDocument, draw(0, false));
    const { result } = renderDiscovery(api);
    await api.answered(RandomCatalogRecipesDocument);
    expect(result.current.failed).toBe(true);

    await act(() => result.current.refresh());

    expect(api.server.requestsFor(RandomCatalogRecipesDocument)).toHaveLength(
      2,
    );
  });
});

describe('useCatalogDiscovery: switched off', () => {
  it('asks for no recipes, but the ingredient picker still sees the pantry', async () => {
    const api = catalogApi();
    const { result } = renderDiscovery(api, {
      names: ['tomato'],
      enabled: false,
    });

    await act(() => result.current.refresh());

    expect(api.server.received).toEqual([]);
    expect(result.current).toMatchObject({
      mode: 'none',
      loading: false,
      rows: [],
      pantryItems: [{ id: 'stack-0', name: 'tomato' }],
      hasPantryItems: true,
    });
  });
});
