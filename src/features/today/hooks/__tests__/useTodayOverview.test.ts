import { useEffect } from 'react';
import { act } from '@testing-library/react-native';
import { useStore } from '#store';
import { resetSessionScopedStores } from '#store/sessionScopedStores';
import { todayKey } from '#utils/dateUtils';
import { addDaysToKey } from '#domain/dateKey';
import type { PlannedMeal } from '#entities/mealPlan/domain/mealPlan';
import { aHome } from '#/test-utils/builders/home';
import {
  aMealPlan,
  aPlannedMeal,
  aPlanNotRead,
  noMealPlans,
} from '#/test-utils/builders/mealPlan';
import {
  aPantry,
  aPantryItem,
  type PantryItemSeed,
} from '#/test-utils/builders/pantry';
import {
  appForegrounded,
  EdgeServer,
  renderHookOnDevice,
  settled,
  standIn,
} from '#/test-utils/builders/renderOnDevice';
import {
  aListLine,
  aShoppingList,
  noShoppingLists,
} from '#/test-utils/builders/shoppingList';
import { seedDevice, type Seed } from '#/test-utils/builders/seed';
import { withDeadline } from '#/test-utils/cacheWaits';
import {
  answerReach,
  reachChangedElsewhere,
  reachRead,
  reachReads,
  refuseReach,
} from '#/test-utils/builders/feed';
import { FeatureFlagName, SyncScopeKind } from '#graphql/generated/schemaTypes';
import { MyFeatureFlagsDocument } from '#operations/user/featureFlags.generated';
import { RecipeSuggestionsDocument } from '#features/recipes/hooks/useServerRecipeSuggestions.generated';
import { MealTimesDocument } from '#features/mealPlan/hooks/useMealIsOver.generated';
import { navigationRef } from '#services/NavigationService';
import { useTodayOverview } from '#features/today/hooks/useTodayOverview';

const TODAY = todayKey();
const ME = 'user-1';

const KITCHEN = aHome({ id: 'h1', name: 'Test Home', pantries: ['p1'] });
/** The same home with no pantry. */
const BARE = aHome({ id: 'h1', name: 'Test Home' });

const COOK = {
  id: ME,
  email: 'cook@example.com',
  isEmailVerified: true,
  isOnboarded: true,
};

interface Stock {
  total: number;
  /** Past their date. */
  expired?: number;
  /** Due within days. */
  expiring?: number;
}

/** The selected pantry, `p1`, holding one-piece stacks, and `more`. */
const stocked = (
  { total, expired = 0, expiring = 0 }: Stock,
  more: readonly PantryItemSeed[] = [],
) =>
  aPantry({
    id: 'p1',
    homeId: 'h1',
    name: 'Kitchen',
    selected: true,
    items: [
      ...Array.from({ length: total }, (_, index) =>
        aPantryItem({
          id: `stack-${index}`,
          expiresOn:
            index < expired
              ? addDaysToKey(TODAY, -1)
              : index < expired + expiring
              ? addDaysToKey(TODAY, 2)
              : null,
        }),
      ),
      ...more,
    ],
  });

/** The weekly list, five of its twelve lines still to buy. */
const WEEKLY = aShoppingList({
  id: 'l1',
  name: 'Weekly',
  isDefault: true,
  home: { id: 'h1', name: 'Test Home' },
  lines: Array.from({ length: 12 }, (_, index) =>
    aListLine({ id: `line-${index}`, bought: index < 7 }),
  ),
});

/** A plan covering today, holding `meals`. */
const THIS_WEEK = 'This week';
const thisWeek = (meals: readonly PlannedMeal[]) =>
  aMealPlan({
    id: 'mp1',
    name: THIS_WEEK,
    startsOn: addDaysToKey(TODAY, -1),
    endsOn: addDaysToKey(TODAY, 5),
    meals,
  });

const MEALS = [
  aPlannedMeal({
    id: 'mi1',
    plannedOn: TODAY,
    recipe: { id: 'r1' },
    customMealName: null,
  }),
  aPlannedMeal({
    id: 'mi2',
    plannedOn: addDaysToKey(TODAY, 1),
    mealType: 'LUNCH',
    recipe: { id: 'r2' },
    customMealName: null,
  }),
];

/** The server's pantry suggestions for the person, on or off. */
const suggestionsFlag = (enabled: boolean) => ({
  me: {
    id: ME,
    featureFlags: [
      { flag: FeatureFlagName.PantrySuggestions, isEnabled: enabled },
    ],
  },
});

/** What the server answers: its flag, Recipes' suggestions, no meal times. */
const serving = (count: number, suggestionsOn: boolean) =>
  new EdgeServer()
    .answers(MyFeatureFlagsDocument, suggestionsFlag(suggestionsOn))
    .answers(RecipeSuggestionsDocument, {
      recipeSuggestions: Array.from({ length: count }, (_, index) => ({
        coveragePercent: 80,
        recipe: { id: `s${index + 1}`, name: `Recipe ${index + 1}` },
      })),
    })
    .answers(MealTimesDocument, { me: { id: ME, mealTimes: [] } });

interface Visit {
  /** The homes the device holds, or none read yet. */
  homes?: readonly Seed[] | 'unread';
  /** The selected pantry's stacks; null for a home with none. */
  stock?: Stock | null;
  /** The lists the device holds: the weekly list, none, or none read yet. */
  lists?: 'weekly' | 'none' | 'unread';
  /** The plans the device holds: this week's, none, or none read yet. */
  plans?: 'week' | 'none' | 'unread';
  /** More the device holds. */
  more?: readonly Seed[];
  /** How many recipes the server suggests. */
  suggests?: number;
  /** Whether the server has pantry suggestions on for the person. */
  suggestionsOn?: boolean;
  /** What the app has selected, over what the seeds select. */
  selection?: {
    selectedHomeId?: string | null;
    selectedPantryId?: string | null;
    isHomeSelectionReady?: boolean;
  };
  /** The change feed runs, reading what the account reaches. */
  feed?: boolean;
  /** The server refuses the feed's read of what the account reaches. */
  refusesReach?: boolean;
  /** An app foreground re-reads what is shown, as the host connects it. */
  resync?: boolean;
}

type Overview = ReturnType<typeof useTodayOverview>;
const renderListeners = new Set<(overview: Overview) => void>();

function renderOverview({
  homes = [KITCHEN],
  stock = { total: 9, expired: 6, expiring: 3 },
  lists = 'weekly',
  plans = 'week',
  more = [],
  suggests = 5,
  suggestionsOn = true,
  selection = {},
  feed = false,
  refusesReach = false,
  resync = false,
}: Visit = {}) {
  const server = serving(suggests, suggestionsOn);
  if (refusesReach) refuseReach(server);
  seedDevice(
    ...(homes === 'unread' ? [] : homes),
    ...(homes !== 'unread' && stock ? [stocked(stock)] : []),
    ...(lists === 'weekly'
      ? [WEEKLY]
      : lists === 'none'
      ? [noShoppingLists]
      : []),
    ...(plans === 'week' ? [thisWeek(MEALS)] : []),
    ...(plans === 'none' ? [noMealPlans] : []),
    ...more,
  );
  useStore.setState(selection);
  const view = renderHookOnDevice(
    () => {
      const overview = useTodayOverview();
      // Told of every committed render, before `result.current` is updated.
      useEffect(() => {
        for (const listener of [...renderListeners]) listener(overview);
      });
      return { overview };
    },
    { link: server.link, feed, resync, screens: { Profile: standIn } },
  );
  return { ...view, server };
}

/** A household with nothing stocked, listed or planned, unless a case says. */
const emptyHousehold = (over: Visit = {}) =>
  renderOverview({
    stock: { total: 0 },
    lists: 'none',
    plans: 'none',
    suggests: 0,
    ...over,
  });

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

beforeEach(() => {
  jest.restoreAllMocks();
  renderListeners.clear();
  resetSessionScopedStores();
  useStore.setState({
    user: COOK,
    isOnline: true,
    apiReachable: true,
    selectedHomeId: null,
    selectedPantryId: null,
    isHomeSelectionReady: true,
  });
});

it('previews no suggestions with pantry suggestions switched off', async () => {
  const { result, server } = renderOverview({ suggestionsOn: false });

  await server.answered(MyFeatureFlagsDocument);
  await shows(result, overview => overview.meals.length > 0);

  expect(server.requestsFor(RecipeSuggestionsDocument)).toHaveLength(0);
  expect(result.current.overview.suggestions).toEqual({
    items: [],
    loading: false,
    fromPantry: false,
  });
});

// The server owns this flag, so it can switch off while Today is open; the
// read then stops, but keeps its last rows.
it('drops the suggestions it shows once they are switched off', async () => {
  const { result, server } = renderOverview({ resync: true });
  await server.answered(RecipeSuggestionsDocument);
  expect(result.current.overview.suggestions.items).toHaveLength(3);
  const flagReads = server.requestsFor(MyFeatureFlagsDocument).length;

  server.answers(MyFeatureFlagsDocument, suggestionsFlag(false));
  // The person comes back to the app, and the resync reads the flags again.
  await appForegrounded();
  await server.answered(MyFeatureFlagsDocument, flagReads + 1);
  await settled();

  expect(result.current.overview.suggestions.items).toEqual([]);
});

it('asks every section again on a pull to refresh, and spins until all answer', async () => {
  const { result, server } = renderOverview();
  await server.answered(RecipeSuggestionsDocument);
  await shows(result, overview => overview.meals.length > 0);
  const before = server.requestsFor(RecipeSuggestionsDocument).length;

  act(() => result.current.overview.refresh());

  expect(result.current.overview.refreshing).toBe(true);
  await shows(result, overview => !overview.refreshing);
  expect(server.requestsFor(RecipeSuggestionsDocument).length).toBeGreaterThan(
    before,
  );
});

// The plans, counts and lists are the feed's: it reads them again.
it('asks the feed again on a meals retry', async () => {
  const { result, server } = renderOverview({ feed: true });
  await shows(result, overview => overview.meals.length > 0);
  await reachRead(server);

  await act(() => result.current.overview.retryMeals());

  await reachRead(server, 2);
  expect(reachReads(server)).toHaveLength(2);
});

it('is no first run while the lists are not read yet', async () => {
  const { result, server } = emptyHousehold({ lists: 'unread' });

  await server.answered(RecipeSuggestionsDocument);

  expect(result.current.overview.state).toBe('ready');
});

it('is no first run, and waits, while the homes are on their way', async () => {
  const { result, server } = emptyHousehold({ homes: 'unread' });

  await server.answered(RecipeSuggestionsDocument);

  expect(result.current.overview.needsHousehold).toBe(false);
  expect(result.current.overview.state).toBe('loading');
});

it('says the homes failed once the feed cannot read them', async () => {
  const { result, server } = emptyHousehold({
    homes: 'unread',
    feed: true,
    refusesReach: true,
  });

  await reachRead(server);
  await shows(result, overview => overview.state === 'error');

  expect(result.current.overview.needsHousehold).toBe(false);
});

it('says the homes are offline while the API cannot be reached', async () => {
  useStore.setState({ isOnline: false, apiReachable: false });
  const { result } = emptyHousehold({ homes: 'unread' });

  expect(result.current.overview.needsHousehold).toBe(false);
  expect(result.current.overview.state).toBe('offline');
});

it('is not a first run while a list exists', async () => {
  const { result, server } = emptyHousehold({ lists: 'weekly' });

  await server.answered(RecipeSuggestionsDocument);

  expect(result.current.overview.shopping).not.toBeNull();
  expect(result.current.overview.state).toBe('ready');
});

it('keeps no read running while another screen covers Today', async () => {
  const { server } = renderOverview({ resync: true });
  await server.answered(RecipeSuggestionsDocument);
  await server.answered(MealTimesDocument);
  act(() => navigationRef.navigate('Profile'));
  const before = server.received.length;
  const timesReads = server.requestsFor(MealTimesDocument).length;
  const flagReads = server.requestsFor(MyFeatureFlagsDocument).length;

  await appForegrounded();
  await server.answered(MealTimesDocument, timesReads + 1);
  await server.answered(MyFeatureFlagsDocument, flagReads + 1);
  await settled();

  // A resync asks every running read again: of the reads Today shows, only
  // its own meal times run while hidden. The flags read is the session's.
  expect(
    server.received
      .slice(before)
      .map(request => request.operation)
      .filter(name => name !== 'MyFeatureFlags'),
  ).toEqual(['MealTimes']);
});

it('counts the pantry switched to, none of the last one’s stacks', async () => {
  const { result } = renderOverview({
    homes: [aHome({ id: 'h1', name: 'Test Home', pantries: ['p1', 'p2'] })],
  });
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
    seedDevice(
      stocked({ total: 9, expired: 6, expiring: 3 }, [
        aPantryItem({ id: 'stack-late', expiresOn: addDaysToKey(TODAY, -3) }),
      ]),
    );
  });

  await shows(result, overview => overview.counts?.expired === 7);
});

describe('a home with no pantry', () => {
  it('settles with its meals and no counts', async () => {
    const { result } = renderOverview({ homes: [BARE], stock: null });

    await shows(result, overview => overview.meals.length > 0);

    expect(result.current.overview.state).toBe('ready');
    expect(result.current.overview.counts).toBeNull();
  });

  it('shows no counts once the pantry that had them is deleted', async () => {
    const { result, server } = renderOverview({ feed: true });
    await shows(result, overview => overview.counts !== null);

    answerReach(server, [
      { kind: SyncScopeKind.Home, id: 'h1' },
      { kind: SyncScopeKind.ShoppingList, id: 'l1' },
      { kind: SyncScopeKind.MealPlan, id: 'mp1' },
    ]);
    await reachChangedElsewhere(server);

    await shows(result, overview => overview.counts === null);
    expect(result.current.overview.state).toBe('ready');
  });

  it('is a first run with no plans or lists either', async () => {
    const { result, server } = emptyHousehold({ homes: [BARE], stock: null });

    await server.answered(RecipeSuggestionsDocument);

    expect(result.current.overview.state).toBe('empty');
  });

  it('is still loading while the home itself has not arrived', async () => {
    const { result, server } = emptyHousehold({
      homes: [aHome({ id: 'h2', name: 'Cabin' })],
      stock: null,
      selection: { selectedHomeId: 'h1', selectedPantryId: null },
    });

    await server.answered(RecipeSuggestionsDocument);

    expect(result.current.overview.state).toBe('loading');
    expect(result.current.overview.countsLoading).toBe(false);
  });

  it('is not what a home whose pantries are still to be read is', async () => {
    const pantriesUnread = aHome({
      id: 'h1',
      name: 'Test Home',
      pantries: ['p1'],
      pantriesRead: false,
    });
    const { result } = emptyHousehold({ homes: [pantriesUnread], stock: null });

    expect(result.current.overview.state).toBe('loading');
    expect(result.current.overview.countsLoading).toBe(true);
    expect(result.current.overview.dataHeld).toBe(false);

    // Out of reach, they are not on their way either.
    await act(async () => {
      useStore.setState({ apiReachable: false });
    });
    expect(result.current.overview.state).toBe('offline');
    expect(result.current.overview.countsLoading).toBe(false);
  });
});

it('states how many homes the user is in once the selection settles, and null before', async () => {
  const ready = emptyHousehold();
  expect(ready.result.current.overview.homeCount).toBe(1);
  ready.unmount();

  const settling = emptyHousehold({
    selection: {
      selectedHomeId: null,
      selectedPantryId: null,
      isHomeSelectionReady: false,
    },
  });
  expect(settling.result.current.overview.homeCount).toBeNull();
});

describe('the plans covering today', () => {
  it('are shown, not the one last opened on Meal Plan', async () => {
    useStore.setState({ selectedMealPlanId: 'mp-next' });
    const { result } = renderOverview({
      more: [
        aMealPlan({
          id: 'mp-next',
          startsOn: addDaysToKey(TODAY, 6),
          endsOn: addDaysToKey(TODAY, 12),
          meals: [aPlannedMeal({ id: 'mi-next', plannedOn: TODAY })],
        }),
      ],
    });

    await shows(result, overview => overview.meals.length > 0);

    expect(result.current.overview.meals).toEqual([
      expect.objectContaining({ id: 'mi1', planName: undefined }),
    ]);
    expect(result.current.overview.planToShow).toBe('mp1');
  });

  it('show their meals together, each naming its plan, from the next one’s', async () => {
    const { result } = renderOverview({
      more: [
        aMealPlan({
          id: 'mp-kids',
          name: 'Kids’ meals',
          startsOn: TODAY,
          endsOn: TODAY,
          meals: [
            aPlannedMeal({
              id: 'mi-kids',
              plannedOn: TODAY,
              mealType: 'BREAKFAST',
            }),
          ],
        }),
      ],
    });

    await shows(result, overview => overview.meals.length > 1);

    const { meals, planToShow } = result.current.overview;
    expect(meals.map(({ id, planName }) => [id, planName])).toEqual([
      ['mi-kids', 'Kids’ meals'],
      ['mi1', THIS_WEEK],
    ]);
    expect(planToShow).toBe('mp-kids');
  });

  it('open on the one picked on Meal Plan with no meal today', async () => {
    useStore.setState({ selectedMealPlanId: 'mp-empty' });
    const { result } = renderOverview({
      plans: 'unread',
      more: [
        thisWeek([]),
        aMealPlan({ id: 'mp-empty', startsOn: TODAY, endsOn: TODAY }),
        aMealPlan({
          id: 'mp-last',
          startsOn: TODAY,
          endsOn: addDaysToKey(TODAY, 1),
        }),
      ],
    });

    await shows(result, overview => overview.mealsState === 'ready');

    expect(result.current.overview.meals).toEqual([]);
    expect(result.current.overview.planToShow).toBe('mp-empty');
  });

  it('are shown while the feed is still bringing the others', async () => {
    const { result } = renderOverview({ more: [aPlanNotRead] });

    await shows(result, overview => overview.meals.length > 0);

    expect(result.current.overview.mealsState).toBe('ready');
  });

  it('plan nothing for today when none covers it', async () => {
    const { result, server } = renderOverview({
      plans: 'unread',
      more: [
        aMealPlan({
          id: 'mp-old',
          startsOn: addDaysToKey(TODAY, -9),
          endsOn: addDaysToKey(TODAY, -3),
          meals: [
            aPlannedMeal({ id: 'mi-old', plannedOn: addDaysToKey(TODAY, -5) }),
          ],
        }),
      ],
    });

    await server.answered(RecipeSuggestionsDocument);

    expect(result.current.overview.meals).toEqual([]);
    expect(result.current.overview.moreMeals).toBe(false);
  });

  // Plans the feed has not brought are not "nothing planned".
  it('cannot be read offline before the feed brought them', async () => {
    useStore.setState({ apiReachable: false });
    const { result } = renderOverview({ plans: 'unread' });

    await shows(result, overview => overview.mealsState === 'offline');

    expect(result.current.overview.meals).toEqual([]);
  });
});
