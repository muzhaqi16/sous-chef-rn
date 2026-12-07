import { ApolloLink } from '@apollo/client';
import { act } from '@testing-library/react-native';
import { Observable } from 'rxjs';
import {
  aSearchAnswer,
  type SearchResultSeed,
} from '#/test-utils/builders/recipe';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import {
  Diet,
  ExternalSource,
  Intolerance,
} from '#graphql/generated/schemaTypes';
import { errorService } from '#services/errorService';
import { SearchRecipesDocument } from '../useRecipeSearch.generated';
import { useRecipeTextSearch } from '../useRecipeTextSearch';

const pastaAlForno = (
  diets: Diet[] = [Diet.Vegetarian, Diet.Vegan],
  freeOf: Intolerance[] = [],
): SearchResultSeed => ({
  recipe: {
    id: 'recipe-1',
    name: 'Pasta al Forno',
    photo: 'https://cdn.example.com/forno.jpg',
    servings: 4,
    totalTimeMinutes: 25,
    diets,
    freeOf,
  },
});

const pastaWithGarlic: SearchResultSeed = {
  hit: {
    id: '716429',
    name: 'Pasta with Garlic',
    photo: 'https://img.spoonacular.com/recipes/716429-556x370.jpg',
    servings: 2,
    diets: [Diet.Vegetarian, Diet.GlutenFree],
    freeOf: [Intolerance.Dairy],
  },
};

/**
 * The API answering each query with `answerFor`'s recipes, a search a test
 * names held until released.
 */
function api(
  answerFor: (query: unknown) => SearchResultSeed[],
  holds: (query: unknown) => boolean = () => false,
) {
  const server = new EdgeServer();
  const waiting: Array<() => void> = [];
  const ahead = new ApolloLink(
    (operation, forward) =>
      new Observable(observer => {
        const { query } = operation.variables;
        const send = () => {
          server.answers(
            SearchRecipesDocument,
            aSearchAnswer(answerFor(query)),
          );
          forward(operation).subscribe(observer);
        };
        if (holds(query)) waiting.push(send);
        else send();
      }),
  );
  return {
    server,
    link: ApolloLink.from([ahead, server.link]),
    release: () => {
      for (const send of waiting.splice(0)) send();
    },
  };
}

const renderPicker = (link: ApolloLink) =>
  renderHookOnDevice(() => useRecipeTextSearch(), { link });

describe('useRecipeTextSearch', () => {
  it('searches no shorter than three characters', () => {
    const { server, link } = api(() => [pastaAlForno()]);
    const { result } = renderPicker(link);

    act(() => result.current.search('ab'));

    expect(server.received).toEqual([]);
    expect(result.current.results).toEqual([]);
    expect(result.current.searching).toBe(false);
  });

  it('asks for the first page of the trimmed query, and plans a held recipe by its id', async () => {
    const { server, link } = api(() => [pastaAlForno()]);
    const { result } = renderPicker(link);

    act(() => result.current.search('  pasta '));
    expect(result.current.searching).toBe(true);
    await server.answered(SearchRecipesDocument);

    expect(server.requestsFor(SearchRecipesDocument)).toEqual([
      { query: 'pasta', filters: {}, first: 25, after: null },
    ]);
    expect(result.current.searching).toBe(false);
    expect(result.current.results).toEqual([
      {
        key: 'recipe-recipe-1',
        title: 'Pasta al Forno',
        subtitle: '25 min • 4 servings',
        imageUrl: 'https://cdn.example.com/forno.jpg',
        dietTags: ['vegan'],
        target: { recipeId: 'recipe-1' },
      },
    ]);
    const [picked] = result.current.results;
    expect(picked && result.current.pick(picked)).toEqual({
      recipeId: 'recipe-1',
    });
  });

  it("opens a catalog hit through the API by its provider and id, in the API's order", async () => {
    const { server, link } = api(() => [pastaWithGarlic, pastaAlForno()]);
    const { result } = renderPicker(link);

    act(() => result.current.search('pasta'));
    await server.answered(SearchRecipesDocument);

    expect(result.current.results.map(item => item.title)).toEqual([
      'Pasta with Garlic',
      'Pasta al Forno',
    ]);
    const [hit] = result.current.results;
    expect(hit).toEqual({
      key: 'catalog-SPOONACULAR-716429',
      title: 'Pasta with Garlic',
      subtitle: '2 servings',
      imageUrl: 'https://img.spoonacular.com/recipes/716429-556x370.jpg',
      dietTags: ['vegetarian', 'glutenFree', 'dairyFree'],
      target: {
        catalog: {
          provider: ExternalSource.Spoonacular,
          externalId: '716429',
          name: 'Pasta with Garlic',
          imageUrl: 'https://img.spoonacular.com/recipes/716429-556x370.jpg',
        },
      },
    });
    expect(hit && result.current.pick(hit)).toEqual(hit?.target);
  });

  it('tags a held recipe dairy-free as its catalog hit is tagged', async () => {
    const { server, link } = api(() => [pastaAlForno([], [Intolerance.Dairy])]);
    const { result } = renderPicker(link);

    act(() => result.current.search('pasta'));
    await server.answered(SearchRecipesDocument);

    expect(result.current.results.map(item => item.dietTags)).toEqual([
      ['dairyFree'],
    ]);
  });

  it('clears results', async () => {
    const { server, link } = api(() => [pastaAlForno()]);
    const { result } = renderPicker(link);
    act(() => result.current.search('pasta'));
    await server.answered(SearchRecipesDocument);
    expect(result.current.results).toHaveLength(1);

    act(() => result.current.clear());

    expect(result.current.results).toEqual([]);
    expect(result.current.searching).toBe(false);
  });

  it('shows the newer query when an older one answers last', async () => {
    const { server, link, release } = api(
      query => (query === 'pasta' ? [pastaAlForno()] : [pastaWithGarlic]),
      query => query === 'pasta',
    );
    const { result } = renderPicker(link);

    act(() => result.current.search('pasta'));
    act(() => result.current.search('garlic'));
    await server.answered(SearchRecipesDocument);
    expect(result.current.searching).toBe(false);

    release();
    await server.answered(SearchRecipesDocument, 2);

    expect(server.requestsFor(SearchRecipesDocument)).toHaveLength(2);
    expect(result.current.results.map(item => item.title)).toEqual([
      'Pasta with Garlic',
    ]);
    expect(result.current.searching).toBe(false);
  });

  it('leaves the results empty, and reports it, when the search fails', async () => {
    const report = jest
      .spyOn(errorService, 'reportError')
      .mockImplementation(() => undefined);
    const server = new EdgeServer();
    const down = new ApolloLink(
      () =>
        new Observable(observer => {
          observer.error(new Error('network down'));
        }),
    );
    const told = new Promise<void>(resolve => {
      report.mockImplementation(() => {
        resolve();
      });
    });
    const { result } = renderPicker(ApolloLink.from([down, server.link]));

    act(() => result.current.search('pasta'));
    await act(() => told);

    expect(result.current.results).toEqual([]);
    expect(result.current.searching).toBe(false);
    expect(report).toHaveBeenCalledTimes(1);
    expect(report).toHaveBeenCalledWith(expect.anything(), {
      operation: 'pickerRecipeSearch',
    });
    report.mockRestore();
  });
});
