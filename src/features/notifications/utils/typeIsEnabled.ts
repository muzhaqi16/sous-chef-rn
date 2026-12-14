import type { NotificationType } from '#features/notifications/domain/notification';
import type { NotificationSettings } from '#features/notifications/domain/notificationSettings';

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
      return settings.isPantryChangesEnabled;
    case 'LOW_STOCK':
    case 'RUNNING_LOW':
      return settings.isLowStockAlertsEnabled;
    case 'EXPIRY_REMINDER':
      return settings.isExpirationNotificationsEnabled;
    case 'LIST_UPDATED':
      return settings.isShoppingListUpdatesEnabled;
    case 'SHARED_LIST_CHANGED':
      return settings.isSharedListUpdatesEnabled;
    case 'MEAL_PLAN_REMINDER':
      return settings.isMealPlanRemindersEnabled;
    case 'COOKING_REMINDER':
      return settings.isCookingRemindersEnabled;
    case 'RECIPE_RECOMMENDATIONS':
      return settings.isRecipeRecommendationsEnabled;
    case 'WEEKLY_DIGEST':
      return settings.isWeeklyDigestEnabled;
    case 'MONTHLY_REPORT':
      return settings.isMonthlyReportEnabled;
    case 'COLLABORATION_INVITE':
    case 'COLLABORATION_ACCEPTED':
    case 'COLLABORATION_DECLINED':
    case 'COLLABORATOR_REMOVED':
    case 'COLLABORATOR_ROLE_CHANGED':
    case 'COLLABORATOR_PERMISSIONS_UPDATED':
      return settings.isCollaborationInvitesEnabled;
    case 'MEMBERSHIP_INVITE':
    case 'HOME_INVITATION':
    case 'HOME_JOINED':
      return settings.isHomeInvitesEnabled;
    // Sent whatever the toggles say: a list's reminder date, an account warning.
    case 'LIST_REMINDER':
    case 'ACCOUNT_WARNING':
    case 'RECIPE_COOKED':
    case 'RECIPE_SAVED':
      return true;
  }
}
