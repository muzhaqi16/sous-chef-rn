import {
  CommonActions,
  StackActions,
  type NavigationAction,
  type RootParamList,
} from '@react-navigation/native';
import type { DaySpan } from '#domain/dateKey';
import { STATIC_FEATURE_REGISTRY } from '#features/registry.static';
import type {
  NotificationAction,
  NotificationPlace,
  NotificationType,
} from '#features/notifications/domain/notification';
import { rootNavigate } from '#navigation/rootNavigate';

/** Where tapping a notification leads: the same from a push as from the list. */
export type NotificationDestination =
  /** A feature's tab, on the list or the pantry the notification is about. */
  | {
      kind: 'feature';
      tab: string;
      screen: string;
      place: NotificationPlace | null;
    }
  | { kind: 'pantryWeek'; week: DaySpan | null }
  | { kind: 'recipe'; recipeId: string }
  /** The meal's plan, with the planned meal's recipe open over it when known. */
  | { kind: 'mealPlan'; planId: string | null; recipeId: string | null }
  | { kind: 'detail'; id: string }
  /** The notification itself, with the stock check of its stacks open over it. */
  | { kind: 'stockCheck'; id: string }
  | { kind: 'feed' };

/** A type as a push spells it: a server newer than this build can name another. */
const isType = (
  type: string | null | undefined,
  expected: NotificationType,
): boolean => type === expected;

/**
 * Where a notification leads. One that asks for a decision opens itself, as no
 * feature's screen asks it; one of several recipes does too, as its detail
 * lists them. A summary push stands for several notifications and names
 * none, so it opens the feed.
 */
export function notificationDestination({
  type,
  category,
  id,
  action,
  week,
  recipeIds,
  place,
}: {
  type: string | null | undefined;
  category: string | null | undefined;
  id: string | null | undefined;
  /** What it asks the person to do, when that is still to be shown. */
  action: NotificationAction | null;
  /** The days a weekly digest sums up, when it states them. */
  week: DaySpan | null;
  /** The recipes it names that the device holds (`heldNotificationRecipesNow`). */
  recipeIds: readonly string[];
  /** The list, pantry or meal plan it is about (`heldNotificationPlaceNow`). */
  place: NotificationPlace | null;
}): NotificationDestination {
  if (id && action) {
    // An invite's dialog waits for its button: iOS refuses a Modal while
    // another shows, and RN never presents it again.
    return action === 'VIEW_EXPIRING_ITEMS'
      ? { kind: 'stockCheck', id }
      : { kind: 'detail', id };
  }
  if (isType(type, 'WEEKLY_DIGEST')) return { kind: 'pantryWeek', week };
  const [recipeId, ...more] = recipeIds;
  const onlyRecipe = more.length === 0 ? recipeId : undefined;
  if (isType(type, 'COOKING_REMINDER') || isType(type, 'MEAL_PLAN_REMINDER')) {
    return {
      kind: 'mealPlan',
      planId: place && 'planId' in place ? place.planId : null,
      recipeId: onlyRecipe ?? null,
    };
  }
  if (isType(type, 'RECIPE_RECOMMENDATIONS') && id) {
    return onlyRecipe
      ? { kind: 'recipe', recipeId: onlyRecipe }
      : { kind: 'detail', id };
  }
  const route = STATIC_FEATURE_REGISTRY.find(
    feature => feature.pushRoute?.category === category?.toUpperCase(),
  )?.pushRoute;
  if (route) {
    return { kind: 'feature', tab: route.tab, screen: route.screen, place };
  }
  return id ? { kind: 'detail', id } : { kind: 'feed' };
}

// The digest names no pantry, so the screen shows the one the app is on.
const pantryWeekParams = (
  week: DaySpan | null,
): RootParamList['PantryAnalytics'] => ({ dateRange: week ?? 'LAST_WEEK' });

/**
 * The actions that open a destination, dispatched in order by a tapped push
 * and by the list. `pop` returns to a screen already open beneath instead of
 * stacking a second one. A feature's tab and screen are its manifest's
 * strings, which the navigator types cannot see; `HomeTabs.test.tsx` holds
 * them to the feature's tab.
 */
export function notificationDestinationActions(
  destination: NotificationDestination,
): NavigationAction[] {
  switch (destination.kind) {
    case 'feature': {
      const { tab, screen, place } = destination;
      return [
        CommonActions.navigate(
          'Home',
          {
            screen: tab,
            params: place ? { screen, params: place } : { screen },
          },
          { pop: true },
        ),
      ];
    }
    case 'pantryWeek':
      // Pushed: one already open may be on another pantry or range.
      return [
        StackActions.push(
          'PantryAnalytics',
          pantryWeekParams(destination.week),
        ),
      ];
    case 'recipe':
      return [rootNavigate('RecipeDetail', { recipeId: destination.recipeId })];
    case 'mealPlan': {
      // Back from the recipe lands on the plan, where its meal is cooked.
      const { planId, recipeId } = destination;
      const mealPlan = rootNavigate(
        'Home',
        planId
          ? {
              screen: 'MealPlan',
              params: { screen: 'MealPlanMain', params: { planId } },
            }
          : { screen: 'MealPlan' },
        { pop: true },
      );
      return recipeId
        ? [mealPlan, rootNavigate('RecipeDetail', { recipeId })]
        : [mealPlan];
    }
    case 'detail':
      return [
        rootNavigate(
          'Notifications',
          { screen: 'NotificationDetail', params: { id: destination.id } },
          { pop: true },
        ),
      ];
    case 'stockCheck':
      return [
        rootNavigate(
          'Notifications',
          {
            screen: 'NotificationDetail',
            params: { id: destination.id, checksStock: true },
          },
          { pop: true },
        ),
      ];
    case 'feed':
      return [
        rootNavigate(
          'Notifications',
          { screen: 'NotificationList' },
          { pop: true },
        ),
      ];
  }
}
