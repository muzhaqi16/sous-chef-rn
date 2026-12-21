/**
 * Apart from `notificationData`, so what loads the notification rows does not
 * load the meal plan reads and the feed engine behind them.
 */
import { NOTIFICATION_TABLE } from '#entities/account/accountRows.generated';
import { heldMealNow } from '#entities/mealPlan/mealPlanData';
import { NotificationSourceType } from '#graphql/generated/schemaTypes';
import { heldRow } from '#replica/useRow';

/** What a notification is about, as its `sourceType` and `sourceId` name it. */
export interface NotificationSource {
  readonly type: string | null | undefined;
  readonly id: string | null | undefined;
}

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
  const row = id ? heldRow(NOTIFICATION_TABLE, id) : null;
  if (row?.data.__typename === 'RecipeRecommendationsNotificationData') {
    return row.data.recipes.map(({ recipeId }) => recipeId);
  }
  if (row?.data.__typename === 'MealPlanReminderNotificationData') {
    const recipes = row.data.meals.map(({ mealPlanItemId }) =>
      heldRecipeOfMeal(mealPlanItemId),
    );
    return recipes.every(recipe => recipe !== undefined) ? recipes : [];
  }
  const about = row ? { type: row.sourceType, id: row.sourceId } : source;
  if (about?.type !== NotificationSourceType.MealPlanItem || !about.id) {
    return [];
  }
  const recipe = heldRecipeOfMeal(about.id);
  return recipe ? [recipe] : [];
};
