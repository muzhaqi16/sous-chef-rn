import { ApolloLink } from '@apollo/client';
import { act } from '@testing-library/react-native';
import { Observable } from 'rxjs';
import { aPantry, aPantryItem } from '#/test-utils/builders/pantry';
import { aRecipe, aRemovedRecipe } from '#/test-utils/builders/recipe';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import type { Seed } from '#/test-utils/builders/seed';
import { operationLog } from '#/test-utils/operationLog';
import type { RecipeResult } from '#features/recipes/domain/discovery';
import { useStore } from '#store';
import { todayKey } from '#utils/dateUtils';
import { useServerRecipeSuggestions } from '../useServerRecipeSuggestions';
import { RecipeSuggestionsDocument } from '../useServerRecipeSuggestions.generated';

// `expiringStacks` and `usedIngredients` are stated even when empty: left out,
// the SDL fills entries.
interface SuggestionSeed {
  /** The stacks about to expire that it uses, by id. */
  expiring?: string[];
  /** The items its held ingredients name. */
  uses?: string[];
  missing?: number;
}

const suggestion = (
  id: string,
  coverage: number,
  { expiring = [], uses = [], missing = 0 }: SuggestionSeed = {},
) => ({
  coverage,
  missingIngredientCount: missing,
  usedIngredients: uses.map((name, index) => ({
    id: `line-${id}-${index}`,
    item: { id: `item-${name}`, name },
  })),
  expiringStacks: expiring.map(stackId => ({ id: stackId })),
  recipe: { id, name: `Recipe ${id}` },
});

type Ranked = ReturnType<typeof suggestion>[];

/**
 * The API ranking with `answerFor` for the variables asked, or failing with
 * the error it returns; a home a test names is held until released.
 */
function ranking(
  answerFor: (variables: Record<string, unknown>) => Ranked | Error,
  holds: (variables: Record<string, unknown>) => boolean = () => false,
) {
  const server = new EdgeServer();
  const log = operationLog();
  const waiting: Array<() => void> = [];
  const ahead = new ApolloLink(
    (operation, forward) =>
      new Observable(observer => {
        const send = () => {
          const answer = answerFor(operation.variables);
          if (answer instanceof Error) {
            observer.error(answer);
            return;
          }
          server.answers(RecipeSuggestionsDocument, {
            recipeSuggestions: answer,
          });
          forward(operation).subscribe(observer);
        };
        if (holds(operation.variables)) waiting.push(send);
        else send();
      }),
  );
  return {
    server,
    link: ApolloLink.from([log.link, ahead, server.link]),
    /** Resolves once the nth ask is sent, a held one included. */
    requested: (nth: number) => log.requested(RecipeSuggestionsDocument, nth),
    /** Waits for the nth answer, a failure included, to render. */
    answered: async (nth = 1) => {
      await act(async () => {
        await log.answered(RecipeSuggestionsDocument, nth);
      });
    },
    release: () => {
      for (const send of waiting.splice(0)) send();
    },
  };
}

const renderSuggestions = (
  link: ApolloLink,
  { enabled = true, seed = [] }: { enabled?: boolean; seed?: Seed[] } = {},
) =>
  renderHookOnDevice(() => useServerRecipeSuggestions(enabled), {
    link,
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
    const api = ranking(() => [
      suggestion('r-own', 80, { uses: ['Rice', 'Beans'], missing: 2 }),
      suggestion('r-pub', 0),
    ]);
    const { result } = renderSuggestions(api.link);
    expect(result.current.loading).toBe(true);

    await api.answered();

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
      coverage: 80,
      missingIngredientCount: 2,
      usedIngredientCount: 2,
      firstUsedItemName: 'Rice',
      expiringItemNames: [],
    });
    expect(result.current).toMatchObject({
      loading: false,
      fromPantry: true,
      unanswered: false,
    });
  });

  it.each([
    { home: null, homeId: undefined },
    { home: 'home-a', homeId: 'home-a' },
  ])(
    "asks for one page on the device's date, for home $home",
    async ({ home, homeId }) => {
      selectHome(home);
      const api = ranking(() => [suggestion('r-1', 50)]);
      renderSuggestions(api.link);

      await api.answered();

      // Every surface asks for screening, so members' shared restrictions count.
      expect(api.server.requestsFor(RecipeSuggestionsDocument)).toEqual([
        {
          first: 20,
          today: todayKey(),
          homeId,
          excludeDietaryConflicts: true,
        },
      ]);
    },
  );

  it('names the stock about to expire that a suggestion uses, by its pantry row', async () => {
    const api = ranking(() => [
      suggestion('r-1', 70, { expiring: ['stack-1', 'stack-2', 'stack-gone'] }),
    ]);
    const { result } = renderSuggestions(api.link, {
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

    await api.answered();

    const [row] = result.current.rows;
    expect(
      row?.source === 'suggestion' && row.suggestion.expiringItemNames,
    ).toEqual(['Spinach', 'Milk']);
  });

  it('lists a recipe the device holds as its row, and one it removed nowhere', async () => {
    const api = ranking(() => [
      suggestion('r-1', 70),
      suggestion('r-2', 60),
      suggestion('r-3', 50),
    ]);
    const { result } = renderSuggestions(api.link, {
      seed: [
        aRecipe({ id: 'r-1', name: 'Dal, milder' }),
        aRemovedRecipe('r-2'),
      ],
    });

    await api.answered();

    expect(
      result.current.rows.map(row =>
        row.source === 'suggestion' ? row.suggestion.recipe.name : row.source,
      ),
    ).toEqual(['Dal, milder', 'Recipe r-3']);
  });

  it("shows the new home's ranking after a switch, never the old one's meanwhile", async () => {
    selectHome('home-a');
    const api = ranking(
      variables => [suggestion(`r-${String(variables.homeId)}`, 40)],
      variables => variables.homeId === 'home-b',
    );
    const { result } = renderSuggestions(api.link);
    await api.answered();
    expect(listed(result.current.rows)).toEqual(['r-home-a']);

    selectHome('home-b');
    await api.requested(2);

    expect(result.current.rows).toEqual([]);
    expect(result.current.loading).toBe(true);

    api.release();
    await api.answered(2);
    expect(listed(result.current.rows)).toEqual(['r-home-b']);
  });

  it("keeps no other home's answer when the new home's ask fails", async () => {
    selectHome('home-a');
    const api = ranking(variables =>
      variables.homeId === 'home-gone'
        ? new Error('not a member of this home')
        : [suggestion('r-a', 90)],
    );
    const { result } = renderSuggestions(api.link);
    await api.answered();
    expect(result.current.rows).toHaveLength(1);

    selectHome('home-gone');
    await api.answered(2);

    expect(result.current.unanswered).toBe(true);
    expect(result.current.rows).toEqual([]);
  });

  it.each([
    { name: 'suggests nothing', answer: (): Ranked | Error => [] },
    {
      name: 'cannot answer',
      answer: (): Ranked | Error => new Error('network down'),
    },
  ])('is unanswered when the server $name', async ({ answer }) => {
    const api = ranking(answer);
    const { result } = renderSuggestions(api.link);

    await api.answered();

    expect(result.current).toMatchObject({
      rows: [],
      loading: false,
      fromPantry: false,
      unanswered: true,
    });
  });

  it('asks again on refresh, and keeps its last answer when that ask fails', async () => {
    let asked = 0;
    const api = ranking(() => {
      asked += 1;
      return asked === 1 ? [suggestion('r-1', 50)] : new Error('network down');
    });
    const { result } = renderSuggestions(api.link);
    await api.answered();
    expect(result.current.rows).toHaveLength(1);

    let refreshed: Promise<void> = Promise.resolve();
    act(() => {
      refreshed = result.current.refresh();
    });
    expect(result.current.refreshing).toBe(true);
    await act(() => refreshed);

    expect(asked).toBe(2);
    expect(listed(result.current.rows)).toEqual(['r-1']);
    expect(result.current.refreshing).toBe(false);
    expect(result.current.unanswered).toBe(false);
  });

  it('asks for nothing when switched off', async () => {
    const api = ranking(() => [suggestion('r-1', 50)]);
    const { result } = renderSuggestions(api.link, { enabled: false });

    await act(() => result.current.refresh());

    expect(api.server.received).toEqual([]);
    expect(result.current).toMatchObject({
      rows: [],
      loading: false,
      refreshing: false,
      unanswered: false,
    });
  });
});
