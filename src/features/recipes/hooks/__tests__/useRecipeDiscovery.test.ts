import { anAccount } from '#/test-utils/builders/account';
import { aHome } from '#/test-utils/builders/home';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import type { RecipeResult } from '#features/recipes/domain/discovery';
import {
  Diet,
  ExternalSource,
  FeatureFlagName,
} from '#graphql/generated/schemaTypes';
import { MyFeatureFlagsDocument } from '#operations/user/featureFlags.generated';
import { useRecipeDiscovery } from '../useRecipeDiscovery';
import { RandomCatalogRecipesDocument } from '../useCatalogDiscovery.generated';
import { RecipeSuggestionsDocument } from '../useServerRecipeSuggestions.generated';

/** The API with `pantrySuggestions` as stated, and one catalog idea. */
const api = (pantrySuggestions: boolean) =>
  new EdgeServer()
    .answers(MyFeatureFlagsDocument, {
      me: {
        id: 'user-1',
        featureFlags: [
          {
            flag: FeatureFlagName.PantrySuggestions,
            isEnabled: pantrySuggestions,
          },
        ],
      },
    })
    .answers(RandomCatalogRecipesDocument, {
      randomCatalogRecipes: {
        recipes: [
          {
            provider: ExternalSource.Spoonacular,
            providerRecipeId: '7',
            name: 'Catalog stew',
          },
        ],
        isCatalogAvailable: true,
      },
    });

const ranked = (coverage: number) => ({
  recipeSuggestions: [
    {
      coveragePercent: coverage,
      expiringStacks: [],
      usedIngredients: [],
      recipe: { id: 'r-1', name: 'Server stew' },
    },
  ],
});

const renderDiscovery = (server: EdgeServer) =>
  renderHookOnDevice(
    () => useRecipeDiscovery({ diets: [Diet.Vegan], intolerances: [] }, null),
    {
      link: server.link,
      seed: [
        anAccount({ id: 'user-1' }),
        aHome({ id: 'home-1', pantries: ['pantry-1'] }),
      ],
    },
  );

const names = (rows: readonly RecipeResult[]) =>
  rows.map(row => {
    switch (row.source) {
      case 'suggestion':
        return row.suggestion.recipe.name;
      case 'random':
        return row.hit.name;
      default:
        return row.source;
    }
  });

describe('useRecipeDiscovery', () => {
  it.each([
    { coverage: 60, mode: 'pantry' },
    // Ranked with nothing the pantry holds (an empty pantry): ideas to try.
    { coverage: 0, mode: 'random' },
  ])(
    "shows the server's ranking, one page, with pantry suggestions on (coverage $coverage)",
    async ({ coverage, mode }) => {
      const server = api(true).answers(
        RecipeSuggestionsDocument,
        ranked(coverage),
      );
      const { result } = renderDiscovery(server);

      await server.answered(RecipeSuggestionsDocument);

      expect(names(result.current.rows)).toEqual(['Server stew']);
      expect(result.current).toMatchObject({
        mode,
        failed: false,
        discoveryHasMore: false,
      });
    },
  );

  it('lets the catalog fill in when the server has nothing to suggest', async () => {
    const server = api(true).answers(RecipeSuggestionsDocument, {
      recipeSuggestions: [],
    });
    const { result } = renderDiscovery(server);

    await server.answered(RecipeSuggestionsDocument);
    await server.answered(RandomCatalogRecipesDocument);

    expect(names(result.current.rows)).toEqual(['Catalog stew']);
    expect(result.current.mode).toBe('random');
  });

  it('is the catalog discovery, and asks the server for nothing, with pantry suggestions off', async () => {
    const server = api(false);
    const { result } = renderDiscovery(server);

    await server.answered(MyFeatureFlagsDocument);
    await server.answered(RandomCatalogRecipesDocument);

    expect(names(result.current.rows)).toEqual(['Catalog stew']);
    expect(server.requestsFor(RecipeSuggestionsDocument)).toEqual([]);
  });
});
