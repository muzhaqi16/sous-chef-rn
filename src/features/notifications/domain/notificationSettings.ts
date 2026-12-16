/** How often expiry reminders are sent. */
export type ExpirationFrequency =
  | 'REAL_TIME'
  | 'DAILY_MORNING'
  | 'DAILY_EVENING'
  | 'WEEKLY_DIGEST'
  | 'NEVER';

/** What the person lets the app send, and when it stays quiet. */
export interface NotificationSettings {
  isEmailEnabled: boolean;
  isPushEnabled: boolean;

  isExpirationNotificationsEnabled: boolean;
  expirationNotificationFrequency: ExpirationFrequency;
  expirationDaysThreshold: number;
  isLowStockAlertsEnabled: boolean;
  isPantryChangesEnabled: boolean;

  isShoppingListUpdatesEnabled: boolean;
  isCollaborationInvitesEnabled: boolean;
  isHomeInvitesEnabled: boolean;
  isSharedListUpdatesEnabled: boolean;

  isRecipeRecommendationsEnabled: boolean;
  isMealPlanRemindersEnabled: boolean;
  isCookingRemindersEnabled: boolean;

  isWeeklyDigestEnabled: boolean;
  isMonthlyReportEnabled: boolean;

  isQuietHoursEnabled: boolean;
  /** "HH:mm" */
  quietHoursStart: string | null;
  quietHoursEnd: string | null;
  /** An IANA zone, e.g. "America/New_York". */
  quietHoursTimezone: string | null;
}

/** What a setting reads as before the device holds the account's own. */
export const UNSTATED_SETTINGS: NotificationSettings = {
  isEmailEnabled: true,
  isPushEnabled: false,
  isExpirationNotificationsEnabled: true,
  expirationNotificationFrequency: 'DAILY_MORNING',
  expirationDaysThreshold: 3,
  isLowStockAlertsEnabled: true,
  isPantryChangesEnabled: true,
  isShoppingListUpdatesEnabled: true,
  isCollaborationInvitesEnabled: true,
  isHomeInvitesEnabled: true,
  isSharedListUpdatesEnabled: true,
  isRecipeRecommendationsEnabled: true,
  isMealPlanRemindersEnabled: true,
  isCookingRemindersEnabled: true,
  isWeeklyDigestEnabled: false,
  isMonthlyReportEnabled: false,
  isQuietHoursEnabled: false,
  quietHoursStart: '22:00',
  quietHoursEnd: '08:00',
  quietHoursTimezone: null,
};

/** The API's settings for a new account (`notificationPreferencesDefaults`). */
export const NEW_ACCOUNT_SETTINGS: Partial<NotificationSettings> = {
  isEmailEnabled: false,
  isPushEnabled: false,
  isExpirationNotificationsEnabled: false,
  expirationNotificationFrequency: 'DAILY_MORNING',
  expirationDaysThreshold: 3,
  isLowStockAlertsEnabled: false,
  isPantryChangesEnabled: false,
  isShoppingListUpdatesEnabled: false,
  isCollaborationInvitesEnabled: true,
  isHomeInvitesEnabled: true,
  isSharedListUpdatesEnabled: false,
  isRecipeRecommendationsEnabled: false,
  isMealPlanRemindersEnabled: false,
  isCookingRemindersEnabled: false,
  isWeeklyDigestEnabled: false,
  isMonthlyReportEnabled: false,
  isQuietHoursEnabled: false,
  quietHoursStart: '22:00',
  quietHoursEnd: '08:00',
};

// The API reads the threshold only for the daily and real-time ladder: a weekly
// digest spans its own 7-day window, and NEVER sends nothing.
export const thresholdApplies = (frequency: ExpirationFrequency): boolean =>
  frequency !== 'WEEKLY_DIGEST' && frequency !== 'NEVER';
