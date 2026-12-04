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
import { connectionOf } from '#/test-utils/fixtures/connectionOf';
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
import { GetMealPlansDocument } from '#features/mealPlan/graphql/mealPlan.generated';
import {
  CurrentMealPlanDocument,
  GetMealPlanDocument,
} from '#features/mealPlan/screens/useMealPlan.generated';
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
}

function holding({
  homes = [KITCHEN_HOME],
  selectedHomeId = 'h1',
  selectedPantryId = 'p1',
  ready = true,
  stock = stats(9, 6, 3),
  lists = 'weekly',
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
  useStore.setState({
    selectedHomeId,
    selectedPantryId,
    isHomeSelectionReady: ready,
  });
  return makeCache();
}

/** A household with nothing stocked or listed, unless a case says. */
const emptyHousehold = (over: Household = {}) =>
  holding({ stock: stats(0, 0, 0), lists: 'none', ...over });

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

const PLAN = { id: 'mp1', startDate: '2026-03-09', endDate: '2026-03-15' };

/** A meal as a plan's mock states it; the SDL completes the rest. */
interface MealFixture {
  id: string;
  date: string;
  mealType: MealType;
  isCompleted?: boolean;
  customMealName: string | null;
  recipe: { id: string; name: string } | null;
}

const MEALS = connectionOf<MealFixture>([
  {
    id: 'mi1',
    date: TODAY,
    mealType: MealType.Dinner,
    isCompleted: false,
    customMealName: null,
    recipe: { id: 'r1', name: 'Shakshuka' },
  },
  {
    id: 'mi2',
    date: '2026-03-11',
    mealType: MealType.Lunch,
    customMealName: null,
    recipe: { id: 'r2', name: 'Soup' },
  },
]);

/** Every kind of meal today, in the day's order, `done` marked done. */
const fullDay = (done: MealType[] = []) =>
  connectionOf<MealFixture>(
    [
      MealType.Breakfast,
      MealType.Brunch,
      MealType.Lunch,
      MealType.Snack,
      MealType.Dinner,
      MealType.Dessert,
    ].map(mealType => ({
      id: mealType,
      date: TODAY,
      mealType,
      isCompleted: done.includes(mealType),
      customMealName: mealType,
      recipe: null,
    })),
  );

/** The server naming the plan covering today; without it, the list decides. */
const currentPlanMock = ({
  none = false,
  fails = false,
  held = false,
  meals = MEALS,
} = {}) =>
  fails
    ? recordMock(CurrentMealPlanDocument, {
        error: new Error('Network request failed'),
      })
    : recordMock(CurrentMealPlanDocument, {
        held,
        data: {
          currentMealPlan: none
            ? null
            : { ...PLAN, mealPlanItemsConnection: meals },
        },
      });

const plansMock = (withPlan = true) =>
  recordMock(GetMealPlansDocument, {
    data: { mealPlans: connectionOf(withPlan ? [PLAN] : []) },
  });

const planMock = (meals = MEALS) =>
  recordMock(GetMealPlanDocument, {
    data: { mealPlan: { ...PLAN, mealPlanItemsConnection: meals } },
  });

/** Today as `meals` plans it, every other section as by default. */
const mocksFor = (meals: typeof MEALS) => [
  currentPlanMock({ meals }),
  plansMock(),
  planMock(meals),
  suggestionsMock(),
];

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

/** Nothing planned, and no suggestions. */
const nothingPlanned = () => [
  currentPlanMock({ none: true }),
  plansMock(false),
  suggestionsMock(0),
];

type Overview = ReturnType<typeof useTodayOverview>;
const renderListeners = new Set<(overview: Overview) => void>();

function renderOverview(
  mocks: ReturnType<typeof recordMock>[] = [
    currentPlanMock(),
    plansMock(),
    planMock(),
    suggestionsMock(),
  ],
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
  const { result } = renderOverview(mocksFor(fullDay([MealType.Breakfast])));

  await shows(result, overview => overview.meals.length > 0);

  expect(result.current.overview.meals.map(meal => meal.id)).toEqual([
    MealType.Lunch,
    MealType.Snack,
    MealType.Dinner,
  ]);
  expect(result.current.overview.moreMeals).toBe(true);
});

it('lists no meal once all of today’s are done, and says the day held some', async () => {
  const { result } = renderOverview(mocksFor(fullDay(Object.values(MealType))));

  await shows(result, overview => overview.moreMeals);

  expect(result.current.overview.meals).toEqual([]);
});

it('previews no suggestions with pantry suggestions switched off', async () => {
  jest.mocked(useFeatureFlag).mockReturnValue(false);
  const suggestions = suggestionsMock();
  const { result } = renderOverview([
    currentPlanMock(),
    plansMock(),
    suggestions,
  ]);

  await landed(CurrentMealPlanDocument, GetMealPlansDocument);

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
  const plans = plansMock();
  const suggestions = suggestionsMock();
  const catchUp = jest.spyOn(feedEngine, 'catchUp');
  const { result } = renderOverview([
    currentPlanMock(),
    plans,
    planMock(),
    suggestions,
  ]);
  await landed(GetMealPlansDocument, RecipeSuggestionsDocument);
  await shows(result, overview => overview.meals.length > 0);
  const reads = [plans, suggestions];
  const before = reads.map(mock => mock.fired.length);
  catchUp.mockClear();

  act(() => result.current.overview.refresh());

  expect(result.current.overview.refreshing).toBe(true);
  await shows(result, overview => !overview.refreshing);
  reads.forEach((mock, index) => {
    expect(mock.fired.length).toBeGreaterThan(before[index] ?? 0);
  });
  // The counts and the lists are the feed's.
  expect(catchUp).toHaveBeenCalled();
});

it("reads the plan once, with the server's answer for today, when the list answers first", async () => {
  const current = currentPlanMock({ held: true });
  const plan = planMock();
  const { result } = renderOverview([
    current,
    plansMock(),
    plan,
    suggestionsMock(),
  ]);
  await landed(GetMealPlansDocument);

  expect(result.current.overview.mealsState).toBe('loading');

  current.release();
  await landed(CurrentMealPlanDocument);
  await shows(result, overview => overview.meals.length > 0);

  expect(plan.fired).toHaveLength(0);
});

it('reads the plans and the plan again on a meals retry', async () => {
  const plan = planMock();
  const { result } = renderOverview([
    currentPlanMock(),
    plansMock(),
    plan,
    suggestionsMock(),
  ]);
  // The plan comes with the server's answer for today, so is not read alone.
  await landed(CurrentMealPlanDocument, GetMealPlansDocument);
  await shows(result, overview => overview.meals.length > 0);
  expect(plan.fired).toHaveLength(0);

  act(() => result.current.overview.retryMeals());

  await log.landed(GetMealPlansDocument, 2);
  await log.landed(GetMealPlanDocument);
});

it('is no first run while the lists are not read yet', async () => {
  const { result } = renderOverview(
    nothingPlanned(),
    emptyHousehold({ lists: 'unread' }),
  );

  await landed(GetMealPlansDocument);

  expect(result.current.overview.state).toBe('ready');
});

it('is no first run while the homes list has no answer', async () => {
  const { result } = renderOverview(
    [plansMock(false)],
    emptyHousehold({
      homes: 'unread',
      selectedHomeId: null,
      selectedPantryId: null,
    }),
  );

  await landed(GetMealPlansDocument);

  expect(result.current.overview.needsHousehold).toBe(false);
  expect(['error', 'offline']).toContain(result.current.overview.state);
});

it('is not a first run while a list exists', async () => {
  const { result } = renderOverview(
    nothingPlanned(),
    emptyHousehold({ lists: 'weekly' }),
  );

  await landed(GetMealPlansDocument);

  expect(result.current.overview.shopping).not.toBeNull();
  expect(result.current.overview.state).toBe('ready');
});

it('keeps no read running while another tab is in view', async () => {
  const { result } = renderOverview();
  await landed(GetMealPlansDocument, RecipeSuggestionsDocument);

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
    const { result } = renderOverview(
      [currentPlanMock(), plansMock(), suggestionsMock()],
      pantryless(),
    );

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
      nothingPlanned(),
      emptyHousehold({ homes: [BARE_HOME], selectedPantryId: null }),
    );

    await landed(GetMealPlansDocument);

    expect(result.current.overview.state).toBe('empty');
  });

  it('is still loading while the home itself has not arrived', async () => {
    const { result } = renderOverview(
      nothingPlanned(),
      emptyHousehold({
        homes: [{ id: 'h2', name: 'Cabin', pantries: [] }],
        selectedPantryId: null,
      }),
    );

    await landed(GetMealPlansDocument);

    expect(result.current.overview.state).toBe('loading');
  });
});

it('states how many homes the user is in once the selection settles, and null before', async () => {
  const ready = renderOverview(nothingPlanned(), emptyHousehold());
  expect(ready.result.current.overview.homeCount).toBe(1);
  ready.unmount();

  const settling = renderOverview(
    nothingPlanned(),
    emptyHousehold({
      selectedHomeId: null,
      selectedPantryId: null,
      ready: false,
    }),
  );
  expect(settling.result.current.overview.homeCount).toBeNull();
});

describe("when the server cannot name today's plan", () => {
  it('shows the plan covering today, not the one last opened on Meal Plan', async () => {
    useStore.setState({ selectedMealPlanId: 'mp-next' });
    const plans = recordMock(GetMealPlansDocument, {
      data: {
        mealPlans: connectionOf([
          { id: 'mp-next', startDate: '2026-03-16', endDate: '2026-03-22' },
          PLAN,
        ]),
      },
    });
    const { result } = renderOverview([
      currentPlanMock({ fails: true }),
      plans,
      planMock(),
      suggestionsMock(),
    ]);

    await shows(result, overview => overview.meals.length > 0);

    expect(result.current.overview.meals).toHaveLength(1);
    expect(result.current.overview.meals[0]?.id).toBe('mi1');
  });

  it('plans nothing for today when no plan covers it', async () => {
    const OLD_PLAN = {
      id: 'mp-old',
      startDate: '2026-03-01',
      endDate: '2026-03-07',
    };
    const plan = recordMock(GetMealPlanDocument, {
      data: {
        mealPlan: {
          ...OLD_PLAN,
          mealPlanItemsConnection: connectionOf([
            {
              id: 'mi-old',
              date: '2026-03-05',
              mealType: MealType.Dinner,
              customMealName: null,
              recipe: { id: 'r1', name: 'Shakshuka' },
            },
          ]),
        },
      },
    });
    const { result } = renderOverview([
      currentPlanMock({ fails: true }),
      recordMock(GetMealPlansDocument, {
        data: { mealPlans: connectionOf([OLD_PLAN]) },
      }),
      plan,
      suggestionsMock(),
    ]);

    await landed(GetMealPlanDocument);

    expect(plan.fired).toHaveLength(1);
    expect(result.current.overview.meals).toEqual([]);
  });

  it('reads the plan once when the day’s list answers after it', async () => {
    const oldPlan = {
      id: 'mp-old',
      startDate: '2026-03-01',
      endDate: '2026-03-07',
    };
    const list = recordMock(GetMealPlansDocument, {
      data: { mealPlans: connectionOf([oldPlan]) },
      match: vars => !vars.filters,
    });
    const daysList = recordMock(GetMealPlansDocument, {
      data: { mealPlans: connectionOf([oldPlan]) },
      match: vars => !!vars.filters,
      held: true,
    });
    const plan = recordMock(GetMealPlanDocument, {
      data: {
        mealPlan: { ...oldPlan, mealPlanItemsConnection: connectionOf([]) },
      },
    });
    renderOverview([
      currentPlanMock({ fails: true }),
      list,
      daysList,
      plan,
      suggestionsMock(),
    ]);
    await landed(GetMealPlanDocument);

    daysList.release();
    await log.landed(GetMealPlansDocument, 2);

    expect(plan.fired).toHaveLength(1);
  });

  it('says the meals cannot be read offline when the plan is listed but not held', async () => {
    useStore.setState({ apiReachable: false });
    const { result } = renderOverview([
      currentPlanMock({ fails: true }),
      plansMock(),
      recordMock(GetMealPlanDocument, {
        error: new Error('Network request failed'),
      }),
      suggestionsMock(),
    ]);

    await landed(GetMealPlanDocument);

    expect(result.current.overview.meals).toEqual([]);
    expect(result.current.overview.mealsState).toBe('offline');
  });
});

it('reads the meals as ready once the plan covering today is held', async () => {
  const { result } = renderOverview();

  await shows(result, overview => overview.meals.length > 0);

  expect(result.current.overview.mealsState).toBe('ready');
});
