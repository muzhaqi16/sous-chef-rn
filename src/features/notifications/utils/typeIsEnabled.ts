import { NotificationType } from '#graphql/generated/schemaTypes';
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
    case NotificationType.NewItemAdded:
    case NotificationType.ItemUpdated:
    case NotificationType.ItemDeleted:
      return settings.pantryChanges;
    case NotificationType.LowStock:
    case NotificationType.RunningLow:
      return settings.lowStockAlerts;
    case NotificationType.ExpiryReminder:
      return settings.expirationNotifications;
    case NotificationType.ListUpdated:
      return settings.shoppingListUpdates;
    case NotificationType.SharedListChanged:
      return settings.sharedListUpdates;
    case NotificationType.MealPlanReminder:
      return settings.mealPlanReminders;
    case NotificationType.CookingReminder:
      return settings.cookingReminders;
    case NotificationType.RecipeRecommendations:
      return settings.recipeRecommendations;
    case NotificationType.WeeklyDigest:
      return settings.weeklyDigest;
    case NotificationType.MonthlyReport:
      return settings.monthlyReport;
    case NotificationType.CollaborationInvite:
    case NotificationType.CollaborationAccepted:
    case NotificationType.CollaborationDeclined:
    case NotificationType.CollaboratorRemoved:
    case NotificationType.CollaboratorRoleChanged:
    case NotificationType.CollaboratorPermissionsUpdated:
      return settings.collaborationInvites;
    case NotificationType.MembershipInvite:
    case NotificationType.HomeInvitation:
    case NotificationType.HomeJoined:
      return settings.homeInvites;
    // Sent whatever the toggles say: a list's reminder date, an account warning.
    case NotificationType.ListReminder:
    case NotificationType.AccountWarning:
    case NotificationType.RecipeCooked:
    case NotificationType.RecipeSaved:
      return true;
  }
}
