import type { TranslationKey } from '#i18n';
import type { Translate } from '#i18n/types';
import type {
  ExpirationFrequency,
  NotificationSettings,
} from '#features/notifications/domain/notificationSettings';
import { EXPIRATION_THRESHOLD_DAYS } from '#features/notifications/utils/expirationLadder';

/** The notification settings screen's rows, grouped by section. */
export interface SettingDef {
  key: keyof NotificationSettings;
  titleKey: TranslationKey<'notifications'>;
  descriptionKey: TranslationKey<'notifications'>;
}

export const CHANNEL_SETTINGS: SettingDef[] = [
  {
    key: 'isPushEnabled',
    titleKey: 'notifications.pushNotifications',
    descriptionKey: 'notifications.pushNotificationsDesc',
  },
  {
    key: 'isEmailEnabled',
    titleKey: 'notifications.emailNotifications',
    descriptionKey: 'notifications.emailNotificationsDesc',
  },
];

export const PANTRY_SETTINGS: SettingDef[] = [
  {
    key: 'isLowStockAlertsEnabled',
    titleKey: 'notifications.lowStockAlerts',
    descriptionKey: 'notifications.lowStockAlertsDesc',
  },
  {
    key: 'isPantryChangesEnabled',
    titleKey: 'notifications.pantryUpdates',
    descriptionKey: 'notifications.pantryUpdatesDesc',
  },
];

export const SHOPPING_SETTINGS: SettingDef[] = [
  {
    key: 'isShoppingListUpdatesEnabled',
    titleKey: 'notifications.listUpdates',
    descriptionKey: 'notifications.listUpdatesDesc',
  },
  {
    key: 'isSharedListUpdatesEnabled',
    titleKey: 'notifications.sharedListUpdates',
    descriptionKey: 'notifications.sharedListUpdatesDesc',
  },
];

export const SOCIAL_SETTINGS: SettingDef[] = [
  {
    key: 'isCollaborationInvitesEnabled',
    titleKey: 'notifications.collaborationInvites',
    descriptionKey: 'notifications.collaborationInvitesDesc',
  },
  {
    key: 'isHomeInvitesEnabled',
    titleKey: 'notifications.homeInvitations',
    descriptionKey: 'notifications.homeInvitationsDesc',
  },
];

export const RECIPE_SETTINGS: SettingDef[] = [
  {
    key: 'isRecipeRecommendationsEnabled',
    titleKey: 'notifications.recipeRecommendations',
    descriptionKey: 'notifications.recipeRecommendationsDesc',
  },
  {
    key: 'isMealPlanRemindersEnabled',
    titleKey: 'notifications.mealPlanReminders',
    descriptionKey: 'notifications.mealPlanRemindersDesc',
  },
  {
    key: 'isCookingRemindersEnabled',
    titleKey: 'notifications.cookingReminders',
    descriptionKey: 'notifications.cookingRemindersDesc',
  },
];

export const DIGEST_SETTINGS: SettingDef[] = [
  {
    key: 'isWeeklyDigestEnabled',
    titleKey: 'labels.weeklyDigest',
    descriptionKey: 'notifications.weeklyDigestDesc',
  },
  {
    key: 'isMonthlyReportEnabled',
    titleKey: 'notifications.monthlyReport',
    descriptionKey: 'notifications.monthlyReportDesc',
  },
];

export const QUIET_HOURS_SETTINGS: SettingDef[] = [
  {
    key: 'isQuietHoursEnabled',
    titleKey: 'notifications.enableQuietHours',
    descriptionKey: 'notifications.enableQuietHoursDesc',
  },
];

export const getFrequencyOptions = (
  t: Translate<'notifications'>,
): { label: string; value: ExpirationFrequency }[] => [
  {
    label: t('notifications.frequencyRealTime'),
    value: 'REAL_TIME',
  },
  {
    label: t('notifications.frequencyDailyMorning'),
    value: 'DAILY_MORNING',
  },
  {
    label: t('notifications.frequencyDailyEvening'),
    value: 'DAILY_EVENING',
  },
  {
    label: t('labels.weeklyDigest'),
    value: 'WEEKLY_DIGEST',
  },
  {
    label: t('labels.never'),
    value: 'NEVER',
  },
];

const thresholdLabel = (
  t: Translate<'notifications'>,
  days: number,
): string => {
  if (days === 0) return t('notifications.thresholdSameDay');
  if (days === 1) return t('notifications.thresholdNDaysBefore', { n: 1 });
  return t('notifications.thresholdNDaysBeforePlural', { n: days });
};

// Derived from the ladder, so an offered value always maps to a rung the API
// can actually fire.
export const getThresholdOptions = (t: Translate<'notifications'>) =>
  EXPIRATION_THRESHOLD_DAYS.map(days => ({
    label: thresholdLabel(t, days),
    value: String(days),
  }));
