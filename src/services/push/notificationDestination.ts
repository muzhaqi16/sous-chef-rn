import {
  CommonActions,
  StackActions,
  type NavigationAction,
  type RootParamList,
} from '@react-navigation/native';
import type { DaySpan } from '#domain/dateKey';
import { STATIC_FEATURE_REGISTRY } from '#features/registry.static';
import type { NotificationType } from '#features/notifications/domain/notification';
import { rootNavigate } from '#navigation/rootNavigate';

/** Where tapping a notification leads: the same from a push as from the list. */
export type NotificationDestination =
  | { kind: 'feature'; tab: string; screen: string }
  | { kind: 'pantryWeek'; week: DaySpan | null }
  | { kind: 'recipe'; recipeId: string }
  /** The Meal Plan, with the planned meal's recipe open over it when known. */
  | { kind: 'mealPlan'; recipeId: string | null }
  | { kind: 'detail'; id: string }
  | { kind: 'feed' };

/** A type as a push spells it: a server newer than this build can name another. */
const isType = (
  type: string | null | undefined,
  expected: NotificationType,
): boolean => type === expected;

/**
 * The weekly digest opens the week it sums up. A reminder of planned meals
 * opens the Meal Plan, with the meal's recipe over it when the device holds the
 * one meal it names; a recommendation of one recipe opens that recipe, of
 * several its detail, which lists them. Any other whose category a feature
 * claims opens that feature's screen; the rest open the notification's own
 * detail when its id is known, else the feed: a summary push stands for
 * several and names no one notification.
 */
export function notificationDestination({
  type,
  category,
  id,
  week,
  recipeIds,
}: {
  type: string | null | undefined;
  category: string | null | undefined;
  id: string | null | undefined;
  /** The days a weekly digest sums up, when it states them. */
  week: DaySpan | null;
  /** The recipes it names that the device holds (`heldNotificationRecipesNow`). */
  recipeIds: readonly string[];
}): NotificationDestination {
  if (isType(type, 'WEEKLY_DIGEST')) return { kind: 'pantryWeek', week };
  const [recipeId, ...more] = recipeIds;
  const onlyRecipe = more.length === 0 ? recipeId : undefined;
  if (isType(type, 'COOKING_REMINDER') || isType(type, 'MEAL_PLAN_REMINDER')) {
    return { kind: 'mealPlan', recipeId: onlyRecipe ?? null };
  }
  if (isType(type, 'RECIPE_RECOMMENDATIONS') && id) {
    return onlyRecipe
      ? { kind: 'recipe', recipeId: onlyRecipe }
      : { kind: 'detail', id };
  }
  const route = STATIC_FEATURE_REGISTRY.find(
    feature => feature.pushRoute?.category === category?.toUpperCase(),
  )?.pushRoute;
  if (route) return { kind: 'feature', tab: route.tab, screen: route.screen };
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
    case 'feature':
      return [
        CommonActions.navigate(
          'Home',
          { screen: destination.tab, params: { screen: destination.screen } },
          { pop: true },
        ),
      ];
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
      const mealPlan = rootNavigate(
        'Home',
        { screen: 'MealPlan' },
        { pop: true },
      );
      const { recipeId } = destination;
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
