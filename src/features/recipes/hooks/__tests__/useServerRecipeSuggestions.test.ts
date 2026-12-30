import { act } from '@testing-library/react-native';
import { aPantry, aPantryItem } from '#/test-utils/builders/pantry';
import { aRecipe, aRemovedRecipe } from '#/test-utils/builders/recipe';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import type { Seed } from '#/test-utils/builders/seed';
import type { RecipeResult } from '#features/recipes/domain/discovery';
import { useStore } from '#store';
import { todayKey } from '#utils/dateUtils';
import { useServerRecipeSuggestions } from '../useServerRecipeSuggestions';
import { RecipeSuggestionsDocument } from '../useServerRecipeSuggestions.generated';
import type { MealType } from '#entities/mealPlan/domain/mealPlan';

// `expiringStacks`, `dislikedFoods` and `usedIngredients` are stated even when
// empty: left out, the SDL fills entries.
interface SuggestionSeed {
  /** The stacks about to expire that it uses, by id. */
  expiring?: string[];
  /** The foods the person doesn't like that it needs, by name. */
  disliked?: string[];
  /** The items its held ingredients name. */
  uses?: string[];
  missing?: number;
  averageRating?: number | null;
  likes?: number | null;
}

const suggestion = (
  id: string,
  coverage: number,
  {
    expiring = [],
    disliked = [],
    uses = [],
    missing = 0,
    averageRating = null,
    likes = null,
  }: SuggestionSeed = {},
) => ({
  coveragePercent: coverage,
  missingIngredientCount: missing,
  usedIngredients: uses.map((name, index) => ({
    id: `line-${id}-${name}-${index}`,
  })),
  expiringStacks: expiring.map(stackId => ({ id: stackId })),
  dislikedFoods: disliked.map(name => ({
    item: { id: `food-${name}`, name, displayNames: [] },
  })),
  recipe: { id, name: `Recipe ${id}`, averageRating, likes },
});

/** The API ranking the suggestions given, for every home. */
const ranking = (...ranked: ReturnType<typeof suggestion>[]) =>
  new EdgeServer().answers(RecipeSuggestionsDocument, {
    recipeSuggestions: ranked,
  });

const renderSuggestions = (
  server: EdgeServer,
  { enabled = true, seed = [] }: { enabled?: boolean; seed?: Seed[] } = {},
) =>
  renderHookOnDevice(() => useServerRecipeSuggestions(enabled), {
    link: server.link,
    realLinks: true,
    seed,
  });

const listed = (rows: readonly RecipeResult[]) =>
  rows.map(row =>
    row.source === 'suggestion' ? row.suggestion.recipe.id : row.source,
  );

const selectHome = (homeId: string | null) => {
  act(() => {
    useStore.setState({ selectedHomeId: homeId });
  });
};

beforeEach(() => {
  useStore.setState({ selectedHomeId: null });
});

describe('useServerRecipeSuggestions', () => {
  it("lists the server's suggestions in its order, as it ranked them", async () => {
    const server = ranking(
      suggestion('r-own', 80, {
        uses: ['Rice', 'Beans'],
        disliked: ['Mushrooms'],
        missing: 2,
        averageRating: 4.5,
        likes: 900,
      }),
      suggestion('r-pub', 0),
    );
    const { result } = renderSuggestions(server);
    expect(result.current.loading).toBe(true);

    await server.answered(RecipeSuggestionsDocument);

    expect(listed(result.current.rows)).toEqual(['r-own', 'r-pub']);
    const [first] = result.current.rows;
    expect(first?.source === 'suggestion' && first.suggestion).toEqual({
      recipe: {
        id: 'r-own',
        name: 'Recipe r-own',
        imageUrl: expect.anything(),
        servings: expect.any(Number),
        totalTimeMinutes: expect.anything(),
      },
      missingIngredientCount: 2,
      usedIngredientCount: 2,
      expiringItemNames: [],
      dislikedFoodNames: ['Mushrooms'],
      averageRating: 4.5,
      likes: 900,
    });
    expect(result.current).toMatchObject({
      loading: false,
      fromPantry: true,
      unanswered: false,
    });
  });

  it.each<{ home: string | null; homeId?: string; mealType?: MealType }>([
    { home: null },
    { home: 'home-a', homeId: 'home-a' },
    { home: null, mealType: 'DINNER' },
  ])(
    "asks for one page on the device's date, for home $home and meal $mealType",
    async ({ home, homeId, mealType }) => {
      selectHome(home);
      const server = ranking(suggestion('r-1', 50));
      renderHookOnDevice(() => useServerRecipeSuggestions(true, { mealType }), {
        link: server.link,
      });

      await server.answered(RecipeSuggestionsDocument);

      // Every surface asks for screening, so members' shared restrictions count.
      expect(server.requestsFor(RecipeSuggestionsDocument)).toEqual([
        {
          first: 20,
          today: todayKey(),
          homeId,
          shouldExcludeDietaryConflicts: true,
          mealType,
        },
      ]);
    },
  );

  it('names the stock about to expire that a suggestion uses, by its pantry row', async () => {
    const server = ranking(
      suggestion('r-1', 70, { expiring: ['stack-1', 'stack-2', 'stack-gone'] }),
    );
    const { result } = renderSuggestions(server, {
      seed: [
        aPantry({
          id: 'pantry-1',
          items: [
            aPantryItem({ id: 'stack-1', name: 'Spinach' }),
            aPantryItem({ id: 'stack-2', name: 'Milk' }),
          ],
        }),
      ],
    });

    await server.answered(RecipeSuggestionsDocument);

    const [row] = result.current.rows;
    expect(
      row?.source === 'suggestion' && row.suggestion.expiringItemNames,
    ).toEqual(['Spinach', 'Milk']);
  });

  it('lists a recipe the device holds as its row, and one it removed nowhere', async () => {
    const server = ranking(
      suggestion('r-1', 70),
      suggestion('r-2', 60),
      suggestion('r-3', 50),
    );
    const { result } = renderSuggestions(server, {
      seed: [
        aRecipe({ id: 'r-1', name: 'Dal, milder' }),
        aRemovedRecipe('r-2'),
      ],
    });

    await server.answered(RecipeSuggestionsDocument);

    expect(
      result.current.rows.map(row =>
        row.source === 'suggestion' ? row.suggestion.recipe.name : row.source,
      ),
    ).toEqual(['Dal, milder', 'Recipe r-3']);
  });

  it("shows the new home's ranking after a switch, never the old one's meanwhile", async () => {
    selectHome('home-a');
    const server = new EdgeServer()
      .answersFrom(RecipeSuggestionsDocument, ({ homeId }) => ({
        recipeSuggestions: [suggestion(`r-${String(homeId)}`, 40)],
      }))
      .holds(RecipeSuggestionsDocument, {
        when: ({ homeId }) => homeId === 'home-b',
      });
    const { result } = renderSuggestions(server);
    await server.answered(RecipeSuggestionsDocument);
    expect(listed(result.current.rows)).toEqual(['r-home-a']);

    selectHome('home-b');
    await server.requested(RecipeSuggestionsDocument, 2);

    expect(result.current.rows).toEqual([]);
    expect(result.current.loading).toBe(true);

    await server.release(RecipeSuggestionsDocument);
    await server.answered(RecipeSuggestionsDocument, 2);
    expect(listed(result.current.rows)).toEqual(['r-home-b']);
  });

  it("keeps no other home's answer when the new home's ask fails", async () => {
    selectHome('home-a');
    const server = ranking(suggestion('r-a', 90)).fails(
      RecipeSuggestionsDocument,
      new Error('not a member of this home'),
      { when: ({ homeId }) => homeId === 'home-gone' },
    );
    const { result } = renderSuggestions(server);
    await server.answered(RecipeSuggestionsDocument);
    expect(result.current.rows).toHaveLength(1);

    selectHome('home-gone');
    await server.answered(RecipeSuggestionsDocument, 2);

    expect(result.current.unanswered).toBe(true);
    expect(result.current.rows).toEqual([]);
  });

  it.each([
    { name: 'suggests nothing', server: () => ranking() },
    {
      name: 'cannot answer',
      server: () =>
        new EdgeServer().fails(
          RecipeSuggestionsDocument,
          new Error('network down'),
        ),
    },
  ])('is unanswered when the server $name', async edge => {
    const server = edge.server();
    const { result } = renderSuggestions(server);

    await server.answered(RecipeSuggestionsDocument);

    expect(result.current).toMatchObject({
      rows: [],
      loading: false,
      fromPantry: false,
      unanswered: true,
    });
  });

  it('asks again on refresh, and keeps its last answer when that ask fails', async () => {
    const server = ranking(suggestion('r-1', 50));
    const { result } = renderSuggestions(server);
    await server.answered(RecipeSuggestionsDocument);
    expect(result.current.rows).toHaveLength(1);
    // The server now ranks another recipe first, but the ask never reaches it.
    server
      .answers(RecipeSuggestionsDocument, {
        recipeSuggestions: [suggestion('r-2', 60)],
      })
      .fails(RecipeSuggestionsDocument, new Error('network down'));

    await act(() => result.current.refresh());

    expect(server.requestsFor(RecipeSuggestionsDocument)).toHaveLength(2);
    expect(listed(result.current.rows)).toEqual(['r-1']);
    expect(result.current.unanswered).toBe(false);
  });

  it('asks for nothing when switched off', async () => {
    const server = ranking(suggestion('r-1', 50));
    const { result } = renderSuggestions(server, { enabled: false });

    await act(() => result.current.refresh());

    expect(server.received).toEqual([]);
    expect(result.current).toMatchObject({
      rows: [],
      loading: false,
      unanswered: false,
    });
  });
});
