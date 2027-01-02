import { act, screen } from '@testing-library/react-native';
import {
  renderScreenOnDevice,
  standIn,
  standInText,
} from '#/test-utils/builders/renderOnDevice';
import { routeNotificationTap } from '../pushNotificationRouting';
import { aMealPlan, aPlannedMeal } from '#/test-utils/builders/mealPlan';
import { aNotification } from '#/test-utils/builders/notification';
import { aPantry, aPantryItem } from '#/test-utils/builders/pantry';
import { seedDevice, type Seed } from '#/test-utils/builders/seed';
import { aShoppingList } from '#/test-utils/builders/shoppingList';
import { navigationRef } from '#services/NavigationService';
import { useNotificationStore } from '#features/notifications/store/notificationStore';

const tap = (data: Parameters<typeof routeNotificationTap>[0]) => {
  act(() => {
    routeNotificationTap(data);
  });
};

/** Whether `text` is anywhere in the stack, shown or not. */
const held = (text: string) =>
  screen.queryByText(text, { includeHiddenElements: true }) !== null;

const tabs = {
  Pantry: standInText('Home', {
    screen: 'Pantry',
    params: { screen: 'PantryMain' },
  }),
  ShoppingList: standInText('Home', {
    screen: 'ShoppingList',
    params: { screen: 'ShoppingListMain' },
  }),
  Recipe: standInText('Home', {
    screen: 'Recipe',
    params: { screen: 'RecipeMain' },
  }),
};
/** The tab's main screen, under the tabs. */
const tabShown = (tab: keyof typeof tabs) => screen.getByText(tabs[tab]);
// The detail lives in the Notifications stack: a root navigate never reaches an
// unfocused child, so the stack is named first.
const detailShown = (id: string) =>
  screen.getByText(
    standInText('Notifications', {
      screen: 'NotificationDetail',
      params: { id },
    }),
  );
const feedShown = () =>
  screen.getByText(
    standInText('Notifications', { screen: 'NotificationList' }),
  );

describe('routeNotificationTap', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    useNotificationStore.getState().noteOpenedFromPush(null);
    // The app is open on some screen when the tap arrives.
    renderScreenOnDevice(
      standIn,
      { name: 'Profile' },
      {
        screens: {
          Home: standIn,
          Notifications: standIn,
          PantryAnalytics: standIn,
          RecipeDetail: standIn,
        },
      },
    );
  });

  it('opens the detail of a notification no feature claims, when the push names it', () => {
    tap({ category: 'HOME', notificationId: 'n1' });

    expect(detailShown('n1')).toBeVisible();
  });

  // No feature's screen answers an invite: its own detail does.
  it.each([
    ['HOME_INVITATION', 'HOME'],
    ['COLLABORATION_INVITE', 'SHOPPING'],
  ])('opens a %s itself, to be answered', (type, category) => {
    tap({ type, category, notificationId: 'n1' });

    expect(detailShown('n1')).toBeVisible();
  });

  it('opens an expiry reminder on the stock check of its stacks', () => {
    tap({ type: 'EXPIRY_REMINDER', category: 'PANTRY', notificationId: 'n1' });

    expect(
      screen.getByText(
        standInText('Notifications', {
          screen: 'NotificationDetail',
          params: { id: 'n1', checksStock: true },
        }),
      ),
    ).toBeVisible();
  });

  it('opens the pantry for a held reminder that names no stack to ask about', () => {
    act(() => {
      seedDevice(aNotification({ id: 'n1', type: 'EXPIRY_REMINDER' }));
    });

    tap({ type: 'EXPIRY_REMINDER', category: 'PANTRY', notificationId: 'n1' });

    expect(tabShown('Pantry')).toBeVisible();
  });

  // Marked read once the signed-in app is there, as a tap in the list is.
  it('leaves the notification a push names to be marked read', () => {
    tap({ category: 'PANTRY', notificationId: 'n2' });

    expect(useNotificationStore.getState().openedFromPush).toBe('n2');

    tap({ type: 'ACCOUNT_WARNING', notificationId: 'n3' });

    expect(useNotificationStore.getState().openedFromPush).toBe('n3');
  });

  it('marks nothing for a summary push, which names no one notification', () => {
    tap({ coalescedCount: '3' });

    expect(useNotificationStore.getState().openedFromPush).toBeNull();
  });

  it('routes a SHOPPING notification to the shopping list', () => {
    tap({ category: 'SHOPPING' });

    expect(tabShown('ShoppingList')).toBeVisible();
  });

  it('routes a PANTRY notification to the pantry', () => {
    tap({ category: 'PANTRY' });

    expect(tabShown('Pantry')).toBeVisible();
  });

  describe('a notification about one list or pantry', () => {
    const listTabOn = (listId: string) =>
      screen.getByText(
        standInText('Home', {
          screen: 'ShoppingList',
          params: { screen: 'ShoppingListMain', params: { listId } },
        }),
      );
    const pantryTabOn = (pantryId: string) =>
      screen.getByText(
        standInText('Home', {
          screen: 'Pantry',
          params: { screen: 'PantryMain', params: { pantryId } },
        }),
      );

    beforeEach(() => {
      act(() => {
        seedDevice(
          aShoppingList({ id: 'list-2', collaborators: [{ personId: 'me' }] }),
          aPantry({
            id: 'p2',
            homeId: 'h2',
            items: [aPantryItem({ id: 'milk', name: 'Milk' })],
          }),
        );
      });
    });

    it.each([
      ['SHARED_LIST_CHANGED', 'SHOPPING_LIST', 'list-2', 'list-2'],
      [
        'COLLABORATOR_ROLE_CHANGED',
        'SHOPPING_LIST_COLLABORATOR',
        'c-me',
        'list-2',
      ],
      // The feed has not brought the list yet.
      ['LIST_REMINDER', 'SHOPPING_LIST', 'list-new', 'list-new'],
    ])('opens a %s on its list', (type, sourceType, sourceId, listId) => {
      tap({
        category: 'SHOPPING',
        type,
        notificationId: 'n1',
        sourceType,
        sourceId,
      });

      expect(listTabOn(listId)).toBeVisible();
    });

    it.each([
      ['ITEM_UPDATED', 'PANTRY', 'p2'],
      ['LOW_STOCK', 'PANTRY_ITEM', 'milk'],
    ])('opens a %s on its pantry', (type, sourceType, sourceId) => {
      tap({
        category: 'PANTRY',
        type,
        notificationId: 'n1',
        sourceType,
        sourceId,
      });

      expect(pantryTabOn('p2')).toBeVisible();
    });

    it('opens the lists as they are for one about a list that is gone', () => {
      act(() => {
        seedDevice(
          aNotification({
            id: 'n1',
            type: 'SHARED_LIST_CHANGED',
            category: 'SHOPPING',
            sourceType: 'SHOPPING_LIST',
            sourceId: 'list-gone',
          }),
        );
      });

      tap({ category: 'SHOPPING', notificationId: 'n1' });

      expect(tabShown('ShoppingList')).toBeVisible();
    });
  });

  it('opens the weekly digest on the week it sums up, over analytics already open', () => {
    const digest = {
      category: 'PANTRY',
      type: 'WEEKLY_DIGEST',
      notificationId: 'n3',
      periodStart: '2026-12-07',
      periodEnd: '2026-12-14',
    };
    const week = standInText('PantryAnalytics', {
      dateRange: { startsOn: '2026-12-07', endsOn: '2026-12-13' },
    });

    tap(digest);
    expect(screen.getByText(week)).toBeVisible();
    tap(digest);

    expect(
      screen.getAllByText(week, { includeHiddenElements: true }),
    ).toHaveLength(2);
  });

  it('opens a weekly digest that states no days on the last week', () => {
    tap({ category: 'PANTRY', type: 'WEEKLY_DIGEST' });

    expect(
      screen.getByText(
        standInText('PantryAnalytics', { dateRange: 'LAST_WEEK' }),
      ),
    ).toBeVisible();
  });

  it('routes a RECIPE notification to the recipes tab', () => {
    tap({ category: 'RECIPE' });

    expect(tabShown('Recipe')).toBeVisible();
  });

  describe('a recipe notification', () => {
    const recipeShown = (recipeId: string) =>
      screen.getByText(standInText('RecipeDetail', { recipeId }));
    /** The Meal Plan tab, on the plan `planId` when the tap names one. */
    const mealPlanShown = (planId?: string) =>
      screen.getByText(
        standInText('Home', {
          screen: 'MealPlan',
          ...(planId
            ? { params: { screen: 'MealPlanMain', params: { planId } } }
            : {}),
        }),
      );
    // As the API sends it: the planned meal it is about is its source.
    const cooking = {
      category: 'RECIPE',
      type: 'COOKING_REMINDER',
      notificationId: 'cook',
      sourceType: 'MEAL_PLAN_ITEM',
      sourceId: 'meal-1',
    };
    const dayOfMeals = {
      category: 'RECIPE',
      type: 'MEAL_PLAN_REMINDER',
      notificationId: 'meals',
    };
    const recommending = {
      category: 'RECIPE',
      type: 'RECIPE_RECOMMENDATIONS',
      notificationId: 'recs',
    };

    /** The device holds these when the push is tapped. */
    const holding = (...seeds: Seed[]) => {
      act(() => {
        seedDevice(...seeds);
      });
    };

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
        sourceId: 'user-1',
        sourceType: 'USER',
      });

    const planOfOneRecipe = () =>
      aMealPlan({
        id: 'plan-1',
        meals: [
          aPlannedMeal({
            id: 'meal-1',
            recipe: { id: 'recipe-1' },
            customMealName: null,
          }),
        ],
      });

    // The push is tapped before the feed brings its notification.
    it('opens a cooking reminder on its meal’s recipe, over the meal plan', () => {
      holding(planOfOneRecipe());

      tap(cooking);
      expect(recipeShown('recipe-1')).toBeVisible();
      act(() => {
        navigationRef.goBack();
      });

      expect(mealPlanShown('plan-1')).toBeVisible();
    });

    it('opens the meal plan for a cooking reminder whose meal the device does not hold yet', () => {
      tap(cooking);

      expect(mealPlanShown()).toBeVisible();
    });

    // A push names no meal: the notification the feed brought does.
    it('opens a reminder of the day’s one meal on its recipe, over the meal plan', () => {
      holding(
        planOfOneRecipe(),
        aNotification({
          id: 'meals',
          type: 'MEAL_PLAN_REMINDER',
          category: 'RECIPE',
          data: {
            kind: 'mealPlanReminder',
            mealCount: 1,
            meals: [{ name: 'Overnight oats', mealPlanItemId: 'meal-1' }],
          },
          sourceId: 'user-1',
          sourceType: 'USER',
        }),
      );

      tap(dayOfMeals);
      expect(recipeShown('recipe-1')).toBeVisible();
      act(() => {
        navigationRef.goBack();
      });

      expect(mealPlanShown('plan-1')).toBeVisible();
    });

    it('opens the meal plan for the day’s meals the device does not hold yet', () => {
      tap(dayOfMeals);

      expect(mealPlanShown()).toBeVisible();
    });

    it('opens the recipe a recommendation of one recipe names', () => {
      holding(recommendation(['recipe-1']));

      tap(recommending);

      expect(recipeShown('recipe-1')).toBeVisible();
    });

    it('opens the detail of a recommendation of several recipes, which lists them', () => {
      holding(recommendation(['recipe-1', 'recipe-2']));

      tap(recommending);

      expect(detailShown('recs')).toBeVisible();
    });

    it('opens the detail of a recommendation the device does not hold yet', () => {
      tap(recommending);

      expect(detailShown('recs')).toBeVisible();
    });
  });

  it('matches the category case-insensitively', () => {
    tap({ category: 'pantry' });

    expect(tabShown('Pantry')).toBeVisible();
  });

  it('opens the feed for home/system categories', () => {
    tap({ category: 'SYSTEM' });

    expect(feedShown()).toBeVisible();
  });

  it('opens the detail of a notification that has no category', () => {
    tap({ notificationId: 'n1' });

    expect(detailShown('n1')).toBeVisible();
  });

  it('opens the feed for null/undefined data instead of crashing', () => {
    tap(null);
    expect(feedShown()).toBeVisible();
    tap(undefined);

    expect(feedShown()).toBeVisible();
  });

  it('ignores a non-string category value', () => {
    // Notifee payloads can technically carry non-string values.
    const payload: Record<string, unknown> = { category: 42 };
    tap(payload);

    expect(feedShown()).toBeVisible();
  });
  /**
   * `notificationId` is OPTIONAL on the wire: an alternate sender, a nested
   * APNs payload or a Notifee local notification can arrive without it. So its
   * absence says nothing about coalescing, and treating it as a claim drops the
   * deep link for every payload that merely omits it.
   */
  describe('a payload carrying no notificationId', () => {
    it('still deep-links on its category', () => {
      tap({ category: 'PANTRY' });

      expect(tabShown('Pantry')).toBeVisible();
    });

    it('deep-links a locally raised notification', () => {
      // Notifee builds this one on-device; there is no server id to carry.
      tap({ category: 'SHOPPING' });

      expect(tabShown('ShoppingList')).toBeVisible();
    });

    it('opens the feed for a source alone', () => {
      // `sourceId` names one entity; the category is what maps to a screen.
      tap({ sourceId: 'pib_first' });

      expect(feedShown()).toBeVisible();
      expect(held('Home')).toBe(false);
    });
  });

  describe('a summary push', () => {
    // Several deferred notifications delivered as one: the API names only the
    // set, so no row's category can pull the tap into that row's tab.
    it('opens the feed', () => {
      tap({
        coalescedCount: '3',
        coalescedTypes: '["EXPIRY_REMINDER","LOW_STOCK"]',
      });

      expect(feedShown()).toBeVisible();
      expect(held('Home')).toBe(false);
    });
  });

  describe('a payload the sender did not fully populate', () => {
    it('deep-links on category alone', () => {
      tap({ category: 'PANTRY' });

      expect(tabShown('Pantry')).toBeVisible();
    });

    it('ignores an unmodelled correlation key', () => {
      tap({
        category: 'PANTRY',
        notificationId: 'n1',
        sourceId: 'pib_1',
        sourceType: 'PANTRY_ITEM_BATCH',
        type: 'LOW_STOCK',
      });

      expect(tabShown('Pantry')).toBeVisible();
    });
  });
});
