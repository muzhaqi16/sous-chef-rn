/** How often expiry reminders are sent. */
export type ExpirationFrequency =
  | 'REAL_TIME'
  | 'DAILY_MORNING'
  | 'DAILY_EVENING'
  | 'WEEKLY_DIGEST'
  | 'NEVER';

/** What the person lets the app send, and when it stays quiet. */
export interface NotificationSettings {
  emailEnabled: boolean;
  pushEnabled: boolean;

  expirationNotifications: boolean;
  expirationNotificationFrequency: ExpirationFrequency;
  expirationDaysThreshold: number;
  lowStockAlerts: boolean;
  pantryChanges: boolean;

  shoppingListUpdates: boolean;
  collaborationInvites: boolean;
  homeInvites: boolean;
  sharedListUpdates: boolean;

  recipeRecommendations: boolean;
  mealPlanReminders: boolean;
  cookingReminders: boolean;

  weeklyDigest: boolean;
  monthlyReport: boolean;

  quietHoursEnabled: boolean;
  /** "HH:mm" */
  quietHoursStart: string | null;
  quietHoursEnd: string | null;
  /** An IANA zone, e.g. "America/New_York". */
  quietHoursTimezone: string | null;
}

/** What a setting reads as before the device holds the account's own. */
export const UNSTATED_SETTINGS: NotificationSettings = {
  emailEnabled: true,
  pushEnabled: false,
  expirationNotifications: true,
  expirationNotificationFrequency: 'DAILY_MORNING',
  expirationDaysThreshold: 3,
  lowStockAlerts: true,
  pantryChanges: true,
  shoppingListUpdates: true,
  collaborationInvites: true,
  homeInvites: true,
  sharedListUpdates: true,
  recipeRecommendations: true,
  mealPlanReminders: true,
  cookingReminders: true,
  weeklyDigest: false,
  monthlyReport: false,
  quietHoursEnabled: false,
  quietHoursStart: '22:00',
  quietHoursEnd: '08:00',
  quietHoursTimezone: null,
};

/** The API's settings for a new account (`notificationPreferencesDefaults`). */
export const NEW_ACCOUNT_SETTINGS: Partial<NotificationSettings> = {
  emailEnabled: false,
  pushEnabled: false,
  expirationNotifications: false,
  expirationNotificationFrequency: 'DAILY_MORNING',
  expirationDaysThreshold: 3,
  lowStockAlerts: false,
  pantryChanges: false,
  shoppingListUpdates: false,
  collaborationInvites: true,
  homeInvites: true,
  sharedListUpdates: false,
  recipeRecommendations: false,
  mealPlanReminders: false,
  cookingReminders: false,
  weeklyDigest: false,
  monthlyReport: false,
  quietHoursEnabled: false,
  quietHoursStart: '22:00',
  quietHoursEnd: '08:00',
};

// The API reads the threshold only for the daily and real-time ladder: a weekly
// digest spans its own 7-day window, and NEVER sends nothing.
export const thresholdApplies = (frequency: ExpirationFrequency): boolean =>
  frequency !== 'WEEKLY_DIGEST' && frequency !== 'NEVER';
