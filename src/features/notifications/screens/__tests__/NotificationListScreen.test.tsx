import { act, fireEvent, screen } from '@testing-library/react-native';
import { translateIn } from '#i18n';
import { useStore } from '#store';
import { kitTestIDs } from '#components/testIDs';
import { anAccount } from '#/test-utils/builders/account';
import { aMealPlan, aPlannedMeal } from '#/test-utils/builders/mealPlan';
import {
  aNotification,
  type NotificationSeed,
} from '#/test-utils/builders/notification';
import { aPantry, aPantryItem } from '#/test-utils/builders/pantry';
import { theKitchenUnits, unitIdOf } from '#/test-utils/builders/reference';
import {
  EdgeServer,
  renderScreenOnDevice,
  standIn,
  standInText,
} from '#/test-utils/builders/renderOnDevice';
import type { Seed } from '#/test-utils/builders/seed';
import type { NotificationCategory } from '#features/notifications/domain/notificationCategory';
import {
  DeleteNotificationDocument,
  MarkNotificationAsReadDocument,
} from '#features/notifications/graphql/notificationMutations.generated';
import {
  BulkDeleteNotificationsDocument,
  MarkAllNotificationsAsReadDocument,
} from '#features/notifications/graphql/bulkNotificationMutations.generated';
import { notificationsTestIDs } from '#features/notifications/testIDs';
import { navigationRef } from '#services/NavigationService';
import { notificationScreens } from '../registration';

const t = translateIn('notifications');

type More = Omit<NotificationSeed, 'id'>;

/** When the report was sent, as the list shows it. */
const REPORT_SENT_AT = new Date().toISOString();

/** A monthly report, sent now. */
const report = (more: More = {}) =>
  aNotification({
    id: 'report',
    type: 'MONTHLY_REPORT',
    category: 'SYSTEM',
    data: {
      kind: 'monthlyReport',
      purchaseCount: 12,
      recipesCooked: 4,
      wastedItemCount: 1,
    },
    sentAt: REPORT_SENT_AT,
    ...more,
  });

const lowStock = (more: More = {}) =>
  aNotification({
    id: 'low',
    data: {
      kind: 'lowStock',
      itemName: 'Milk',
      currentAmount: { value: 1.5, unitId: unitIdOf('cup') },
    },
    sentAt: new Date().toISOString(),
    ...more,
  });

const invitation = () =>
  aNotification({
    id: 'invite',
    type: 'HOME_INVITATION',
    category: 'HOME',
    data: {
      kind: 'homeInvitation',
      homeName: 'Beach house',
      inviterName: 'Sam',
      inviteId: 'invite-1',
      token: 'token-1',
    },
    sentAt: new Date().toISOString(),
  });

/** A read recommendation of `recipeIds`, best first, sent now. */
const recommendation = (recipeIds: readonly string[]) =>
  aNotification({
    id: 'recs',
    type: 'RECIPE_RECOMMENDATIONS',
    category: 'RECIPE',
    data: {
      kind: 'recipeRecommendations',
      recipeCount: recipeIds.length,
      recipes: recipeIds.map(recipeId => ({
        recipeId,
        name: `Recipe ${recipeId}`,
        matchPercentage: 90,
      })),
    },
    sentAt: new Date().toISOString(),
    sourceId: 'user-1',
    sourceType: 'USER',
    read: true,
  });

/** A read reminder to start cooking planned meal `meal-1`, sent now. */
const cookingReminder = () =>
  aNotification({
    id: 'cook',
    type: 'COOKING_REMINDER',
    category: 'RECIPE',
    data: {
      kind: 'cookingReminder',
      mealTime: '18:30',
      recipeName: 'Overnight oats',
    },
    sentAt: new Date().toISOString(),
    sourceId: 'meal-1',
    sourceType: 'MEAL_PLAN_ITEM',
    read: true,
  });

/** A read reminder of the day's planned meals `mealIds`, sent now. */
const mealsReminder = (mealIds: readonly string[]) =>
  aNotification({
    id: 'meals',
    type: 'MEAL_PLAN_REMINDER',
    category: 'RECIPE',
    data: {
      kind: 'mealPlanReminder',
      mealCount: mealIds.length,
      meals: mealIds.map(mealPlanItemId => ({
        name: `Meal ${mealPlanItemId}`,
        mealPlanItemId,
      })),
    },
    sentAt: new Date().toISOString(),
    sourceId: 'user-1',
    sourceType: 'USER',
    read: true,
  });

/** The Meal Plan tab, and it on the plan `planId`, as the tabs' stand-in says. */
const tabShown = standInText('Home', { screen: 'MealPlan' });
const planShown = (planId: string) =>
  standInText('Home', {
    screen: 'MealPlan',
    params: { screen: 'MealPlanMain', params: { planId } },
  });

/** The day's plan: `meal-1` and `meal-2` cook a recipe, `meal-3` does not. */
const todaysPlan = () =>
  aMealPlan({
    id: 'plan-1',
    meals: [
      aPlannedMeal({
        id: 'meal-1',
        recipe: { id: 'recipe-1' },
        customMealName: null,
      }),
      aPlannedMeal({
        id: 'meal-2',
        recipe: { id: 'recipe-2' },
        customMealName: null,
      }),
      aPlannedMeal({ id: 'meal-3' }),
    ],
  });

/**
 * The screen over the notifications the device holds; `held: false` is an
 * account whose feed has not read them whole yet.
 */
function openList(
  notifications: Seed[],
  server = new EdgeServer(),
  { held = true }: { held?: boolean } = {},
) {
  renderScreenOnDevice(
    notificationScreens.NotificationList,
    { name: 'NotificationList' },
    {
      screens: {
        Notifications: standIn,
        Home: standIn,
        PantryAnalytics: standIn,
        NotificationSettings: standIn,
        RecipeDetail: standIn,
      },
      seed: [anAccount({ id: 'user-1', held }), ...notifications],
      link: server.link,
    },
  );
  return server;
}

const answeringReads = () =>
  new EdgeServer()
    .answers(MarkNotificationAsReadDocument, {
      markNotificationAsRead: {
        __typename: 'MarkNotificationAsReadPayload',
        notification: { __typename: 'Notification', id: 'report' },
      },
    })
    .holds(MarkNotificationAsReadDocument);

const goOffline = () =>
  act(() => {
    useStore.setState({ isOnline: false, apiReachable: false });
  });

const pickCategory = (category: NotificationCategory) =>
  fireEvent.press(
    screen.getByTestId(
      kitTestIDs.filterTab(notificationsTestIDs.filterTabs, category),
    ),
  );

beforeEach(() => {
  jest.clearAllMocks();
});

afterEach(() => {
  useStore.setState({ isOnline: true, apiReachable: null });
});

describe('the feed', () => {
  it('shows each notification under the day it came', () => {
    openList([report()]);

    expect(screen.getByText(t('labels.today'))).toBeTruthy();
    expect(
      screen.getByText(t('notifications.copy.title.MONTHLY_REPORT')),
    ).toBeTruthy();
  });

  it('counts the unread urgent ones above the list', () => {
    openList([report({ priority: 'URGENT' })]);

    expect(
      screen.getByText(t('notifications.urgentUnread', { count: 1 })),
    ).toBeTruthy();
  });

  it('says there are none when the account holds none', () => {
    openList([]);

    expect(screen.getByText(t('empty.noNotifications'))).toBeTruthy();
    expect(screen.queryByText(t('notifications.markAllRead'))).toBeNull();
  });

  it('says it is loading while the feed is not read whole, not that there are none', () => {
    openList([], new EdgeServer(), { held: false });

    expect(screen.getByTestId(kitTestIDs.stateLoading)).toBeTruthy();
    expect(screen.queryByText(t('empty.noNotifications'))).toBeNull();
  });

  it('says it is offline when the feed is not read whole, not that there are none', () => {
    goOffline();
    openList([], new EdgeServer(), { held: false });

    expect(screen.getByTestId(kitTestIDs.stateOffline)).toBeTruthy();
    expect(screen.queryByText(t('empty.noNotifications'))).toBeNull();
  });
});

describe('a category', () => {
  it('narrows what the device holds, offline too', () => {
    openList([report(), lowStock()]);
    goOffline();

    pickCategory('PANTRY');

    expect(
      screen.getByText(t('notifications.copy.title.LOW_STOCK')),
    ).toBeTruthy();
    expect(
      screen.queryByText(t('notifications.copy.title.MONTHLY_REPORT')),
    ).toBeNull();
  });
});

describe('a low-stock alert', () => {
  it('says how much the stack has left, in its unit', () => {
    openList([theKitchenUnits(), lowStock()]);

    expect(
      screen.getByText(
        t('notifications.copy.message.lowStock', {
          itemName: 'Milk',
          quantity: '1 1/2 cups',
        }),
      ),
    ).toBeTruthy();
  });
});

describe('pressing a notification', () => {
  it('opens its detail at once and marks it read', async () => {
    const server = openList([report()], answeringReads());

    fireEvent.press(
      screen.getByText(t('notifications.copy.title.MONTHLY_REPORT')),
    );

    expect(
      screen.getByText(
        standInText('Notifications', {
          screen: 'NotificationDetail',
          params: { id: 'report' },
        }),
      ),
    ).toBeVisible();
    await server.release();
    expect(server.requestsFor(MarkNotificationAsReadDocument)).toEqual([
      { input: { id: 'report', sentAt: REPORT_SENT_AT } },
    ]);
  });

  // As tapping its push does: a feature's notification opens that feature.
  it('opens the pantry a pantry notification is about, not its detail', async () => {
    openList([
      aPantry({ id: 'p2', homeId: 'h2', items: [aPantryItem({ id: 'milk' })] }),
      lowStock({ read: true, sourceType: 'PANTRY_ITEM', sourceId: 'milk' }),
    ]);

    fireEvent.press(screen.getByText(t('notifications.copy.title.LOW_STOCK')));

    expect(
      screen.getByText(
        standInText('Home', {
          screen: 'Pantry',
          params: { screen: 'PantryMain', params: { pantryId: 'p2' } },
        }),
      ),
    ).toBeVisible();
  });

  it('opens the pantry over the week a weekly digest sums up', async () => {
    openList([
      aNotification({
        id: 'digest',
        type: 'WEEKLY_DIGEST',
        data: {
          kind: 'pantryWeeklyDigest',
          itemsAdded: 26,
          itemsUsed: 8,
          itemsWasted: 0,
          itemsExpiringSoon: 9,
          week: { startsOn: '2026-12-07', endsOn: '2026-12-13' },
        },
        sentAt: new Date().toISOString(),
        read: true,
      }),
    ]);

    fireEvent.press(
      screen.getByText(t('notifications.copy.title.WEEKLY_DIGEST')),
    );

    expect(
      screen.getByText(
        standInText('PantryAnalytics', {
          dateRange: { startsOn: '2026-12-07', endsOn: '2026-12-13' },
        }),
      ),
    ).toBeVisible();
  });

  it('opens the recipe a recommendation of one recipe names', () => {
    openList([recommendation(['recipe-1'])]);

    fireEvent.press(
      screen.getByText(t('notifications.copy.title.RECIPE_RECOMMENDATIONS')),
    );

    expect(
      screen.getByText(standInText('RecipeDetail', { recipeId: 'recipe-1' })),
    ).toBeVisible();
  });

  it('opens the detail of a recommendation of several recipes, which lists them', () => {
    openList([recommendation(['recipe-1', 'recipe-2'])]);

    fireEvent.press(
      screen.getByText(t('notifications.copy.title.RECIPE_RECOMMENDATIONS')),
    );

    expect(
      screen.getByText(
        standInText('Notifications', {
          screen: 'NotificationDetail',
          params: { id: 'recs' },
        }),
      ),
    ).toBeVisible();
  });

  it('opens a cooking reminder on its recipe, over the meal plan', () => {
    openList([todaysPlan(), cookingReminder()]);

    fireEvent.press(
      screen.getByText(t('notifications.copy.title.COOKING_REMINDER')),
    );
    expect(
      screen.getByText(standInText('RecipeDetail', { recipeId: 'recipe-1' })),
    ).toBeVisible();
    act(() => {
      navigationRef.goBack();
    });

    expect(screen.getByText(planShown('plan-1'))).toBeVisible();
  });

  it('opens a reminder of the day’s one meal on its recipe, over the meal plan', () => {
    openList([todaysPlan(), mealsReminder(['meal-1'])]);

    fireEvent.press(
      screen.getByText(t('notifications.copy.title.MEAL_PLAN_REMINDER')),
    );
    expect(
      screen.getByText(standInText('RecipeDetail', { recipeId: 'recipe-1' })),
    ).toBeVisible();
    act(() => {
      navigationRef.goBack();
    });

    expect(screen.getByText(planShown('plan-1'))).toBeVisible();
  });

  it.each([
    ['several meals', ['meal-1', 'meal-2'], 'plan-1'],
    ['a meal planned without a recipe', ['meal-3'], 'plan-1'],
    ['a removed meal and one still planned', ['meal-gone', 'meal-3'], 'plan-1'],
    ['a meal since removed', ['meal-gone'], null],
  ])('opens the meal plan for a reminder of %s', (_, mealIds, planId) => {
    openList([todaysPlan(), mealsReminder(mealIds)]);

    fireEvent.press(
      screen.getByText(t('notifications.copy.title.MEAL_PLAN_REMINDER')),
    );

    expect(
      screen.getByText(planId ? planShown(planId) : tabShown),
    ).toBeVisible();
  });

  it('offers to answer an invitation at once', async () => {
    const server = openList([invitation()], answeringReads());

    fireEvent.press(
      screen.getByText(t('notifications.copy.title.HOME_INVITATION')),
    );

    expect(
      screen.getByText(t('labels.invitedBy', { name: 'Sam' })),
    ).toBeVisible();
    expect(
      screen.queryByText(
        standInText('Notifications', {
          screen: 'NotificationDetail',
          params: { id: 'invite' },
        }),
        { includeHiddenElements: true },
      ),
    ).toBeNull();
    await server.release();
  });
});

describe('the list actions', () => {
  it('dismiss one notification', async () => {
    const server = openList(
      [report()],
      new EdgeServer().answers(DeleteNotificationDocument, {
        deleteNotification: {
          __typename: 'DeleteNotificationPayload',
          converged: false,
        },
      }),
    );

    fireEvent.press(screen.getByLabelText(t('notifications.dismissA11y')));
    await server.answered(DeleteNotificationDocument);

    expect(server.requestsFor(DeleteNotificationDocument)).toEqual([
      { input: { id: 'report', sentAt: REPORT_SENT_AT } },
    ]);
  });

  it('mark them all read', async () => {
    const server = openList(
      [report()],
      new EdgeServer().answers(MarkAllNotificationsAsReadDocument, {
        markAllNotificationsAsRead: {
          __typename: 'MarkAllNotificationsAsReadPayload',
          summary: { __typename: 'BulkSummary', totalCount: 1 },
        },
      }),
    );

    fireEvent.press(screen.getByText(t('notifications.markAllRead')));
    await server.answered(MarkAllNotificationsAsReadDocument);

    expect(server.requestsFor(MarkAllNotificationsAsReadDocument)).toHaveLength(
      1,
    );
  });

  it('clear only the read ones', async () => {
    const server = openList(
      [lowStock({ read: true }), report()],
      new EdgeServer().answers(BulkDeleteNotificationsDocument, {
        bulkDeleteNotifications: {
          __typename: 'BulkDeleteNotificationsPayload',
          summary: { __typename: 'BulkSummary', totalCount: 1 },
        },
      }),
    );

    fireEvent.press(screen.getByText(t('labels.clearRead')));
    await server.answered(BulkDeleteNotificationsDocument);

    expect(server.requestsFor(BulkDeleteNotificationsDocument)).toEqual([
      { input: { ids: ['low'] } },
    ]);
  });

  it('open the settings', () => {
    openList([]);

    fireEvent.press(screen.getByLabelText(t('a11y.notificationSettings')));

    expect(screen.getByText(standInText('NotificationSettings'))).toBeVisible();
  });
});
