import {
  act,
  fireEvent,
  screen,
  userEvent,
  within,
} from '@testing-library/react-native';
import { useStore } from '#store';
import { resetSessionScopedStores } from '#store/sessionScopedStores';
import { translateIn } from '#i18n';
import { todayKey } from '#utils/dateUtils';
import { addDaysToKey } from '#domain/dateKey';
import { kitTestIDs } from '#components/testIDs';
import { NativePerformanceService } from '#services/performance/NativePerformanceService';
import * as tutorialSequence from '#hooks/ui/useTutorialSequence';
import { tutorialSession } from '#hooks/app/tutorialSession';
import { GUIDE_TOURS } from '#domain/guides';
import type { MealType, PlannedMeal } from '#entities/mealPlan/domain/mealPlan';
import { anAccount } from '#/test-utils/builders/account';
import { aDeviceProfile } from '#/test-utils/builders/deviceProfile';
import { aHome, noHomes } from '#/test-utils/builders/home';
import {
  aMealPlan,
  aPlannedMeal,
  noMealPlans,
} from '#/test-utils/builders/mealPlan';
import { aNotification } from '#/test-utils/builders/notification';
import { aPantry, aPantryItem } from '#/test-utils/builders/pantry';
import { aRecipe } from '#/test-utils/builders/recipe';
import {
  EdgeServer,
  standIn,
  standInText,
} from '#/test-utils/builders/renderOnDevice';
import {
  addMenuEntries,
  pressAdd,
  renderTabOnDevice,
} from '#/test-utils/builders/homeTabs';
import {
  aListLine,
  aShoppingList,
  noShoppingLists,
} from '#/test-utils/builders/shoppingList';
import { seedDevice, type Seed } from '#/test-utils/builders/seed';
import { reachRead, reachReads } from '#/test-utils/builders/feed';
import type { LaidOut } from '#/test-utils/builders/layout';
import {
  FeatureFlagName,
  MembershipRole,
} from '#graphql/generated/schemaTypes';
import { MyFeatureFlagsDocument } from '#operations/user/featureFlags.generated';
import {
  MarkRecipeAsCookedDocument,
  RecipeIngredientMatchesDocument,
} from '#features/recipes/graphql/recipe.generated';
import { RecipeSuggestionsDocument } from '#features/recipes/hooks/useServerRecipeSuggestions.generated';
import { MealTimesDocument } from '#features/mealPlan/hooks/useMealIsOver.generated';
import { todayTestIDs } from '#features/today/testIDs';
import { pantryTestIDs } from '#features/pantry/testIDs';
import { shoppingListTestIDs } from '#features/shoppingList/testIDs';
import { recipesTestIDs } from '#features/recipes/testIDs';
import { mealPlanTestIDs } from '#features/mealPlan/testIDs';
import { catalogTestIDs } from '#features/catalog/testIDs';
import { Telemetry } from '#services/telemetry';
import { startTodayClock } from '#services/telemetry/todayReady';
import { counted } from '#/test-utils/countedEvents';
import { pullToRefresh } from '#/test-utils/pullToRefresh';

const t = translateIn('today');
const tRecipes = translateIn('recipes');

/**
 * The routes Today opens beside the tabs. Its adds and section actions open the
 * other tabs, which mount for real over what the device holds.
 */
const reached = {
  HomeManagement: standIn,
  Notifications: standIn,
  Profile: standIn,
  FilteredPantryItems: standIn,
  RecipeDetail: standIn,
};

/** The other tabs' main screens, each mounted once its tab is first shown. */
const TAB_SCREENS = {
  Pantry: pantryTestIDs.screen,
  ShoppingList: shoppingListTestIDs.screen,
  Recipe: recipesTestIDs.recipesScreen,
  MealPlan: mealPlanTestIDs.screen,
};

const showingTab = (tab: keyof typeof TAB_SCREENS) =>
  screen.getByTestId(TAB_SCREENS[tab]);

/** Where the device lays out Today's title. */
const TITLE_RECT: LaidOut = { x: 16, y: 60, width: 140, height: 28 };

const TODAY = todayKey();
const ME = 'user-1';

const KITCHEN = aHome({ id: 'h1', name: 'Test Home', pantries: ['p1'] });
const GUEST_KITCHEN = aHome({
  id: 'h1',
  name: 'Test Home',
  pantries: ['p1'],
  role: MembershipRole.Guest,
});
const CABIN = aHome({ id: 'h2', name: 'Cabin' });

/** Signed in since before Getting started shipped, so the tiles show. */
const COOK = {
  id: ME,
  email: 'cook@example.com',
  isEmailVerified: true,
  isOnboarded: true,
  createdAt: '2026-01-05T09:00:00Z',
};

/** A plan covering today, holding `meals`; the person's own unless `shared`. */
const THIS_WEEK = 'This week';
const thisWeek = (meals: readonly PlannedMeal[], shared: boolean) =>
  aMealPlan({
    id: 'mp1',
    name: THIS_WEEK,
    ...(shared ? { ownerId: 'user-2', homeId: 'h1' } : {}),
    startsOn: addDaysToKey(TODAY, -1),
    endsOn: addDaysToKey(TODAY, 5),
    meals,
  });

const MEALS = [
  aPlannedMeal({
    id: 'mi1',
    plannedOn: TODAY,
    mealType: 'DINNER',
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

/** The recipes the planned meals name. */
const PLANNED_RECIPES = [
  aRecipe({ id: 'r1', name: 'Shakshuka' }),
  aRecipe({ id: 'r2', name: 'Soup' }),
];

/** A full day, one meal of each kind but brunch, `done` marked done. */
const FULL_DAY: { id: string; mealType: MealType; name: string }[] = [
  { id: 'breakfast', mealType: 'BREAKFAST', name: 'Bagels' },
  { id: 'lunch', mealType: 'LUNCH', name: 'Greek Salad' },
  { id: 'snack', mealType: 'SNACK', name: 'Cashews' },
  { id: 'dinner', mealType: 'DINNER', name: 'Pasta Fagioli' },
  { id: 'dessert', mealType: 'DESSERT', name: 'Affogato' },
];
const fullDay = (done: string[] = []) =>
  FULL_DAY.map(({ id, mealType, name }) =>
    aPlannedMeal({
      id,
      plannedOn: TODAY,
      mealType,
      isCompleted: done.includes(id),
      customMealName: name,
    }),
  );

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

interface Stock {
  total: number;
  /** Past their date. */
  expired?: number;
  /** Due within days. */
  expiring?: number;
}

/** The selected pantry, `p1`, holding one-piece stacks. */
const stocked = ({ total, expired = 0, expiring = 0 }: Stock) =>
  aPantry({
    id: 'p1',
    homeId: 'h1',
    name: 'Kitchen',
    selected: true,
    items: Array.from({ length: total }, (_, index) =>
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
  });

const STOCKED: Stock = { total: 9, expired: 6, expiring: 3 };

interface Suggesting {
  count?: number;
  /** How much of each the pantry covers, in percent. */
  coverage?: number;
  /** Left unanswered. */
  held?: boolean;
}

/**
 * What the server answers: every flag it owns on, Recipes' suggestions, when
 * the person eats, and no stack for any ingredient of a cook.
 */
function serving(
  { count = 5, coverage = 80, held = false }: Suggesting,
  due: MealType | undefined,
) {
  const server = new EdgeServer()
    .answers(MyFeatureFlagsDocument, {
      me: {
        id: ME,
        featureFlags: Object.values(FeatureFlagName).map(flag => ({
          flag,
          enabled: true,
        })),
      },
    })
    .answers(RecipeSuggestionsDocument, {
      recipeSuggestions: Array.from({ length: count }, (_, index) => ({
        coveragePercent: coverage,
        missingIngredientCount: 6,
        usedIngredients: [{ id: `line-${index + 1}` }],
        dislikedFoods: [],
        recipe: {
          id: `s${index + 1}`,
          name: `Recipe ${index + 1}`,
          imageUrl: `https://img.test/s${index + 1}.jpg`,
          servings: 4,
          totalTimeMinutes: 35,
        },
      })),
    })
    .answers(RecipeIngredientMatchesDocument, { recipeIngredientMatches: [] })
    .answers(MealTimesDocument, {
      me: {
        id: ME,
        mealTimes: due ? [{ mealType: due, time: '00:00' }] : [],
      },
    });
  if (held) server.holds(RecipeSuggestionsDocument);
  return server;
}

interface Visit {
  suggesting?: Suggesting;
  /** The meal whose time has come at midnight, so every one before it is over. */
  due?: MealType;
  /** The plans the device holds: this week's, none, or none read yet. */
  plans?: 'week' | 'none' | 'unread';
  /** This week's meals. */
  meals?: readonly PlannedMeal[];
  /** The person is a guest in the kitchen's home, whose plan this week's is. */
  guest?: boolean;
  unread?: number;
  /**
   * The homes the device holds: the kitchen's, it and a cabin, none, none read
   * yet, or the kitchen's with its pantry still to be read.
   */
  homes?: 'kitchen' | 'two' | 'none' | 'unread' | 'pantryUnread';
  /** The selected pantry's stacks. */
  stock?: Stock;
  /** The lists the device holds: the weekly list, or none. */
  lists?: 'weekly' | 'none';
  /** More the device holds. */
  more?: readonly Seed[];
  /** The change feed runs, reading what the account reaches. */
  feed?: boolean;
  /** Where the device lays out each view as it mounts. */
  layout?: LaidOut;
}

let server = new EdgeServer();

async function openToday({
  suggesting = {},
  due,
  plans = 'week',
  meals = MEALS,
  guest = false,
  unread = 0,
  homes = 'kitchen',
  stock = STOCKED,
  lists = 'weekly',
  more = [],
  feed = false,
  layout,
}: Visit = {}) {
  const household: Record<NonNullable<Visit['homes']>, readonly Seed[]> = {
    kitchen: [guest ? GUEST_KITCHEN : KITCHEN, stocked(stock)],
    two: [CABIN, KITCHEN, stocked(stock)],
    none: [noHomes],
    unread: [],
    pantryUnread: [
      aHome({
        id: 'h1',
        name: 'Test Home',
        pantries: ['p1'],
        pantriesRead: false,
      }),
    ],
  };
  if (homes === 'unread') {
    useStore.setState({ selectedHomeId: 'h1', selectedPantryId: 'p1' });
  }
  server = serving(suggesting, due);
  renderTabOnDevice(
    'Today',
    { name: 'TodayMain' },
    {
      screens: reached,
      seed: [
        ...household[homes],
        lists === 'weekly' ? WEEKLY : noShoppingLists,
        ...(plans === 'week' ? [thisWeek(meals, guest)] : []),
        ...(plans === 'none' ? [noMealPlans] : []),
        ...more,
        ...PLANNED_RECIPES,
        ...Array.from({ length: unread }, (_, index) =>
          aNotification({ id: `notification-${index}` }),
        ),
        anAccount(),
      ],
      link: server.link,
      feed,
      layout,
    },
  );
  await act(async () => undefined);
}

const everything = () => server.answered(RecipeSuggestionsDocument);

/** The options Today hands its tutorial, as the hook is last given them. */
const watchTutorial = () => {
  const spy = jest.spyOn(tutorialSequence, 'useTutorialSequence');
  return () => spy.mock.lastCall?.[0];
};

const realTutorialSequence = tutorialSequence.useTutorialSequence;

/** Resolves once Today hands its tutorial the household title's rect. */
const titleMeasured = () =>
  new Promise<void>(resolve => {
    jest
      .spyOn(tutorialSequence, 'useTutorialSequence')
      .mockImplementation(options => {
        if (options.targetRects.household) resolve();
        return realTutorialSequence(options);
      });
  });

beforeEach(() => {
  jest.restoreAllMocks();
  jest.clearAllMocks();
  resetSessionScopedStores();
  useStore.setState({
    pendingTabAdd: null,
    selectedShoppingListId: null,
    selectedHomeId: null,
    selectedPantryId: null,
    isHomeSelectionReady: true,
    user: COOK,
    isOnline: true,
    apiReachable: true,
  });
});

describe('header', () => {
  it('names the household and opens Home Management', async () => {
    await openToday();

    expect(screen.getByText('Test Home')).toBeVisible();
    fireEvent.press(screen.getByTestId(todayTestIDs.householdTitle));

    expect(screen.getByText(standInText('HomeManagement'))).toBeVisible();
  });

  it('marks unread notifications on the bell', async () => {
    await openToday({ unread: 3 });

    // The badge draws the count; the bell's own name speaks it.
    const bell = screen.getByTestId(todayTestIDs.notificationsButton);
    expect(
      within(bell).getByText('3', { includeHiddenElements: true }),
    ).toBeTruthy();
    expect(bell).toHaveAccessibleName(
      t('a11y.counterValue', {
        label: t('labels.notifications'),
        value: t('today.unreadCount', { count: 3 }),
      }),
    );
  });

  it.each([
    [
      'notifications',
      todayTestIDs.notificationsButton,
      standInText('Notifications', { screen: 'NotificationList' }),
    ],
    ['Profile', kitTestIDs.tab('Profile'), standInText('Profile')],
  ])('opens %s from its button', async (_what, testID, opened) => {
    await openToday();

    fireEvent.press(screen.getByTestId(testID));

    expect(screen.getByText(opened)).toBeVisible();
  });

  it('has no bell without an account, which no notification reaches', async () => {
    await openToday();
    act(() => seedDevice(aDeviceProfile({ id: ME })));

    expect(screen.getByTestId(kitTestIDs.tab('Profile'))).toBeVisible();
    expect(screen.queryByTestId(todayTestIDs.notificationsButton)).toBeNull();
  });

  it('names the bell plainly with nothing unread', async () => {
    await openToday();

    expect(
      screen.getByTestId(todayTestIDs.notificationsButton),
    ).toHaveAccessibleName(t('labels.notifications'));
  });

  it("shows the user's photo for Profile, and the glyph without one", async () => {
    const profilePhoto = () =>
      // The button names it, so a screen reader passes the photo by.
      screen.queryByTestId(kitTestIDs.actionPhoto(kitTestIDs.tab('Profile')), {
        includeHiddenElements: true,
      });
    useStore.setState({
      user: {
        id: ME,
        email: 'test@souschef.dev',
        isEmailVerified: true,
        isOnboarded: true,
        profilePicture: 'https://example.com/me.jpg',
      },
    });
    await openToday();
    expect(profilePhoto()).toHaveProp('source', {
      uri: 'https://example.com/me.jpg',
    });

    act(() => {
      useStore.setState({ user: null });
    });

    expect(profilePhoto()).not.toBeOnTheScreen();
  });
});

describe('the time to Today', () => {
  const timed = () =>
    jest
      .mocked(Telemetry.histogram)
      .mock.calls.filter(([name]) => name === 'today_ready_ms');

  it('is reported once a launch shows the counts, the lists and today’s plan', async () => {
    startTodayClock('launch');
    await openToday();
    await everything();
    await openToday();

    expect(timed()).toEqual([
      ['today_ready_ms', expect.any(Number), { trigger: 'launch' }],
    ]);
  });

  it('is counted as interrupted, never timed, when the API goes away first', async () => {
    useStore.setState({ apiReachable: false });
    startTodayClock('sign_in');
    await openToday({ plans: 'unread' });

    expect(timed()).toEqual([]);
    expect(Telemetry.increment).toHaveBeenCalledWith(
      'today_ready_interrupted_total',
      1,
      { trigger: 'sign_in' },
    );
  });
});

describe('status counts', () => {
  it("shows the pantry's three counts for today in order, a muted zero included", async () => {
    await openToday();
    await everything();

    const values = [
      todayTestIDs.statCard('expired'),
      todayTestIDs.statCard('expiring'),
      todayTestIDs.statCard('lowStock'),
    ].map(id => within(screen.getByTestId(id)).getAllByText(/^\d+$/)[0]);
    expect(values.map(node => node?.props.children)).toEqual(['6', '3', '0']);
  });

  it('holds the tiles’ place, under their labels, until the pantry is read', async () => {
    await openToday({ homes: 'pantryUnread' });

    const held = screen.getAllByTestId(todayTestIDs.statCardSkeleton);
    expect(
      [
        t('filteredPantry.expiredTitle'),
        t('filteredPantry.expiringTitle'),
        t('filteredPantry.lowStockTitle'),
      ].map((label, at) => within(held[at]!).getByText(label)),
    ).toHaveLength(held.length);
    expect(screen.getByText(t('today.mealsTitle'))).toBeVisible();

    await act(async () => {
      seedDevice(KITCHEN, stocked(STOCKED));
    });

    expect(
      screen.queryByTestId(todayTestIDs.statCardSkeleton),
    ).not.toBeOnTheScreen();
    expect(screen.getByTestId(todayTestIDs.statCard('expired'))).toBeVisible();
  });

  it('opens the expired items from their card, and nothing from one at zero', async () => {
    await openToday();
    await everything();

    fireEvent.press(screen.getByTestId(todayTestIDs.statCard('lowStock')));
    expect(screen.getByTestId(todayTestIDs.statCard('expired'))).toBeVisible();
    fireEvent.press(screen.getByTestId(todayTestIDs.statCard('expired')));

    expect(
      screen.getByText(standInText('FilteredPantryItems', { mode: 'expired' })),
    ).toBeVisible();
  });
});

describe('Getting started', () => {
  // A new account: the card is first under the home's name, in place of the
  // tiles, and starts the next step's guide on its tab.
  it("takes the tiles' place for a new account, and starts the next step's guide", async () => {
    useStore.setState({
      user: {
        id: ME,
        email: 'new@souschef.dev',
        isEmailVerified: true,
        isOnboarded: true,
        createdAt: '2026-11-11T09:00:00Z',
      },
    });
    const startGuide = jest.spyOn(tutorialSession, 'startGuide');
    await openToday();
    await everything();

    expect(screen.getByTestId(todayTestIDs.gettingStarted)).toBeTruthy();
    expect(
      screen.queryByTestId(todayTestIDs.statCard('expired')),
    ).not.toBeOnTheScreen();
    await userEvent
      .setup()
      .press(screen.getByTestId(todayTestIDs.gettingStartedStart));

    expect(startGuide).toHaveBeenCalledWith(GUIDE_TOURS.shop);
    expect(showingTab('ShoppingList')).toBeVisible();
  });
});

describe("today's meals", () => {
  it("lists today's meals alone, and opens one's recipe", async () => {
    await openToday();
    await everything();

    expect(screen.getByTestId(todayTestIDs.mealRow('mi1'))).toBeTruthy();
    expect(
      screen.queryByTestId(todayTestIDs.mealRow('mi2')),
    ).not.toBeOnTheScreen();
    fireEvent.press(
      within(screen.getByTestId(todayTestIDs.mealRow('mi1'))).getByText(
        'Shakshuka',
      ),
    );

    expect(
      screen.getByText(standInText('RecipeDetail', { recipeId: 'r1' })),
    ).toBeVisible();
  });

  it('holds a meal row’s place until the plans answer, never "nothing planned"', async () => {
    await openToday({ plans: 'unread' });
    await everything();

    expect(screen.getByTestId(mealPlanTestIDs.itemCardSkeleton)).toBeVisible();
    expect(
      screen.queryByTestId(todayTestIDs.nothingPlanned),
    ).not.toBeOnTheScreen();
  });

  it('says the meals cannot be read offline, never "nothing planned"', async () => {
    useStore.setState({ apiReachable: false });
    await openToday({ plans: 'unread' });
    await everything();

    expect(screen.getByTestId(kitTestIDs.stateOffline)).toBeTruthy();
    expect(
      screen.queryByTestId(todayTestIDs.nothingPlanned),
    ).not.toBeOnTheScreen();
  });

  it('lists the next three meals, leaving out a passed one', async () => {
    await openToday({ meals: fullDay(), due: 'BRUNCH' });
    await everything();

    expect(
      screen.queryByTestId(todayTestIDs.mealRow('breakfast')),
    ).not.toBeOnTheScreen();
    for (const id of ['lunch', 'snack', 'dinner']) {
      expect(screen.getByTestId(todayTestIDs.mealRow(id))).toBeTruthy();
    }
    expect(
      screen.queryByTestId(todayTestIDs.mealRow('dessert')),
    ).not.toBeOnTheScreen();
  });

  it('leaves out a meal marked done', async () => {
    await openToday({ meals: fullDay(['breakfast', 'lunch']) });
    await everything();

    expect(
      screen.queryByTestId(todayTestIDs.mealRow('breakfast')),
    ).not.toBeOnTheScreen();
    expect(
      screen.queryByTestId(todayTestIDs.mealRow('lunch')),
    ).not.toBeOnTheScreen();
    for (const id of ['snack', 'dinner', 'dessert']) {
      expect(screen.getByTestId(todayTestIDs.mealRow(id))).toBeTruthy();
    }
  });

  it('names each meal’s plan where several cover today, and opens the next meal’s', async () => {
    useStore.getState().setSelectedMealPlanId('mp1');
    await openToday({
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
              customMealName: 'Pancakes',
            }),
          ],
        }),
      ],
    });
    await everything();

    expect(
      within(screen.getByTestId(todayTestIDs.mealRow('mi-kids'))).getByText(
        /Kids’ meals/,
      ),
    ).toBeVisible();
    expect(
      within(screen.getByTestId(todayTestIDs.mealRow('mi1'))).getByText(
        new RegExp(THIS_WEEK),
      ),
    ).toBeVisible();

    await userEvent
      .setup()
      .press(screen.getByTestId(todayTestIDs.mealsSeePlan));

    const plan = within(showingTab('MealPlan'));
    expect(plan.getByText('Pancakes')).toBeVisible();
    expect(plan.queryByText('Shakshuka')).not.toBeOnTheScreen();
  });

  it('cooks a ticked meal in the cook sheet, and leaves it out from then on', async () => {
    await openToday();
    const user = userEvent.setup();

    await user.press(
      screen.getByTestId(mealPlanTestIDs.itemCompleteToggle('mi1')),
    );
    await server.answered(RecipeIngredientMatchesDocument);
    await user.press(screen.getByTestId(recipesTestIDs.cookConfirm));
    await server.requested(MarkRecipeAsCookedDocument);

    expect(server.requestsFor(MarkRecipeAsCookedDocument)).toEqual([
      expect.objectContaining({
        input: expect.objectContaining({
          recipeId: 'r1',
          mealPlanItemId: 'mi1',
        }),
      }),
    ]);
    expect(
      screen.queryByTestId(todayTestIDs.mealRow('mi1')),
    ).not.toBeOnTheScreen();
    expect(screen.getByTestId(todayTestIDs.nothingLeft)).toBeVisible();
  });

  it('offers no tick on a plan the person may only read', async () => {
    await openToday({ guest: true });

    expect(screen.getByTestId(todayTestIDs.mealRow('mi1'))).toBeTruthy();
    expect(
      screen.queryByTestId(mealPlanTestIDs.itemCompleteToggle('mi1')),
    ).not.toBeOnTheScreen();
  });

  it('says no meals are left once the day’s are done, never "nothing planned"', async () => {
    await openToday({ meals: fullDay(FULL_DAY.map(({ id }) => id)) });
    await everything();

    expect(
      screen.queryByTestId(todayTestIDs.nothingPlanned),
    ).not.toBeOnTheScreen();
    expect(
      screen.queryByTestId(todayTestIDs.mealsSeePlan),
    ).not.toBeOnTheScreen();

    await userEvent
      .setup()
      .press(
        within(screen.getByTestId(todayTestIDs.nothingLeft)).getByText(
          t('today.nothingLeft'),
        ),
      );

    expect(showingTab('MealPlan')).toBeVisible();
  });

  it('says nothing is planned, and opens Meal Plan from there', async () => {
    await openToday({ plans: 'none' });
    await everything();

    await userEvent
      .setup()
      .press(
        within(screen.getByTestId(todayTestIDs.nothingPlanned)).getByText(
          t('today.nothingPlanned'),
        ),
      );

    expect(showingTab('MealPlan')).toBeVisible();
  });
});

describe('based on your pantry', () => {
  it('previews the first three, each with what is held and left to buy, opening one', async () => {
    await openToday();
    await everything();

    expect(screen.getByText(t('labels.basedOnPantry'))).toBeTruthy();
    expect(screen.getByText('Recipe 3')).toBeTruthy();
    expect(screen.queryByText('Recipe 4')).not.toBeOnTheScreen();
    expect(screen.getAllByText('1/7')).toHaveLength(3);
    fireEvent.press(
      screen.getByRole('button', {
        name: /^Recipe 1, 35 min • 4 servings.*, 1 of 7 ingredients in your pantry, 6 to buy$/,
      }),
    );

    expect(
      screen.getByText(
        standInText('RecipeDetail', {
          recipeId: 's1',
          row: { name: 'Recipe 1', imageUrl: 'https://img.test/s1.jpg' },
        }),
      ),
    ).toBeVisible();
    const onToday = { surface: 'today', filtered: false };
    expect(counted('recipe_suggestions_shown')).toEqual([onToday]);
    expect(counted('recipe_suggestion_opened')).toEqual([onToday]);
  });

  it('opens Recipes from "See all"', async () => {
    await openToday();
    await everything();

    await userEvent
      .setup()
      .press(screen.getByTestId(todayTestIDs.suggestionsSeeAll));

    expect(showingTab('Recipe')).toBeVisible();
  });

  it('is not shown with nothing to suggest', async () => {
    await openToday({ suggesting: { count: 0 } });
    await everything();

    expect(screen.queryByText(t('labels.basedOnPantry'))).not.toBeOnTheScreen();
    expect(counted('recipe_suggestions_shown')).toEqual([]);
  });

  it('holds the rows’ place while they load', async () => {
    await openToday({ suggesting: { held: true } });
    await server.requested(RecipeSuggestionsDocument);

    expect(screen.getByText(t('labels.basedOnPantry'))).toBeTruthy();
    expect(screen.getAllByTestId(kitTestIDs.itemCardSkeleton)).toHaveLength(3);
  });

  it('calls them recipes to try when they use nothing the pantry holds', async () => {
    await openToday({ suggesting: { coverage: 0 } });
    await everything();

    expect(screen.getByText(t('labels.recipesToTry'))).toBeTruthy();
    expect(screen.queryByText(t('labels.basedOnPantry'))).not.toBeOnTheScreen();
  });
});

describe('pull to refresh', () => {
  it('asks every section again', async () => {
    await openToday({ feed: true });
    await everything();
    await reachRead(server);

    await pullToRefresh(screen.getByTestId(todayTestIDs.scroll));
    await server.requested(RecipeSuggestionsDocument, 2);
    // The counts and the lists are the feed's.
    await reachRead(server, 2);
    expect(reachReads(server)).toHaveLength(2);
  });
});

describe('shopping', () => {
  it('shows the items left and opens the List tab on that list', async () => {
    await openToday();
    await everything();

    expect(screen.getByText('Weekly')).toBeTruthy();
    expect(screen.getByText(t('today.itemsLeft', { count: 5 }))).toBeTruthy();
    await userEvent
      .setup()
      .press(
        within(screen.getByTestId(todayTestIDs.shoppingRow)).getByText(
          'Weekly',
        ),
      );

    expect(
      within(showingTab('ShoppingList')).getByText('Weekly'),
    ).toBeVisible();
  });

  it('is not shown with no list', async () => {
    await openToday({ lists: 'none' });
    await everything();

    expect(
      screen.queryByTestId(todayTestIDs.shoppingRow),
    ).not.toBeOnTheScreen();
  });
});

describe('first run', () => {
  it('explains how to start for an empty pantry with no plan or list', async () => {
    await openToday({
      suggesting: { count: 0 },
      plans: 'none',
      stock: { total: 0 },
      lists: 'none',
    });
    await everything();

    expect(screen.getByTestId(todayTestIDs.firstRun)).toBeTruthy();
    expect(screen.getByText(t('today.firstRunTitle'))).toBeTruthy();
    expect(
      screen.queryByTestId(todayTestIDs.statCard('expired')),
    ).not.toBeOnTheScreen();
  });

  it('starts by setting up a household when there is none', async () => {
    await openToday({ homes: 'none', lists: 'none' });

    expect(screen.getByText(t('pantryScreen.noHomeTitle'))).toBeTruthy();
    fireEvent.press(screen.getByText(t('labels.getStarted')));

    expect(screen.getByText(standInText('HomeManagement'))).toBeVisible();
  });
});

describe("Today's +", () => {
  it("offers every tab's add, in order", async () => {
    await openToday();

    await pressAdd();

    expect(addMenuEntries()).toEqual([
      t('labels.addPantryItem'),
      t('labels.addToShoppingList'),
      t('labels.addMeal'),
      t('labels.addRecipe'),
    ]);
  });

  // Today hands the add over and leaves: the tab it opens runs it, over its
  // screen.
  it.each([
    [
      t('labels.addPantryItem'),
      'Pantry',
      () =>
        screen.getByTestId(
          catalogTestIDs.addItemSheetSearchInput(
            pantryTestIDs.addItemSheetPrefix,
          ),
        ),
    ],
    [
      t('labels.addToShoppingList'),
      'ShoppingList',
      () =>
        screen.getByTestId(
          catalogTestIDs.addItemSheetSearchInput(
            shoppingListTestIDs.addSheetPrefix,
          ),
        ),
    ],
    [
      t('labels.addMeal'),
      'MealPlan',
      () => screen.getByTestId(mealPlanTestIDs.addMealSearchInput),
    ],
    // Recipes has several ways to add and none was named: its menu opens.
    [
      t('labels.addRecipe'),
      'Recipe',
      () =>
        screen.getByRole('menuitem', {
          name: tRecipes('recipes.writeItMyself'),
        }),
    ],
  ] as const)('starts "%s" on the %s tab', async (entry, tab, started) => {
    await openToday();
    await everything();

    await pressAdd();
    await userEvent
      .setup()
      .press(screen.getByRole('menuitem', { name: entry }));

    // Recipes' own menu hides the bar behind it.
    expect(
      screen.getByTestId(kitTestIDs.tab(tab), { includeHiddenElements: true }),
    ).toBeSelected();
    expect(started()).toBeVisible();
  });
});

describe('tutorial', () => {
  it('points the household step at the title, for a user in two homes, once the overview is ready', async () => {
    const options = watchTutorial();
    const measured = titleMeasured();
    await openToday({ homes: 'two', layout: TITLE_RECT });
    await everything();
    // The device measures the title a frame after laying it out.
    await measured;

    expect(
      options()?.steps.map(step => [step.featureId, step.rectKey]),
    ).toEqual([['pantry_tutorial_home', 'household']]);
    expect(options()?.steps[0]?.when?.()).toBe(true);
    expect(options()?.targetRects.household).toEqual(TITLE_RECT);
    expect(options()?.canStart).toBe(true);
  });

  it('shows no homes tip to a user with one home', async () => {
    const options = watchTutorial();
    await openToday();
    await everything();

    expect(options()?.steps[0]?.when?.()).toBe(false);
  });

  it('waits for the overview before starting', async () => {
    const options = watchTutorial();
    await openToday({ homes: 'unread' });

    expect(options()?.canStart).toBe(false);
  });
});

describe('the launch metric', () => {
  it('marks Today drawn once its counts show, not while they load', async () => {
    const markFullyDrawn = jest.spyOn(
      NativePerformanceService,
      'markFullyDrawn',
    );
    await openToday({ homes: 'unread' });
    expect(markFullyDrawn).not.toHaveBeenCalled();

    await act(async () => {
      seedDevice(KITCHEN, stocked(STOCKED));
    });

    expect(markFullyDrawn).toHaveBeenCalledTimes(1);
  });

  it('marks a first run drawn too', async () => {
    const markFullyDrawn = jest.spyOn(
      NativePerformanceService,
      'markFullyDrawn',
    );
    await openToday({ homes: 'none', lists: 'none' });

    expect(markFullyDrawn).toHaveBeenCalledTimes(1);
  });
});
