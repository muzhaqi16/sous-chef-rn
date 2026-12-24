import { act } from '@testing-library/react-native';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { useRecipeSuggestionsForItem } from '../useRecipeSuggestionsForItem';
import { CatalogRecipesForItemDocument } from '../useRecipeSuggestionsForItem.generated';

const recipe = (providerRecipeId: string, name: string) => ({
  recipe: { provider: 'SPOONACULAR' as const, providerRecipeId, name },
});

/** A catalog that answers with recipes of these names. */
const catalogOf = (...names: string[]) =>
  new EdgeServer().answers(CatalogRecipesForItemDocument, {
    catalogRecipesByIngredients: {
      matches: names.map((name, index) => recipe(`${index + 1}`, name)),
      isCatalogAvailable: true,
    },
  });

const suggestionsFor = (itemName: string | undefined, server: EdgeServer) =>
  renderHookOnDevice(() => useRecipeSuggestionsForItem(itemName), {
    link: server.link,
  });

const names = (suggested: readonly { name: string }[]) =>
  suggested.map(({ name }) => name);

describe('useRecipeSuggestionsForItem', () => {
  it('lists catalog recipes that use the item, five at most', async () => {
    const server = catalogOf('Tomato soup', 'Bruschetta');
    const { result } = suggestionsFor('tomatoes', server);
    await server.answered(CatalogRecipesForItemDocument);

    expect(names(result.current.suggestedRecipes)).toEqual([
      'Tomato soup',
      'Bruschetta',
    ]);
    expect(result.current.loadingRecipes).toBe(false);
    expect(server.requestsFor(CatalogRecipesForItemDocument)).toEqual([
      { ingredientNames: ['tomatoes'], first: 5 },
    ]);
  });

  it('asks about the name as the API reads it', async () => {
    const server = catalogOf('Bean salad');
    suggestionsFor('  Beans, Black ', server);
    await server.answered(CatalogRecipesForItemDocument);

    expect(server.requestsFor(CatalogRecipesForItemDocument)).toEqual([
      { ingredientNames: ['beans', 'black'], first: 5 },
    ]);
  });

  it.each([
    ['no item name', undefined],
    ['a name longer than the API takes', 'a'.repeat(150)],
  ])('asks for nothing, and suggests nothing, with %s', (_, itemName) => {
    const server = catalogOf('Tomato soup');
    const { result } = suggestionsFor(itemName, server);

    expect(server.received).toEqual([]);
    expect(result.current.suggestedRecipes).toEqual([]);
    expect(result.current.loadingRecipes).toBe(false);
  });

  it('is loading only until the API answers', async () => {
    const server = catalogOf('Soup').holds(CatalogRecipesForItemDocument);
    const { result } = suggestionsFor('tomatoes', server);
    await server.receives(CatalogRecipesForItemDocument);

    expect(result.current.loadingRecipes).toBe(true);

    await server.release(CatalogRecipesForItemDocument);
    expect(result.current.loadingRecipes).toBe(false);
    expect(names(result.current.suggestedRecipes)).toEqual(['Soup']);
  });

  it('reports a read that failed, suggesting nothing, and a retry reads it', async () => {
    const server = catalogOf('Tomato soup').fails(
      CatalogRecipesForItemDocument,
      new Error('network down'),
      { times: 1 },
    );
    const { result } = suggestionsFor('tomatoes', server);
    await server.answered(CatalogRecipesForItemDocument);

    expect(result.current.recipesState).toBe('error');
    expect(result.current.suggestedRecipes).toEqual([]);
    expect(result.current.loadingRecipes).toBe(false);

    act(() => result.current.retryRecipes());
    await server.answered(CatalogRecipesForItemDocument, 2);

    expect(result.current.recipesState).toBe('ready');
    expect(names(result.current.suggestedRecipes)).toEqual(['Tomato soup']);
  });
});
