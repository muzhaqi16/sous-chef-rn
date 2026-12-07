import type { NotificationType } from '#features/notifications/domain/notification';
import type { NotificationSettings } from '#features/notifications/hooks/useNotificationSettings';

/**
 * Whether the person's toggles let `type` through, as the API gates it
 * (`docs/api/notifications.md` § What each toggle sends).
 */
export function typeIsEnabled(
  type: NotificationType,
  settings: NotificationSettings,
): boolean {
  switch (type) {
    case 'NEW_ITEM_ADDED':
    case 'ITEM_UPDATED':
    case 'ITEM_DELETED':
      return settings.pantryChanges;
    case 'LOW_STOCK':
    case 'RUNNING_LOW':
      return settings.lowStockAlerts;
    case 'EXPIRY_REMINDER':
      return settings.expirationNotifications;
    case 'LIST_UPDATED':
      return settings.shoppingListUpdates;
    case 'SHARED_LIST_CHANGED':
      return settings.sharedListUpdates;
    case 'MEAL_PLAN_REMINDER':
      return settings.mealPlanReminders;
    case 'COOKING_REMINDER':
      return settings.cookingReminders;
    case 'RECIPE_RECOMMENDATIONS':
      return settings.recipeRecommendations;
    case 'WEEKLY_DIGEST':
      return settings.weeklyDigest;
    case 'MONTHLY_REPORT':
      return settings.monthlyReport;
    case 'COLLABORATION_INVITE':
    case 'COLLABORATION_ACCEPTED':
    case 'COLLABORATION_DECLINED':
    case 'COLLABORATOR_REMOVED':
    case 'COLLABORATOR_ROLE_CHANGED':
    case 'COLLABORATOR_PERMISSIONS_UPDATED':
      return settings.collaborationInvites;
    case 'MEMBERSHIP_INVITE':
    case 'HOME_INVITATION':
    case 'HOME_JOINED':
      return settings.homeInvites;
    // Sent whatever the toggles say: a list's reminder date, an account warning.
    case 'LIST_REMINDER':
    case 'ACCOUNT_WARNING':
    case 'RECIPE_COOKED':
    case 'RECIPE_SAVED':
      return true;
  }
}
