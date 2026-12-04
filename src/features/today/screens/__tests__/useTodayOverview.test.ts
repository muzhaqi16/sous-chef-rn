import { useEffect } from 'react';
import { act } from '@testing-library/react-native';
import { useApolloClient } from '@apollo/client/react';
import type { InMemoryCache } from '@apollo/client';
import { makeCache } from '#apollo/cache';
import { useStore } from '#store';
import { resetSessionScopedStores } from '#store/sessionScopedStores';
import {
  recordMock,
  renderHookWithApollo,
} from '#/test-utils/apolloMockProvider';
import { withDeadline } from '#/test-utils/cacheWaits';
import { operationLog } from '#/test-utils/operationLog';
import type { HomeFixture } from '#/test-utils/fixtures/homeFixtures';
import { holdHomes } from '#/test-utils/fixtures/homeRows';
import { holdStacks } from '#/test-utils/fixtures/pantryRows';
import {
  holdListsInReplica,
  homeShoppingList,
  landLists,
} from '#/test-utils/fixtures/shoppingListFixtures';
import { feedEngine } from '#apollo/feed/feedEngine';
import { heldReplicaWrites } from '#replica/heldReplica';
import { memoryScreen } from '#/test-utils/memoryPlatform';
import { MealType } from '#graphql/generated/schemaTypes';
import type { MealPlanItemRow } from '#entities/mealPlan/mealPlanRows.generated';
import {
  landPlans,
  planRow,
  recipeDinner,
} from '#/test-utils/fixtures/mealPlanFixtures';
import { RecipeSuggestionsDocument } from '#features/recipes/hooks/useServerRecipeSuggestions.generated';
import { useFeatureFlag } from '#hooks/settings/useFeatureFlag';
import { useMealIsOver } from '#features/today/hooks/useMealIsOver';
import { useTodayOverview } from '../useTodayOverview';

const TODAY = '2026-03-10';
// The device's date: the plans below are for it.
jest.mock('#hooks/app/useToday', () => ({ useToday: () => '2026-03-10' }));
// A build flag: on unless a case switches it off.
jest.mock('#hooks/settings/useFeatureFlag', () => ({
  useFeatureFlag: jest.fn(() => true),
}));
// The phone's clock: no meal's time has passed unless a case says.
jest.mock('#features/today/hooks/useMealIsOver', () => ({
  useMealIsOver: jest.fn(),
}));

const KITCHEN_HOME: HomeFixture = {
  id: 'h1',
  name: 'Test Home',
  isDefault: true,
  pantries: [{ id: 'p1', name: 'Kitchen', isDefault: true }],
};
/** The same home once its only pantry is gone. */
const BARE_HOME: HomeFixture = { ...KITCHEN_HOME, pantries: [] };

const COOK = {
  id: 'u1',
  email: 'cook@example.com',
  emailVerified: true,
  onBoarded: true,
};

holdListsInReplica();

let log = operationLog();

interface Household {
  /** The homes the device holds, or none read yet: the homes read is cache-only. */
  homes?: HomeFixture[] | 'unread';
  selectedHomeId?: string | null;
  selectedPantryId?: string | null;
  /** Whether the start-up has settled which home is selected. */
  ready?: boolean;
  /** The selected pantry's figures, as the stacks the device holds. */
  stock?: Stats;
  /** The lists the device holds: the weekly list, none, or none read yet. */
  lists?: 'weekly' | 'none' | 'unread';
  /** The plans the device holds: this week's, none, or none read yet. */
  plans?: 'week' | 'none' | 'unread';
  /** This week's meals. */
  meals?: MealPlanItemRow[];
}

function holding({
  homes = [KITCHEN_HOME],
  selectedHomeId = 'h1',
  selectedPantryId = 'p1',
  ready = true,
  stock = stats(9, 6, 3),
  lists = 'weekly',
  plans = 'week',
  meals = MEALS,
}: Household = {}) {
  if (homes !== 'unread') {
    holdHomes(
      homes.map(({ id, name = 'Home', pantries = [] }) => ({
        id,
        name,
        pantries: pantries.map(pantry => pantry.id),
      })),
    );
    if (selectedPantryId) {
      holdStacks(selectedPantryId, TODAY, {
        total: stock.totalItems,
        expired: stock.expiredCount,
        expiring: stock.expiringCount,
      });
    }
  }
  if (lists !== 'unread') landLists(lists === 'weekly' ? [WEEKLY] : []);
  if (plans !== 'unread') {
    landPlans(plans === 'week' ? [PLAN] : [], plans === 'week' ? meals : []);
  }
  useStore.setState({
    selectedHomeId,
    selectedPantryId,
    isHomeSelectionReady: ready,
  });
  return makeCache();
}

/** A household with nothing stocked, listed or planned, unless a case says. */
const emptyHousehold = (over: Household = {}) =>
  holding({ stock: stats(0, 0, 0), lists: 'none', plans: 'none', ...over });

const stats = (totalItems: number, expired: number, expiring: number) => ({
  totalItems,
  expiredCount: expired,
  expiringCount: expiring,
  lowStockCount: 0,
});

type Stats = ReturnType<typeof stats>;

const WEEKLY = {
  ...homeShoppingList('l1', 'Weekly', { homeName: 'Test Home' }),
  isDefault: true,
  totalItems: 12,
  completedItems: 7,
};

const PLAN = planRow({
  id: 'mp1',
  startDate: '2026-03-09',
  endDate: '2026-03-15',
});

/** A meal of this week's plan, as its row holds it. */
const meal = (over: Partial<MealPlanItemRow>) =>
  recipeDinner({ mealPlanId: PLAN.id, ...over });

const MEALS = [
  meal({
    id: 'mi1',
    date: TODAY,
    mealType: MealType.Dinner,
    recipe: { __typename: 'Recipe', version: 1, id: 'r1' },
  }),
  meal({
    id: 'mi2',
    date: '2026-03-11',
    mealType: MealType.Lunch,
    recipe: { __typename: 'Recipe', version: 1, id: 'r2' },
  }),
];

/** Every kind of meal today, in the day's order, `done` marked done. */
const fullDay = (done: MealType[] = []) =>
  [
    MealType.Breakfast,
    MealType.Brunch,
    MealType.Lunch,
    MealType.Snack,
    MealType.Dinner,
    MealType.Dessert,
  ].map(mealType =>
    meal({
      id: mealType,
      date: TODAY,
      mealType,
      isCompleted: done.includes(mealType),
      customMealName: mealType,
      recipe: null,
    }),
  );

const suggestionsMock = (count = 5) =>
  recordMock(RecipeSuggestionsDocument, {
    data: {
      recipeSuggestions: Array.from({ length: count }, (_, index) => ({
        coverage: 80,
        expiringStacks: [],
        recipe: { id: `s${index + 1}`, name: `Recipe ${index + 1}` },
      })),
    },
  });

type Overview = ReturnType<typeof useTodayOverview>;
const renderListeners = new Set<(overview: Overview) => void>();

function renderOverview(
  mocks: ReturnType<typeof recordMock>[] = [suggestionsMock()],
  cache: InMemoryCache = holding(),
) {
  return renderHookWithApollo(
    () => {
      const overview = useTodayOverview();
      const client = useApolloClient();
      // Told of every committed render, before `result.current` is updated.
      useEffect(() => {
        for (const listener of [...renderListeners]) listener(overview);
      });
      return { overview, client };
    },
    {
      cache,
      links: [log.link],
      operationMocks: mocks.map(recorded => recorded.mock),
    },
  );
}

/** Waits for a render whose overview satisfies `ok`, inside `act`. */
async function shows(
  result: { current: { overview: Overview } },
  ok: (overview: Overview) => boolean,
) {
  await act(async () => {
    await withDeadline(
      done => {
        const check = (overview: Overview) => {
          if (ok(overview)) done();
        };
        renderListeners.add(check);
        check(result.current.overview);
        return () => renderListeners.delete(check);
      },
      () =>
        `the overview never showed it; it last read ${JSON.stringify(
          result.current.overview,
        ).slice(0, 400)}`,
    );
  });
}

/** Waits for each read to land, in turn. */
const landed = async (...documents: Parameters<typeof log.landed>[0][]) => {
  for (const document of documents) await log.landed(document);
};

beforeEach(() => {
  jest.restoreAllMocks();
  log = operationLog();
  renderListeners.clear();
  resetSessionScopedStores();
  useStore.setState({ user: COOK, isOnline: true, apiReachable: true });
  jest.mocked(useFeatureFlag).mockReturnValue(true);
  jest.mocked(useMealIsOver).mockReturnValue(() => false);
});

afterEach(() => {
  act(() => memoryScreen().setFocused(true));
});

it("counts the current pantry's stacks for today", async () => {
  const { result } = renderOverview();

  await shows(result, overview => overview.counts !== null);

  expect(result.current.overview.counts).toEqual({
    expired: 6,
    expiring: 3,
    lowStock: 0,
    total: 9,
  });
  expect(result.current.overview.householdName).toBe('Test Home');
});

it("lists only today's meals, each with its meal type and recipe", async () => {
  const { result } = renderOverview();

  await shows(result, overview => overview.meals.length > 0);

  expect(result.current.overview.meals).toHaveLength(1);
  expect(result.current.overview.meals[0]).toMatchObject({
    id: 'mi1',
    mealTypeLabel: 'Dinner',
    recipeId: 'r1',
  });
  expect(result.current.overview.moreMeals).toBe(false);
});

it("lists the first three of today's meals neither done nor passed", async () => {
  jest
    .mocked(useMealIsOver)
    .mockReturnValue(mealType => mealType === MealType.Brunch);
  const { result } = renderOverview(
    undefined,
    holding({ meals: fullDay([MealType.Breakfast]) }),
  );

  await shows(result, overview => overview.meals.length > 0);

  expect(result.current.overview.meals.map(item => item.id)).toEqual([
    MealType.Lunch,
    MealType.Snack,
    MealType.Dinner,
  ]);
  expect(result.current.overview.moreMeals).toBe(true);
});

it('lists no meal once all of today’s are done, and says the day held some', async () => {
  const { result } = renderOverview(
    undefined,
    holding({ meals: fullDay(Object.values(MealType)) }),
  );

  await shows(result, overview => overview.moreMeals);

  expect(result.current.overview.meals).toEqual([]);
});

it('previews no suggestions with pantry suggestions switched off', async () => {
  jest.mocked(useFeatureFlag).mockReturnValue(false);
  const suggestions = suggestionsMock();
  const { result } = renderOverview([suggestions]);

  await shows(result, overview => overview.meals.length > 0);

  expect(suggestions.fired).toHaveLength(0);
  expect(result.current.overview.suggestions).toEqual({
    items: [],
    loading: false,
    fromPantry: false,
  });
});

// The server owns this flag, so it can switch off while Today is open; the
// read then stops, but keeps its last rows.
it('drops the suggestions it shows once they are switched off', async () => {
  const { result, rerender } = renderOverview();
  await landed(RecipeSuggestionsDocument);
  expect(result.current.overview.suggestions.items).toHaveLength(3);

  jest.mocked(useFeatureFlag).mockReturnValue(false);
  rerender({});

  expect(result.current.overview.suggestions.items).toEqual([]);
});

it('asks every section again on a pull to refresh, and spins until all answer', async () => {
  const suggestions = suggestionsMock();
  const { result } = renderOverview([suggestions]);
  await landed(RecipeSuggestionsDocument);
  await shows(result, overview => overview.meals.length > 0);
  const before = suggestions.fired.length;

  act(() => result.current.overview.refresh());

  expect(result.current.overview.refreshing).toBe(true);
  await shows(result, overview => !overview.refreshing);
  expect(suggestions.fired.length).toBeGreaterThan(before);
});

// The plans, counts and lists are the feed's: it reads them again.
it('asks the feed again on a meals retry', async () => {
  const catchUp = jest.spyOn(feedEngine, 'catchUp');
  const { result } = renderOverview();
  await shows(result, overview => overview.meals.length > 0);

  act(() => result.current.overview.retryMeals());

  expect(catchUp).toHaveBeenCalled();
});

it('is no first run while the lists are not read yet', async () => {
  const { result } = renderOverview(
    [suggestionsMock(0)],
    emptyHousehold({ lists: 'unread' }),
  );

  await landed(RecipeSuggestionsDocument);

  expect(result.current.overview.state).toBe('ready');
});

it('is no first run while the homes list has no answer', async () => {
  const { result } = renderOverview(
    [suggestionsMock(0)],
    emptyHousehold({
      homes: 'unread',
      selectedHomeId: null,
      selectedPantryId: null,
    }),
  );

  await landed(RecipeSuggestionsDocument);

  expect(result.current.overview.needsHousehold).toBe(false);
  expect(['error', 'offline']).toContain(result.current.overview.state);
});

it('is not a first run while a list exists', async () => {
  const { result } = renderOverview(
    [suggestionsMock(0)],
    emptyHousehold({ lists: 'weekly' }),
  );

  await landed(RecipeSuggestionsDocument);

  expect(result.current.overview.shopping).not.toBeNull();
  expect(result.current.overview.state).toBe('ready');
});

it('keeps no read running while another tab is in view', async () => {
  const { result } = renderOverview();
  await landed(RecipeSuggestionsDocument);

  act(() => memoryScreen().setFocused(false));

  // A resync refetches every active query. The unread count is `cache-only`,
  // so it never reaches the network; nothing else of Today's may be active.
  const refetched = result.current.client.refetchQueries({ include: 'active' });
  expect(refetched.queries.map(query => query.queryName)).toEqual([
    'NotificationSummary',
  ]);
});

it('counts the pantry switched to, none of the last one’s stacks', async () => {
  const { result } = renderOverview(
    undefined,
    holding({
      homes: [
        {
          ...KITCHEN_HOME,
          pantries: [
            { id: 'p1', name: 'Kitchen', isDefault: true },
            { id: 'p2', name: 'Cellar' },
          ],
        },
      ],
    }),
  );
  await shows(result, overview => overview.counts?.total === 9);

  await act(async () => {
    useStore.setState({ selectedPantryId: 'p2' });
  });

  expect(result.current.overview.counts).toEqual({
    expired: 0,
    expiring: 0,
    lowStock: 0,
    total: 0,
  });
});

it('follows the stacks the device holds as they change', async () => {
  const { result } = renderOverview();
  await shows(result, overview => overview.counts?.expired === 6);

  act(() => {
    heldReplicaWrites()?.applyServer({
      removed: [{ table: 'pantry_item', id: 'p1-stack-0' }],
    });
  });

  await shows(result, overview => overview.counts?.expired === 5);
});

describe('a home with no pantry', () => {
  const pantryless = () =>
    holding({ homes: [BARE_HOME], selectedPantryId: null });

  it('settles with its meals and no counts', async () => {
    const { result } = renderOverview([suggestionsMock()], pantryless());

    await shows(result, overview => overview.meals.length > 0);

    expect(result.current.overview.state).toBe('ready');
    expect(result.current.overview.counts).toBeNull();
  });

  it('shows no counts once the pantry that had them is deleted', async () => {
    const { result } = renderOverview();
    await shows(result, overview => overview.counts !== null);

    act(() => {
      heldReplicaWrites()?.applyServer({
        removed: [{ table: 'pantry', id: 'p1' }],
      });
    });

    await shows(result, overview => overview.counts === null);
    expect(result.current.overview.state).toBe('ready');
  });

  it('is a first run with no plans or lists either', async () => {
    const { result } = renderOverview(
      [suggestionsMock(0)],
      emptyHousehold({ homes: [BARE_HOME], selectedPantryId: null }),
    );

    await landed(RecipeSuggestionsDocument);

    expect(result.current.overview.state).toBe('empty');
  });

  it('is still loading while the home itself has not arrived', async () => {
    const { result } = renderOverview(
      [suggestionsMock(0)],
      emptyHousehold({
        homes: [{ id: 'h2', name: 'Cabin', pantries: [] }],
        selectedPantryId: null,
      }),
    );

    await landed(RecipeSuggestionsDocument);

    expect(result.current.overview.state).toBe('loading');
  });
});

it('states how many homes the user is in once the selection settles, and null before', async () => {
  const ready = renderOverview([suggestionsMock(0)], emptyHousehold());
  expect(ready.result.current.overview.homeCount).toBe(1);
  ready.unmount();

  const settling = renderOverview(
    [suggestionsMock(0)],
    emptyHousehold({
      selectedHomeId: null,
      selectedPantryId: null,
      ready: false,
    }),
  );
  expect(settling.result.current.overview.homeCount).toBeNull();
});

describe('the plan covering today', () => {
  it('is shown, not the one last opened on Meal Plan', async () => {
    useStore.setState({ selectedMealPlanId: 'mp-next' });
    const cache = holding();
    landPlans(
      [
        PLAN,
        planRow({
          id: 'mp-next',
          startDate: '2026-03-16',
          endDate: '2026-03-22',
        }),
      ],
      MEALS,
    );
    const { result } = renderOverview(undefined, cache);

    await shows(result, overview => overview.meals.length > 0);

    expect(result.current.overview.meals.map(item => item.id)).toEqual(['mi1']);
  });

  it('plans nothing for today when no plan covers it', async () => {
    const cache = holding({ plans: 'none' });
    landPlans(
      [
        planRow({
          id: 'mp-old',
          startDate: '2026-03-01',
          endDate: '2026-03-07',
        }),
      ],
      [meal({ id: 'mi-old', mealPlanId: 'mp-old', date: '2026-03-05' })],
    );
    const { result } = renderOverview(undefined, cache);

    await landed(RecipeSuggestionsDocument);

    expect(result.current.overview.meals).toEqual([]);
    expect(result.current.overview.moreMeals).toBe(false);
  });

  // Plans the feed has not brought are not "nothing planned".
  it('says the meals cannot be read offline before the feed brought the plans', async () => {
    useStore.setState({ apiReachable: false });
    const { result } = renderOverview(undefined, holding({ plans: 'unread' }));

    await shows(result, overview => overview.mealsState === 'offline');

    expect(result.current.overview.meals).toEqual([]);
  });
});

it('reads the meals as ready once the plan covering today is held', async () => {
  const { result } = renderOverview();

  await shows(result, overview => overview.meals.length > 0);

  expect(result.current.overview.mealsState).toBe('ready');
});
