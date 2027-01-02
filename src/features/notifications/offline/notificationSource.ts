/**
 * What a notification is about. Apart from `notificationData`, so what loads
 * the notification rows does not load the reads and the feed engine behind it.
 */
import {
  NOTIFICATION_TABLE,
  type NotificationRow,
} from '#entities/account/accountRows.generated';
import { heldMealNow } from '#entities/mealPlan/mealPlanData';
import { PANTRY_ITEM_TABLE } from '#entities/pantryItem/pantryRows.generated';
import {
  SHOPPING_LIST_COLLABORATOR_TABLE,
  SHOPPING_LIST_TABLE,
} from '#entities/shoppingList/listRows.generated';
import type { NotificationPlace } from '#features/notifications/domain/notification';
import { NotificationSourceType } from '#graphql/generated/schemaTypes';
import { heldRow } from '#replica/useRow';

/** What a notification is about, as its `sourceType` and `sourceId` name it. */
export interface NotificationSource {
  readonly type: string | null | undefined;
  readonly id: string | null | undefined;
}

const heldNotification = (id: string | null | undefined) =>
  id ? heldRow(NOTIFICATION_TABLE, id) : null;

/** Its row's source, else the one its push names. */
const sourceOf = (
  row: NotificationRow | null,
  source: NotificationSource | null,
): NotificationSource | null =>
  row ? { type: row.sourceType, id: row.sourceId } : source;

const heldRecipeOfMeal = (mealPlanItemId: string) =>
  heldMealNow(mealPlanItemId)?.recipe?.id;

/**
 * The recipes notification `id` names, best first, as the device holds them
 * now: a recommendation's, the recipes of the day's planned meals, or the
 * recipe of the planned meal it is about. None when a meal it names has no
 * recipe held, so one recipe is never taken for the whole day. A push names
 * its `source` itself, for a notification the device does not hold yet.
 */
export const heldNotificationRecipesNow = (
  id: string | null | undefined,
  source: NotificationSource | null,
): string[] => {
  const row = heldNotification(id);
  if (row?.data.__typename === 'RecipeRecommendationsNotificationData') {
    return row.data.recipes.map(({ recipeId }) => recipeId);
  }
  if (row?.data.__typename === 'MealPlanReminderNotificationData') {
    const recipes = row.data.meals.map(({ mealPlanItemId }) =>
      heldRecipeOfMeal(mealPlanItemId),
    );
    return recipes.every(recipe => recipe !== undefined) ? recipes : [];
  }
  const about = sourceOf(row, source);
  if (about?.type !== NotificationSourceType.MealPlanItem || !about.id) {
    return [];
  }
  const recipe = heldRecipeOfMeal(about.id);
  return recipe ? [recipe] : [];
};

const heldPlanOfMeal = (mealPlanItemId: string): NotificationPlace | null => {
  const meal = heldMealNow(mealPlanItemId);
  return meal && { planId: meal.mealPlanId };
};

/**
 * The list, the pantry or the meal plan notification `id` is about, as the
 * device holds it now; null for one about none, or about one that is gone. A
 * reminder of meals on several plans is about its first meal's. A push the feed
 * has not brought yet may name a list the device is still to read.
 */
export const heldNotificationPlaceNow = (
  id: string | null | undefined,
  source: NotificationSource | null,
): NotificationPlace | null => {
  const row = heldNotification(id);
  if (row?.data.__typename === 'MealPlanReminderNotificationData') {
    for (const { mealPlanItemId } of row.data.meals) {
      const plan = heldPlanOfMeal(mealPlanItemId);
      if (plan) return plan;
    }
    return null;
  }
  const about = sourceOf(row, source);
  if (!about?.type || !about.id) return null;
  switch (about.type) {
    case NotificationSourceType.ShoppingList:
      return !row || heldRow(SHOPPING_LIST_TABLE, about.id)
        ? { listId: about.id }
        : null;
    case NotificationSourceType.ShoppingListCollaborator: {
      const collaborator = heldRow(SHOPPING_LIST_COLLABORATOR_TABLE, about.id);
      return collaborator && { listId: collaborator.listId };
    }
    case NotificationSourceType.Pantry:
      return { pantryId: about.id };
    case NotificationSourceType.MealPlanItem:
      return heldPlanOfMeal(about.id);
    case NotificationSourceType.PantryItem: {
      const stack = heldRow(PANTRY_ITEM_TABLE, about.id);
      return stack && { pantryId: stack.pantryId };
    }
    default:
      return null;
  }
};
