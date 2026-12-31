import { act, screen, userEvent, within } from '@testing-library/react-native';
import type { DocumentNode } from 'graphql';
import { anAccount, theDislikedFoods } from '#/test-utils/builders/account';
import { aDeviceProfile } from '#/test-utils/builders/deviceProfile';
import { aHome } from '#/test-utils/builders/home';
import { recipesAsked } from '#/test-utils/recipesAsked';
import {
  aMealPlan,
  aPlannedMeal,
  noMealPlans,
} from '#/test-utils/builders/mealPlan';
import { aPantry, aPantryItem } from '#/test-utils/builders/pantry';
import { aRecipe, theSaves } from '#/test-utils/builders/recipe';
import {
  aRefusal,
  type AnswerOf,
  type AnswerOptions,
} from '#/test-utils/builders/edgeServer';
import {
  EdgeServer,
  renderScreenOnDevice,
  standInText,
} from '#/test-utils/builders/renderOnDevice';
import { seedDevice, type Seed } from '#/test-utils/builders/seed';
import { formatDateRange, formatWeekdayMonthDay } from '#utils/formatters/date';
import { addDaysToKey, fromDateKey } from '#domain/dateKey';
import {
  FeatureFlagName,
  ErrorCode,
  ErrorDisposition,
  TopLevelErrorCode,
} from '#graphql/generated/schemaTypes';
import { MyFeatureFlagsDocument } from '#operations/user/featureFlags.generated';
import { UpdateDietaryProfileDocument } from '#operations/user/user.generated';
import {
  CreateMealPlanDocument,
  CreateMealPlanItemDocument,
} from '#features/mealPlan/graphql/mealPlan.generated';
import { DinnersDietaryCheckDocument } from '#features/mealPlan/offline/dietaryCheck.generated';
import { RecipeDietaryAlertsDocument } from '#features/recipes/hooks/useRecipeDietaryAlerts.generated';
import { CreateShoppingListDocument } from '#features/shoppingList/graphql/shoppingList.generated';
import { mealPlanTestIDs } from '#features/mealPlan/testIDs';
import { DinnerSuggestionsDocument } from '#features/mealPlan/offline/dinnerSuggestions.generated';
import { UpdateRecipeDismissalDocument } from '#entities/recipe/recipeDismissal.generated';
import { translateIn } from '#i18n';
import { Telemetry } from '#services/telemetry';
import { toastService } from '#services/toastService';
import { navigationRef } from '#services/NavigationService';
import { useStore } from '#store';
import { kitTestIDs } from '#components/testIDs';
import { isRecord } from '#utils/isRecord';
import { mealPlanDetailScreens } from '../registration';
import { clockAt } from '#/test-utils/clockAt';

const t = translateIn('mealPlan');

const ME = 'user-1';
/** A Monday, the first day of the app's week, so all seven of its nights are to come. */
const TODAY = '2026-12-14';
const inDays = (days: number) => addDaysToKey(TODAY, days);

/** A dinner for two with one ingredient of its own. */
const dinner = (id: string, totalTimeMinutes = 25): Seed =>
  aRecipe({
    id,
    name: `Dinner ${id}`,
    category: 'DINNER',
    servings: 2,
    totalTimeMinutes,
    lines: [
      {
        id: `line-${id}`,
        name: `Food ${id}`,
        quantity: 1,
        unit: 'pc',
        item: { id: `item-${id}` },
      },
    ],
  });

/** The person's saved dinners, best first: `a` is the one they like most. */
const saved = (...ids: readonly string[]): readonly Seed[] => [
  ...ids.map(id => dinner(id)),
  theSaves(
    ...ids.map((id, index) => ({
      recipeId: id,
      personalRating: 5 - index * 0.5,
    })),
  ),
];

const mintedIdOf = ({ input }: { input?: unknown }) =>
  isRecord(input) && typeof input.id === 'string' ? input.id : '';

/** The meal a server made of what it was sent. */
const mealMade = ({
  input,
}: {
  input?: unknown;
}): AnswerOf<typeof CreateMealPlanItemDocument> => {
  if (!isRecord(input) || !isRecord(input.meal)) throw new Error('no meal');
  const { id, mealPlanId, plannedOn, servings, meal } = input;
  return {
    createMealPlanItem: {
      __typename: 'CreateMealPlanItemPayload',
      mealPlanItem: {
        id: String(id),
        mealPlanId: String(mealPlanId),
        plannedOn: String(plannedOn),
        servings: Number(servings),
        isCompleted: false,
        recipe:
          typeof meal.recipeId === 'string' ? { id: meal.recipeId } : null,
      },
    },
  };
};

/** A server with recipe suggestions on for the person, unless stated. */
const suggesting = (isEnabled = true) =>
  new EdgeServer().answers(MyFeatureFlagsDocument, {
    me: {
      id: ME,
      featureFlags: [{ flag: FeatureFlagName.PantrySuggestions, isEnabled }],
    },
  });

/** A server that suggests nothing, and makes every plan, meal and list it is sent. */
const making = (server = suggesting()) =>
  server
    .answers(DinnerSuggestionsDocument, { recipeSuggestions: [] })
    .answersFrom(CreateMealPlanDocument, variables => ({
      createMealPlan: {
        __typename: 'CreateMealPlanPayload',
        mealPlan: { id: mintedIdOf(variables) },
      },
    }))
    .answersFrom(CreateMealPlanItemDocument, mealMade)
    .answersFrom(CreateShoppingListDocument, variables => ({
      createShoppingList: {
        __typename: 'CreateShoppingListPayload',
        shoppingList: { id: mintedIdOf(variables) },
      },
    }));

/** The offline queue, which takes each write and answers nothing. */
const queueing = () =>
  suggesting()
    .answers(CreateMealPlanDocument, { createMealPlan: null })
    .answers(CreateMealPlanItemDocument, { createMealPlanItem: null })
    .answers(CreateShoppingListDocument, { createShoppingList: null });

/** What each write of `document` carried, in the order sent. */
const sent = (server: EdgeServer, document: DocumentNode) =>
  server
    .requestsFor(document)
    .map(({ input }) => (isRecord(input) ? input : {}));

function openPlanner({
  server = making(),
  plans = noMealPlans,
  recipes = saved('a', 'b', 'c'),
  cooksFor = 4,
  maxCookTimeMinutes = null,
  home = aHome({ id: 'h1' }),
  weekOf,
}: {
  server?: EdgeServer;
  plans?: Seed;
  recipes?: readonly Seed[];
  cooksFor?: number | null;
  maxCookTimeMinutes?: number | null;
  home?: Seed;
  /** The day whose week it is opened for. */
  weekOf?: string;
} = {}) {
  renderScreenOnDevice(
    mealPlanDetailScreens.WeekPlanner,
    { name: 'WeekPlanner', params: weekOf ? { weekOf } : undefined },
    {
      seed: [
        anAccount({
          id: ME,
          dietaryProfile: { id: 'profile-1', cooksFor, maxCookTimeMinutes },
        }),
        home,
        plans,
        ...recipes,
      ],
      link: server.link,
      from: { name: 'Home' },
      buildFlags: { weekPlanner: true },
    },
  );
  return server;
}

const nightChip = (day: string) =>
  screen.getByTestId(mealPlanTestIDs.plannerNightChip(day));

type User = ReturnType<typeof userEvent.setup>;

/** Leaves only the nights `ahead` days from today chosen. */
async function chooseNights(user: User, ...ahead: readonly number[]) {
  for (let days = 0; days < 7; days++) {
    const chip = nightChip(inDays(days));
    const isChosen = chip.props.accessibilityState?.selected === true;
    if (isChosen !== ahead.includes(days)) await user.press(chip);
  }
}

const propose = (user: User) =>
  user.press(screen.getByRole('button', { name: t('weekPlanner.title') }));

const night = (ahead: number) =>
  within(screen.getByTestId(mealPlanTestIDs.plannerNight(inDays(ahead))));

/** The dinner shown on each of the nights `ahead` days from today. */
const shownOn = (...ahead: readonly number[]) =>
  ahead.map(days =>
    ['a', 'b', 'c', 'd', 'e'].find(id =>
      night(days).queryByText(`Dinner ${id}`),
    ),
  );

/** Proposes three nights and marks the middle one's dinner not for me. */
async function markNotForMe() {
  const server = openPlanner({
    server: making().answersFrom(UpdateRecipeDismissalDocument, variables => ({
      updateRecipeDismissal: {
        __typename: 'UpdateRecipeDismissalPayload',
        isDismissed: isRecord(variables.input) && !!variables.input.isDismissed,
      },
    })),
    recipes: saved('a', 'b', 'c', 'd'),
  });
  const user = userEvent.setup();
  await chooseNights(user, 1, 2, 3);
  await propose(user);
  const before = shownOn(1, 2, 3);
  await user.press(
    screen.getByTestId(mealPlanTestIDs.plannerNotForMe(inDays(2))),
  );
  return { server, user, before, marked: before[1] };
}

/** Leaves the planner and opens it again, for the same three nights. */
async function planAfresh(user: User) {
  act(() => navigationRef.goBack());
  act(() => navigationRef.goBack());
  act(() => navigationRef.navigate('WeekPlanner'));
  await chooseNights(user, 1, 2, 3);
  await propose(user);
}

/** The action of the last toast `show` was called with. */
function toastActionOf(show: jest.MockedFunction<typeof toastService.success>) {
  const action = show.mock.lastCall?.[1]?.action;
  if (!action) throw new Error('no toast action');
  return action;
}

const acceptWithList = (user: User) =>
  user.press(
    screen.getByRole('button', { name: t('weekPlanner.addWithList') }),
  );
const acceptOnly = (user: User) =>
  user.press(screen.getByRole('button', { name: t('weekPlanner.addOnly') }));

/** Noon on `day`, a `LocalDate` key. */
const noonOn = (day: string) => {
  const noon = fromDateKey(day);
  noon.setHours(12);
  return noon;
};

beforeEach(() => {
  jest.clearAllMocks();
  clockAt(noonOn(TODAY));
  useStore.setState({
    selectedHomeId: null,
    isOnline: true,
    apiReachable: true,
    plannedWeekCounts: {},
  });
});

afterEach(() => {
  jest.useRealTimers();
});

describe('the week it plans', () => {
  /** The days from `first` to `last` ahead of TODAY. */
  const ahead = (first: number, last: number) =>
    Array.from({ length: last - first + 1 }, (_, index) =>
      inDays(first + index),
    );

  it.each([
    ['the rest of the week, from a Thursday', 3, undefined, ahead(3, 6)],
    ['every night of the week it is opened for', 0, inDays(9), ahead(7, 13)],
    [
      'the rest of this week when the one opened for is over',
      3,
      inDays(-5),
      ahead(3, 6),
    ],
  ])('is %s, on one plan of those days', async (_case, today, weekOf, days) => {
    clockAt(noonOn(inDays(today)));
    const server = openPlanner({ weekOf, recipes: saved('a', 'b', 'c', 'd') });
    const user = userEvent.setup();

    expect(
      ahead(-7, 14).filter(day =>
        screen.queryByTestId(mealPlanTestIDs.plannerNightChip(day)),
      ),
    ).toEqual(days);
    await propose(user);
    await acceptOnly(user);

    expect(sent(server, CreateMealPlanDocument)).toEqual([
      expect.objectContaining({
        startsOn: days[0],
        endsOn: days[days.length - 1],
      }),
    ]);
  });
});

describe('the three answers', () => {
  it('name the month of a night once the week runs into the next one', () => {
    openPlanner({ weekOf: '2026-12-29' });

    expect(nightChip('2026-12-31')).toHaveTextContent('Thu 31');
    expect(nightChip('2027-01-01')).toHaveTextContent('Fri Jan 1');
  });

  it('start from the profile, and plan dinners for that many within that time', async () => {
    const server = openPlanner({
      recipes: [
        dinner('slow', 90),
        ...saved('a', 'b'),
        theSaves({ recipeId: 'slow', personalRating: 5 }),
      ],
      cooksFor: 4,
      maxCookTimeMinutes: 30,
    });
    const user = userEvent.setup();
    expect(
      screen.getByText(t('labels.peopleCount', { count: 4 })),
    ).toBeOnTheScreen();
    expect(screen.getByText(t('labels.min', { count: 30 }))).toBeOnTheScreen();

    await chooseNights(user, 1, 2, 3);
    await propose(user);

    expect(shownOn(1, 2, 3).filter(Boolean).sort()).toEqual(['a', 'b']);
    expect(screen.queryByText('Dinner slow')).not.toBeOnTheScreen();
    await acceptOnly(user);
    expect(
      sent(server, CreateMealPlanItemDocument).map(meal => meal.servings),
    ).toEqual([4, 4]);
  });

  it('are kept on a profile that states none, once the week is accepted', async () => {
    const server = openPlanner({ cooksFor: null });
    const user = userEvent.setup();

    await user.press(screen.getByTestId(kitTestIDs.peopleMore));
    await user.press(screen.getByText(t('labels.min', { count: 45 })));
    await chooseNights(user, 1);
    await propose(user);
    expect(server.requestsFor(UpdateDietaryProfileDocument)).toEqual([]);
    await acceptOnly(user);

    expect(sent(server, UpdateDietaryProfileDocument)).toEqual([
      { cooksFor: 3, maxCookTimeMinutes: 45 },
    ]);
  });

  it('leave a night that has a dinner unchosen', async () => {
    openPlanner({
      plans: aMealPlan({
        id: 'plan-1',
        startsOn: TODAY,
        endsOn: inDays(6),
        meals: [aPlannedMeal({ id: 'mpi-1', plannedOn: inDays(2) })],
      }),
    });

    expect(nightChip(inDays(2))).not.toBeSelected();
    expect(nightChip(inDays(1))).toBeSelected();
  });

  it('need at least one night', async () => {
    openPlanner();
    const user = userEvent.setup();

    await chooseNights(user);
    await propose(user);

    expect(screen.getByText(t('weekPlanner.nightsRequired'))).toBeOnTheScreen();
    expect(
      screen.getByTestId(mealPlanTestIDs.plannerAnswers),
    ).toBeOnTheScreen();
  });
});

describe('the proposed week', () => {
  it('chooses from the dinners the server suggests, beside the saved ones', async () => {
    openPlanner({
      recipes: saved('a'),
      server: making().answers(DinnerSuggestionsDocument, {
        recipeSuggestions: [
          {
            coveragePercent: 0,
            expiringStacks: [],
            recipe: {
              id: 'e',
              name: 'Dinner e',
              totalTimeMinutes: 25,
              statedCategory: 'MAIN_COURSE',
              catalogScore: 95,
              likes: 5000,
              ingredientsConnection: { edges: [] },
            },
          },
        ],
      }),
    });
    const user = userEvent.setup();
    await chooseNights(user, 1, 2);

    await propose(user);

    expect(shownOn(1, 2).sort()).toEqual(['a', 'e']);
    expect(
      screen.queryByText(t('weekPlanner.savedOnly')),
    ).not.toBeOnTheScreen();
  });

  it('chooses from the saved recipes when the suggestions cannot be read, and says so', async () => {
    openPlanner({
      recipes: saved('a', 'b'),
      server: making().fails(
        DinnerSuggestionsDocument,
        new Error('Network request failed'),
      ),
    });
    const user = userEvent.setup();
    await chooseNights(user, 1, 2);

    await propose(user);

    expect(shownOn(1, 2).sort()).toEqual(['a', 'b']);
    expect(screen.getByText(t('weekPlanner.savedOnly'))).toBeOnTheScreen();
  });

  it('asks for no suggestions where the server turned them off, and misses none', async () => {
    const server = openPlanner({
      server: making(suggesting(false)),
      recipes: saved('a', 'b'),
    });
    const user = userEvent.setup();
    await chooseNights(user, 1, 2);

    await propose(user);

    expect(shownOn(1, 2).sort()).toEqual(['a', 'b']);
    expect(server.requestsFor(DinnerSuggestionsDocument)).toEqual([]);
    expect(
      screen.queryByText(t('weekPlanner.savedOnly')),
    ).not.toBeOnTheScreen();
  });

  it('swaps one night for another dinner and leaves the others as they are', async () => {
    openPlanner({ recipes: saved('a', 'b', 'c', 'd') });
    const user = userEvent.setup();
    await chooseNights(user, 1, 2, 3);
    await propose(user);
    const before = shownOn(1, 2, 3);

    await user.press(
      screen.getByTestId(mealPlanTestIDs.plannerSwap(inDays(2))),
    );

    const [first, second, third] = shownOn(1, 2, 3);
    expect([first, third]).toEqual([before[0], before[2]]);
    expect(second).toBeDefined();
    expect(before).not.toContain(second);
  });

  it('marks a dinner not for me: it is replaced, and no later plan proposes it', async () => {
    const { server, user, before, marked } = await markNotForMe();

    const [first, second, third] = shownOn(1, 2, 3);
    expect([first, third]).toEqual([before[0], before[2]]);
    expect(second).toBeDefined();
    expect(second).not.toBe(marked);
    expect(sent(server, UpdateRecipeDismissalDocument)).toEqual([
      { recipeId: marked, isDismissed: true },
    ]);
    expect(toastService.success).toHaveBeenCalledWith(
      t('suggestions.dismissed', { name: `Dinner ${marked ?? ''}` }),
      expect.anything(),
    );

    await planAfresh(user);
    expect(shownOn(1, 2, 3)).not.toContain(marked);
    expect(shownOn(1, 2, 3)).not.toContain(undefined);
  });

  it('lets a dinner marked not for me be planned again once undone', async () => {
    const { server, user, marked } = await markNotForMe();

    act(() => {
      toastActionOf(jest.mocked(toastService.success)).onPress();
    });
    await server.answered(UpdateRecipeDismissalDocument, 2);

    expect(sent(server, UpdateRecipeDismissalDocument)).toEqual([
      { recipeId: marked, isDismissed: true },
      { recipeId: marked, isDismissed: false },
    ]);
    await planAfresh(user);
    expect(shownOn(1, 2, 3)).toContain(marked);
  });

  it('says why each dinner was chosen', async () => {
    openPlanner({
      recipes: [dinner('a'), theSaves({ recipeId: 'a', personalRating: 5 })],
    });
    const user = userEvent.setup();
    await chooseNights(user, 1);
    await propose(user);

    expect(
      night(1).getByText(t('weekPlanner.reasonOwnStars', { count: 5 })),
    ).toBeOnTheScreen();
  });

  describe("with a dinner that needs a food the person doesn't like", () => {
    const needsMushrooms: readonly Seed[] = [
      ...['a', 'b', 'c'].map(id => dinner(id)),
      theSaves(...['a', 'b', 'c'].map(recipeId => ({ recipeId }))),
      theDislikedFoods(ME, { id: 'item-a', name: 'Mushrooms' }),
      aPantry({
        id: 'p1',
        homeId: 'h1',
        selected: true,
        items: [
          aPantryItem({
            id: 's1',
            item: { id: 'item-a' },
            name: 'Mushrooms',
            expiresOn: inDays(1),
          }),
        ],
      }),
    ];

    it('proposes the others while they are enough', async () => {
      openPlanner({ recipes: needsMushrooms });
      const user = userEvent.setup();
      await chooseNights(user, 1, 2);
      await propose(user);

      expect(shownOn(1, 2)).toEqual(['b', 'c']);
    });

    it('proposes it last when they are too few, offline too, and names the food but not as a reason', async () => {
      useStore.setState({ apiReachable: false });
      openPlanner({ recipes: needsMushrooms });
      const user = userEvent.setup();
      await chooseNights(user, 1, 2, 3);
      await propose(user);

      expect(shownOn(1, 2, 3)).toEqual(['b', 'c', 'a']);
      expect(
        night(3).getByText(t('labels.needsDisliked', { names: 'Mushrooms' })),
      ).toBeOnTheScreen();
      expect(
        night(3).queryByText(
          t('weekPlanner.reasonUsesExpiring', { names: 'Mushrooms', count: 1 }),
        ),
      ).not.toBeOnTheScreen();
    });
  });

  it('leaves a night open when nothing fits, to be picked by hand', async () => {
    const server = openPlanner({ recipes: saved('a') });
    const user = userEvent.setup();
    await chooseNights(user, 1, 2);
    await propose(user);

    expect(
      screen.getByText(t('weekPlanner.nightsOpen', { count: 1 })),
    ).toBeOnTheScreen();
    const open = shownOn(1)[0] ? 2 : 1;
    await user.press(
      night(open).getByRole('button', {
        name: [
          t('weekPlanner.pickDinner'),
          formatWeekdayMonthDay(fromDateKey(inDays(open))),
          t('weekPlanner.noneFits'),
        ].join(', '),
      }),
    );
    await user.type(
      screen.getByTestId(mealPlanTestIDs.addMealSearchInput),
      'Takeaway',
      { submitEditing: true },
    );
    await user.press(
      screen.getByText(t('addMealSheet.addCustom', { query: 'Takeaway' })),
    );

    expect(night(open).getByText('Takeaway')).toBeOnTheScreen();
    await acceptOnly(user);
    expect(sent(server, CreateMealPlanItemDocument)).toContainEqual(
      expect.objectContaining({
        plannedOn: inDays(open),
        meal: { customMealName: 'Takeaway' },
      }),
    );
  });

  it('returns to the answers on back, with nothing written', async () => {
    const server = openPlanner();
    const user = userEvent.setup();
    await chooseNights(user, 1, 2);
    await propose(user);

    act(() => navigationRef.goBack());

    expect(
      screen.getByTestId(mealPlanTestIDs.plannerAnswers),
    ).toBeOnTheScreen();
    expect(nightChip(inDays(1))).toBeSelected();
    expect(nightChip(inDays(4))).not.toBeSelected();
    for (const document of [
      CreateMealPlanDocument,
      CreateMealPlanItemDocument,
      CreateShoppingListDocument,
      UpdateDietaryProfileDocument,
    ]) {
      expect(server.requestsFor(document)).toEqual([]);
    }
  });
});

describe('what the household cannot eat', () => {
  /** A home where someone else shares a peanut allergy. */
  const withAllergy = aHome({
    id: 'h1',
    members: [
      {
        userId: 'user-2',
        name: 'Ana',
        restrictions: [
          { id: 'allergy', intolerance: 'PEANUT', severity: 'ALLERGY' },
        ],
      },
    ],
  });

  const FAILED = [aRefusal(TopLevelErrorCode.InternalServerError)];

  /** A server that finds peanuts in `recipeIds`, by an ingredient unless stated. */
  const findingPeanutsIn = (
    recipeIds: readonly string[],
    { byName = false, ...options }: AnswerOptions & { byName?: boolean } = {},
  ) => {
    const lineOf = (recipeId: string) => ({
      id: `line-${recipeId}`,
      dietaryAlerts:
        !byName && recipeIds.includes(recipeId)
          ? [{ state: 'CONTAINS' as const }]
          : [],
    });
    return making()
      .answersFrom(
        DinnersDietaryCheckDocument,
        variables => ({
          recipePantryMatches: recipesAsked(variables).map(({ recipeId }) => ({
            hasDietaryConflict: byName && recipeIds.includes(recipeId),
            ingredientMatches: [{ ingredient: lineOf(recipeId) }],
          })),
        }),
        options,
      )
      .answersFrom(
        RecipeDietaryAlertsDocument,
        ({ recipeId }): AnswerOf<typeof RecipeDietaryAlertsDocument> => ({
          recipe: {
            id: recipeId,
            ingredientsConnection: { edges: [{ node: lineOf(recipeId) }] },
          },
        }),
        options,
      );
  };
  const thePantry = aPantry({ id: 'p1', homeId: 'h1', selected: true });

  it.each<[string, Parameters<typeof findingPeanutsIn>[1], ...Seed[]]>([
    ['', {}, thePantry],
    [
      ', where only the recipe as a whole breaks a restriction',
      { byName: true },
      thePantry,
    ],
    [
      ', found beside a failure too',
      {
        errors: variables =>
          recipesAsked(variables).some(({ recipeId }) =>
            ['a', 'c'].includes(recipeId),
          )
            ? FAILED
            : [],
      },
      thePantry,
    ],
    [', in a home with no pantry', {}],
  ])(
    'is left out of the week, and of what a swap brings%s',
    async (_, options, ...pantry) => {
      openPlanner({
        server: findingPeanutsIn(['a', 'c'], options),
        recipes: [...saved('a', 'b', 'c', 'd'), ...pantry],
        home: withAllergy,
      });
      const user = userEvent.setup();
      await chooseNights(user, 1);
      await propose(user);
      expect(shownOn(1)).toEqual(['b']);

      await user.press(
        screen.getByTestId(mealPlanTestIDs.plannerSwap(inDays(1))),
      );

      expect(shownOn(1)).toEqual(['d']);
      expect(
        screen.queryByText(t('weekPlanner.notChecked')),
      ).not.toBeOnTheScreen();
    },
  );

  it.each<[string, () => EdgeServer, ...Seed[]]>([
    [
      'offline',
      () => {
        useStore.setState({ apiReachable: false });
        return making();
      },
      thePantry,
    ],
    [
      'when the server cannot say',
      () =>
        making().fails(
          DinnersDietaryCheckDocument,
          new Error('Network request failed'),
        ),
      thePantry,
    ],
    [
      'when the server cannot say, in a home with no pantry',
      () =>
        making().fails(
          RecipeDietaryAlertsDocument,
          new Error('Network request failed'),
        ),
    ],
    [
      'when the server can read none of them',
      () =>
        making().answersFrom(DinnersDietaryCheckDocument, variables => ({
          recipePantryMatches: recipesAsked(variables).map(() => null),
        })),
      thePantry,
    ],
    [
      'when the server finds nothing beside a failure',
      () => findingPeanutsIn([], { errors: () => FAILED }),
      thePantry,
    ],
  ])(
    'is said not to have been checked on each dinner %s',
    async (_, reach, ...pantry) => {
      openPlanner({
        server: reach(),
        recipes: [...saved('a', 'b', 'c'), ...pantry],
        home: withAllergy,
      });
      const user = userEvent.setup();
      await chooseNights(user, 1, 2);
      await propose(user);

      for (const ahead of [1, 2]) {
        expect(
          night(ahead).getByText(t('weekPlanner.notChecked')),
        ).toBeOnTheScreen();
      }
    },
  );

  it('is asked of the server once for all the dinners proposed', async () => {
    const server = openPlanner({
      server: findingPeanutsIn([]),
      recipes: [...saved('a', 'b', 'c'), thePantry],
      home: withAllergy,
    });
    const user = userEvent.setup();
    await chooseNights(user, 1, 2);
    await propose(user);

    expect(
      server
        .requestsFor(DinnersDietaryCheckDocument)
        .map(asked => recipesAsked(asked).map(({ recipeId }) => recipeId)),
    ).toEqual([shownOn(1, 2)]);
  });

  it('asks nothing of the server for a household with no restrictions', async () => {
    const server = openPlanner();
    const user = userEvent.setup();
    await chooseNights(user, 1);
    await propose(user);

    expect(shownOn(1)).toEqual(['a']);
    expect(server.requestsFor(DinnersDietaryCheckDocument)).toEqual([]);
    expect(server.requestsFor(RecipeDietaryAlertsDocument)).toEqual([]);
    expect(
      screen.queryByText(t('weekPlanner.notChecked')),
    ).not.toBeOnTheScreen();
  });
});

describe('accepting the week', () => {
  const landed = async (server: EdgeServer, document: DocumentNode) => {
    await server.answered(document);
    await act(async () => undefined);
  };

  it('makes a plan for days no plan covers, adds each dinner and opens the list for them', async () => {
    const server = openPlanner();
    const user = userEvent.setup();
    await chooseNights(user, 1, 2);
    await propose(user);

    await acceptWithList(user);
    await landed(server, CreateShoppingListDocument);

    const [plan] = sent(server, CreateMealPlanDocument);
    expect(plan).toMatchObject({
      startsOn: TODAY,
      endsOn: inDays(6),
      planType: 'WEEKLY',
      servings: 4,
    });
    expect(
      sent(server, CreateMealPlanItemDocument).map(
        ({ mealPlanId, plannedOn, mealType, servings }) => ({
          mealPlanId,
          plannedOn,
          mealType,
          servings,
        }),
      ),
    ).toEqual(
      [1, 2].map(days => ({
        mealPlanId: plan?.id,
        plannedOn: inDays(days),
        mealType: 'DINNER',
        servings: 4,
      })),
    );
    const [list] = sent(server, CreateShoppingListDocument);
    expect(list?.items).toHaveLength(2);
    expect(
      screen.getByText(standInText('Home', { screen: 'ShoppingList' })),
    ).toBeVisible();
    expect(Telemetry.trackEvent).toHaveBeenCalledWith('week_planned', {
      nights: 2,
      dinners: 2,
      saved_dinners: 2,
      swaps: 0,
      is_first_week: true,
    });
    expect(Telemetry.trackEvent).toHaveBeenCalledWith('week_list_made', {
      dinners: 2,
      lines: 2,
    });
  });

  /** Whether it says no plan to add to covers the days `from` to `to` ahead. */
  const saysNewPlan = (from: number, to: number) =>
    screen.queryByText(
      t('weekPlanner.newPlanFor', {
        dates: formatDateRange(
          fromDateKey(inDays(from)),
          fromDateKey(inDays(to)),
        ),
      }),
    );

  it('says a new plan is made beside one the person may not add to', async () => {
    openPlanner({
      home: aHome({ id: 'h1', role: 'GUEST' }),
      plans: aMealPlan({
        id: 'plan-1',
        startsOn: TODAY,
        endsOn: inDays(6),
        homeId: 'h1',
        ownerId: 'user-2',
      }),
    });
    await chooseNights(userEvent.setup(), 1);

    expect(saysNewPlan(0, 6)).toBeOnTheScreen();
  });

  it('adds to the plan that covers the day, and to a new one from where it ends to the end of the week', async () => {
    const server = openPlanner({
      plans: aMealPlan({
        id: 'plan-1',
        startsOn: inDays(-3),
        endsOn: inDays(2),
        meals: [aPlannedMeal({ id: 'mpi-1', plannedOn: TODAY })],
      }),
    });
    const user = userEvent.setup();
    await chooseNights(user, 1);
    expect(saysNewPlan(3, 6)).not.toBeOnTheScreen();
    await chooseNights(user, 1, 4);
    expect(saysNewPlan(3, 6)).toBeOnTheScreen();
    await propose(user);

    await acceptWithList(user);
    await landed(server, CreateShoppingListDocument);

    const [plan, ...more] = sent(server, CreateMealPlanDocument);
    expect(more).toEqual([]);
    expect(plan).toMatchObject({ startsOn: inDays(3), endsOn: inDays(6) });
    expect(
      sent(server, CreateMealPlanItemDocument).map(
        ({ mealPlanId, plannedOn }) => [mealPlanId, plannedOn],
      ),
    ).toEqual([
      ['plan-1', inDays(1)],
      [plan?.id, inDays(4)],
    ]);
    // One list for both, naming each line's own plan.
    const lists = sent(server, CreateShoppingListDocument);
    expect(lists).toHaveLength(1);
    expect(JSON.stringify(lists[0]?.items)).toContain('plan-1');
    expect(JSON.stringify(lists[0]?.items)).toContain(String(plan?.id));
  });

  it('says a meal was refused, and lists the ones that landed', async () => {
    const server = making().answersFrom(CreateMealPlanItemDocument, variables =>
      isRecord(variables.input) && variables.input.plannedOn === inDays(1)
        ? {
            createMealPlanItem: {
              __typename: 'ValidationError',
              code: ErrorCode.ValidationFailed,
              disposition: ErrorDisposition.Resolve,
              message: 'No more meals fit this plan',
            },
          }
        : mealMade(variables),
    );
    openPlanner({ server });
    const user = userEvent.setup();
    await chooseNights(user, 1, 2);
    await propose(user);

    await acceptWithList(user);
    await landed(server, CreateShoppingListDocument);

    expect(toastService.error).toHaveBeenCalledTimes(1);
    const [list] = sent(server, CreateShoppingListDocument);
    expect(list?.items).toHaveLength(1);
  });

  it('misses no suggestions without an account, which has none', async () => {
    openPlanner({ server: queueing() });
    act(() => seedDevice(aDeviceProfile({ id: ME })));
    const user = userEvent.setup();
    await chooseNights(user, 1, 2);
    await propose(user);

    expect(shownOn(1, 2)).toHaveLength(2);
    expect(
      screen.queryByText(t('weekPlanner.savedOnly')),
    ).not.toBeOnTheScreen();
  });

  it('holds the week offline from the saved recipes, and says where they come from', async () => {
    useStore.setState({ apiReachable: false });
    const server = openPlanner({ server: queueing() });
    const user = userEvent.setup();
    await chooseNights(user, 1, 2);
    await propose(user);
    expect(screen.getByText(t('weekPlanner.savedOnly'))).toBeOnTheScreen();

    await acceptOnly(user);

    expect(sent(server, CreateMealPlanDocument)).toHaveLength(1);
    expect(sent(server, CreateMealPlanItemDocument)).toHaveLength(2);
    expect(sent(server, CreateShoppingListDocument)).toEqual([]);
    expect(toastService.success).toHaveBeenCalledWith(
      t('weekPlanner.added', { count: 2 }),
    );
    expect(
      screen.getByText(standInText('Home', { screen: 'MealPlan' })),
    ).toBeVisible();
  });
});
