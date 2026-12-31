import { act } from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import { aHome } from '#/test-utils/builders/home';
import { aPantry, aPantryItem } from '#/test-utils/builders/pantry';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import type {
  DiscoveryDiet,
  RecipeResult,
} from '#features/recipes/domain/discovery';
import {
  Diet,
  ExternalSource,
  Intolerance,
} from '#graphql/generated/schemaTypes';
import { addDaysToKey } from '#domain/dateKey';
import { useStore } from '#store';
import { todayKey } from '#utils/dateUtils';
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

const draw = (count: number, isCatalogAvailable = true, from = 1) => ({
  randomCatalogRecipes: {
    recipes: ids(count).map(id => hit(from + id - 1)),
    isCatalogAvailable: isCatalogAvailable,
  },
});

const matches = (count: number, isCatalogAvailable = true) => ({
  catalogRecipesByIngredients: {
    matches: ids(count).map(id => ({
      usedIngredientCount: 2,
      missedIngredientCount: 1,
      recipe: hit(id),
    })),
    isCatalogAvailable: isCatalogAvailable,
  },
});

type Food = Parameters<typeof aPantryItem>[0];

/** The person's home, its one pantry holding `names` and `foods`, out of `ranOut`. */
const pantryHolding = (
  names: readonly string[],
  ranOut: readonly string[] = [],
  foods: readonly Food[] = [],
) => [
  anAccount({ id: 'user-1' }),
  aHome({ id: 'home-1', pantries: ['pantry-1'] }),
  aPantry({
    id: 'pantry-1',
    homeId: 'home-1',
    items: [
      ...names.map((name, index) =>
        aPantryItem({ id: `stack-${index}`, name }),
      ),
      ...ranOut.map(name =>
        aPantryItem({ id: `empty-${name}`, name, quantity: 0 }),
      ),
      ...foods.map(aPantryItem),
    ],
  }),
];

interface DiscoveryOptions {
  names?: readonly string[];
  /** Foods held with more to them than a name. */
  foods?: readonly Food[];
  /** The foods the pantry lists and has none of. */
  ranOut?: readonly string[];
  /** Null until the person's dietary profile has answered. */
  diet?: DiscoveryDiet | null;
  enabled?: boolean;
}

const renderDiscovery = (
  server: EdgeServer,
  {
    names = [],
    foods,
    ranOut,
    diet = DIET,
    enabled = true,
  }: DiscoveryOptions = {},
) =>
  renderHookOnDevice(() => useCatalogDiscovery(diet, { enabled }), {
    link: server.link,
    seed: pantryHolding(names, ranOut, foods),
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
  it.each([
    { pantry: 'an empty pantry', ranOut: [] },
    { pantry: 'a pantry that has run out of everything', ranOut: ['Milk'] },
  ])(
    'asks for random catalog recipes, screened by the profile, for $pantry',
    async ({ ranOut }) => {
      const server = new EdgeServer();
      server.answers(RandomCatalogRecipesDocument, draw(2));
      const { result } = renderDiscovery(server, { ranOut });

      await server.answered(RandomCatalogRecipesDocument);

      expect(server.requestsFor(RandomCatalogRecipesDocument)).toEqual([
        { diets: [Diet.Vegan], intolerances: [Intolerance.Dairy], first: 25 },
      ]);
      expect(server.requestsFor(CatalogRecipesByIngredientsDocument)).toEqual(
        [],
      );
      expect(listed(result.current.rows)).toEqual(['1', '2']);
      expect(result.current).toMatchObject({
        mode: 'random',
        loading: false,
        failed: false,
        hasPantryItems: false,
      });
    },
  );

  it('waits for the profile before it asks for ideas for an empty pantry, and says it has none while it cannot be read', () => {
    const server = new EdgeServer();
    const { result } = renderDiscovery(server, { diet: null });

    expect(result.current).toMatchObject({
      mode: 'none',
      loading: true,
      failed: false,
    });

    act(() => {
      useStore.setState({ apiReachable: false });
    });

    expect(result.current).toMatchObject({
      mode: 'none',
      loading: false,
      failed: true,
    });
    expect(server.received).toEqual([]);
  });

  it('asks for what the food the pantry has makes, naming it as the API counts it', async () => {
    const server = new EdgeServer();
    server.answers(CatalogRecipesByIngredientsDocument, matches(1));
    const { result } = renderDiscovery(server, {
      names: ['Beans, black', 'Milk', 'milk', 'eggs'],
      ranOut: ['Saffron'],
    });

    await server.answered(CatalogRecipesByIngredientsDocument);

    // Split at commas, each once, and sorted as the API sorts them.
    expect(server.requestsFor(CatalogRecipesByIngredientsDocument)).toEqual([
      { ingredientNames: ['beans', 'black', 'eggs', 'milk'], first: 25 },
    ]);
    expect(server.requestsFor(RandomCatalogRecipesDocument)).toEqual([]);
    expect(result.current.mode).toBe('pantry');
    expect(listed(result.current.rows)).toEqual(['1']);
    expect(result.current.hasPantryItems).toBe(true);
    expect(result.current.pantryItems).toEqual(
      expect.arrayContaining([
        { id: 'stack-0', name: 'Beans, black', expiry: null },
      ]),
    );
    expect(result.current.pantryItems).toHaveLength(4);
  });

  it('offers the foods to use soon first, and each name once', () => {
    const dated = (id: string, name: string, days: number): Food => ({
      id,
      name,
      expiresOn: addDaysToKey(todayKey(), days),
      expiryKind: 'LABEL',
    });
    const { result } = renderDiscovery(new EdgeServer(), {
      enabled: false,
      foods: [
        dated('1', 'Ham', -3),
        dated('2', 'Milk', 20),
        dated('3', 'Milk', 2),
        { id: '4', name: 'Rice' },
        dated('5', 'Spinach', 0),
      ],
    });

    expect(
      result.current.pantryItems.map(({ name, expiry }) => [
        name,
        expiry?.days,
      ]),
    ).toEqual([
      ['Spinach', 0],
      ['Milk', 2],
      ['Ham', -3],
      ['Rice', undefined],
    ]);
  });

  it("names at most 20 of the pantry's items, as the API refuses more", async () => {
    const server = new EdgeServer();
    server.answers(CatalogRecipesByIngredientsDocument, matches(1));
    renderDiscovery(server, { names: ids(25).map(id => `item ${id}`) });

    await server.answered(CatalogRecipesByIngredientsDocument);

    const [sent] = server.requestsFor(CatalogRecipesByIngredientsDocument);
    expect(sent?.ingredientNames).toHaveLength(20);
  });

  it('shows 15 recipes at a time', async () => {
    const server = new EdgeServer();
    server.answers(RandomCatalogRecipesDocument, draw(25));
    const { result } = renderDiscovery(server);
    await server.answered(RandomCatalogRecipesDocument);
    expect(result.current.rows).toHaveLength(15);
    expect(result.current.discoveryHasMore).toBe(true);

    act(() => result.current.loadMoreDiscovery());

    expect(result.current.rows).toHaveLength(25);
    expect(result.current.discoveryHasMore).toBe(false);
  });

  it('shows the first screenful of a new list, even one as long as the last', async () => {
    const server = new EdgeServer();
    server.answers(RandomCatalogRecipesDocument, draw(25));
    let diet: DiscoveryDiet = DIET;
    const { result, rerender } = renderHookOnDevice(
      () => useCatalogDiscovery(diet),
      { link: server.link, seed: pantryHolding([]) },
    );
    await server.answered(RandomCatalogRecipesDocument);
    act(() => result.current.loadMoreDiscovery());
    expect(result.current.rows).toHaveLength(25);

    server.answers(RandomCatalogRecipesDocument, draw(25, true, 26));
    diet = { diets: [Diet.Vegetarian], intolerances: [] };
    rerender({});
    await server.answered(RandomCatalogRecipesDocument, 2);

    expect(listed(result.current.rows)).toEqual(
      ids(15).map(id => String(25 + id)),
    );
  });

  it('is loading until the API answers', async () => {
    const server = new EdgeServer()
      .answers(RandomCatalogRecipesDocument, draw(1))
      .holds(RandomCatalogRecipesDocument);
    const { result } = renderDiscovery(server);
    await server.receives(RandomCatalogRecipesDocument);
    expect(result.current.loading).toBe(true);

    await server.release(RandomCatalogRecipesDocument);
    await server.answered(RandomCatalogRecipesDocument);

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
    const server = new EdgeServer()
      .answers(RandomCatalogRecipesDocument, answer)
      .fails(RandomCatalogRecipesDocument, new Error('network down'), {
        when: () => down,
      });
    const { result } = renderDiscovery(server);

    await server.answered(RandomCatalogRecipesDocument);

    expect(result.current).toMatchObject({
      loading: false,
      rows: [],
      discoveryHasMore: false,
      failed,
    });
  });

  it('asks the API again on refresh, without reading as loading', async () => {
    const server = new EdgeServer();
    server.answers(CatalogRecipesByIngredientsDocument, matches(1));
    const { result } = renderDiscovery(server, { names: ['tomato'] });
    await server.answered(CatalogRecipesByIngredientsDocument);

    server.holds(CatalogRecipesByIngredientsDocument);
    let refreshed: Promise<unknown> = Promise.resolve();
    act(() => {
      refreshed = result.current.refresh();
    });
    await server.receives(CatalogRecipesByIngredientsDocument, 2);
    expect(result.current.loading).toBe(false);

    await server.release(CatalogRecipesByIngredientsDocument);
    await act(() => refreshed);

    expect(
      server.requestsFor(CatalogRecipesByIngredientsDocument),
    ).toHaveLength(2);
  });

  it('keeps its rows when a refresh comes back without the catalog', async () => {
    const server = new EdgeServer();
    server.answers(CatalogRecipesByIngredientsDocument, matches(3));
    const { result } = renderDiscovery(server, { names: ['tomato'] });
    await server.answered(CatalogRecipesByIngredientsDocument);

    server.answers(CatalogRecipesByIngredientsDocument, matches(0, false));
    await act(() => result.current.refresh());

    expect(
      server.requestsFor(CatalogRecipesByIngredientsDocument),
    ).toHaveLength(2);
    expect(result.current.rows).toHaveLength(3);
    expect(result.current.failed).toBe(false);
  });

  it('reorders the random draw it holds on refresh, asking for nothing', async () => {
    const server = new EdgeServer();
    server.answers(RandomCatalogRecipesDocument, draw(25));
    const { result } = renderDiscovery(server);
    await server.answered(RandomCatalogRecipesDocument);
    act(() => result.current.loadMoreDiscovery());

    // Falling ranks reverse the draw.
    let rank = 1;
    const random = jest.spyOn(Math, 'random').mockImplementation(() => {
      rank -= 0.01;
      return rank;
    });
    await act(() => result.current.refresh());
    random.mockRestore();

    expect(server.requestsFor(RandomCatalogRecipesDocument)).toHaveLength(1);
    expect(listed(result.current.rows)).toEqual(
      ids(25).reverse().slice(0, 15).map(String),
    );
  });

  it('asks the API again on refresh when its random draw came without the catalog', async () => {
    const server = new EdgeServer();
    server.answers(RandomCatalogRecipesDocument, draw(0, false));
    const { result } = renderDiscovery(server);
    await server.answered(RandomCatalogRecipesDocument);
    expect(result.current.failed).toBe(true);

    await act(() => result.current.refresh());

    expect(server.requestsFor(RandomCatalogRecipesDocument)).toHaveLength(2);
  });
});

describe('useCatalogDiscovery: switched off', () => {
  it('asks for no recipes, but the ingredient picker still sees the pantry', async () => {
    const server = new EdgeServer();
    const { result } = renderDiscovery(server, {
      names: ['tomato'],
      enabled: false,
    });

    await act(() => result.current.refresh());

    expect(server.received).toEqual([]);
    expect(result.current).toMatchObject({
      mode: 'none',
      loading: false,
      rows: [],
      pantryItems: [{ id: 'stack-0', name: 'tomato', expiry: null }],
      hasPantryItems: true,
    });
  });
});
