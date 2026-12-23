import type { ApolloCache } from '@apollo/client';
import { useApolloClient, useMutation } from '@apollo/client/react';
import type { LocalWriteSend } from '#apollo/pendingWrites/pendingWrites';
import { updateNotificationPreferencesWrite } from '#apollo/pendingWrites/sharedWrites';
import { sendLocalWrite } from '#apollo/pendingWrites/useLocalWrite';
import type { AccountRow } from '#entities/account/accountRows.generated';
import type { UpdateNotificationPreferencesInput } from '#graphql/generated/schemaTypes';
import { useAccount } from '#entities/account/accountData';
import { useAccountRow } from '#entities/account/accountRow';
import { translateIn } from '#i18n';
import { UpdateNotificationPreferencesDocument } from '#operations/user/user.generated';
import { useAccountUser } from '#store/useAppStore';
import {
  UNSTATED_SETTINGS,
  type NotificationSettings,
} from '#features/notifications/domain/notificationSettings';

const t = translateIn('notifications');

type Preferences = NonNullable<AccountRow['notificationPreferences']>;

const toSettings = (preferences: Preferences): NotificationSettings => ({
  isEmailEnabled: preferences.isEmailEnabled,
  isPushEnabled: preferences.isPushEnabled,
  isExpirationNotificationsEnabled:
    preferences.isExpirationNotificationsEnabled,
  expirationNotificationFrequency: preferences.expirationNotificationFrequency,
  expirationDaysThreshold: preferences.expirationDaysThreshold,
  isLowStockAlertsEnabled: preferences.isLowStockAlertsEnabled,
  isPantryChangesEnabled: preferences.isPantryChangesEnabled,
  isShoppingListUpdatesEnabled: preferences.isShoppingListUpdatesEnabled,
  isCollaborationInvitesEnabled: preferences.isCollaborationInvitesEnabled,
  isHomeInvitesEnabled: preferences.isHomeInvitesEnabled,
  isSharedListUpdatesEnabled: preferences.isSharedListUpdatesEnabled,
  isRecipeRecommendationsEnabled: preferences.isRecipeRecommendationsEnabled,
  isMealPlanRemindersEnabled: preferences.isMealPlanRemindersEnabled,
  isCookingRemindersEnabled: preferences.isCookingRemindersEnabled,
  isWeeklyDigestEnabled: preferences.isWeeklyDigestEnabled,
  isMonthlyReportEnabled: preferences.isMonthlyReportEnabled,
  isQuietHoursEnabled: preferences.isQuietHoursEnabled,
  quietHoursStart:
    preferences.quietHoursStart ?? UNSTATED_SETTINGS.quietHoursStart,
  quietHoursEnd: preferences.quietHoursEnd ?? UNSTATED_SETTINGS.quietHoursEnd,
  quietHoursTimezone: preferences.quietHoursTimezone,
});

/**
 * The account's notification settings, each one it has not stated read as
 * `UNSTATED_SETTINGS`; `held` once the device holds the account's own.
 */
export function useAccountNotificationSettings() {
  const { loading, refetch } = useAccount();
  const preferences = useAccountRow(
    useAccountUser()?.id ?? null,
  )?.notificationPreferences;
  return {
    settings: preferences ? toSettings(preferences) : UNSTATED_SETTINGS,
    held: !!preferences,
    loading,
    refetch,
  };
}

type PreferencesInput = UpdateNotificationPreferencesInput;
type ChannelsInput = NonNullable<PreferencesInput['channels']>;
type ExpirationInput = NonNullable<PreferencesInput['expiration']>;
type FeaturesInput = NonNullable<PreferencesInput['features']>;
type QuietHoursInput = NonNullable<PreferencesInput['quietHours']>;

type FlatPreferencesInput = ChannelsInput &
  ExpirationInput &
  FeaturesInput &
  QuietHoursInput;
type FlatPreferenceKey = keyof FlatPreferencesInput;

/** The table must name every key of `T`, so a schema key no bucket lists fails to compile. */
function keysOf<T extends object>(table: {
  [K in keyof T]-?: true;
}): (keyof T)[] {
  const keys: (keyof T)[] = [];
  for (const key in table) keys.push(key);
  return keys;
}

const CHANNELS_KEYS = keysOf<ChannelsInput>({
  isEmailEnabled: true,
  isPushEnabled: true,
});

const EXPIRATION_KEYS = keysOf<ExpirationInput>({
  isExpirationNotificationsEnabled: true,
  expirationNotificationFrequency: true,
  expirationDaysThreshold: true,
});

const FEATURES_KEYS = keysOf<FeaturesInput>({
  isLowStockAlertsEnabled: true,
  isPantryChangesEnabled: true,
  isShoppingListUpdatesEnabled: true,
  isCollaborationInvitesEnabled: true,
  isHomeInvitesEnabled: true,
  isSharedListUpdatesEnabled: true,
  isRecipeRecommendationsEnabled: true,
  isMealPlanRemindersEnabled: true,
  isCookingRemindersEnabled: true,
  isWeeklyDigestEnabled: true,
  isMonthlyReportEnabled: true,
});

const QUIET_HOURS_KEYS = keysOf<QuietHoursInput>({
  isQuietHoursEnabled: true,
  quietHoursStart: true,
  quietHoursEnd: true,
  quietHoursTimezone: true,
});

const PREFERENCE_KEYS: readonly FlatPreferenceKey[] = [
  ...CHANNELS_KEYS,
  ...EXPIRATION_KEYS,
  ...FEATURES_KEYS,
  ...QUIET_HOURS_KEYS,
];

/** The preferences the input names, as the account's row holds them. */
type PreferenceColumns = Pick<Preferences, FlatPreferenceKey>;

/** A change under the server's names; a setting it leaves out is undefined. */
const toColumns = (
  settings: Partial<NotificationSettings>,
): { [K in FlatPreferenceKey]: PreferenceColumns[K] | undefined } => ({
  isEmailEnabled: settings.isEmailEnabled,
  isPushEnabled: settings.isPushEnabled,
  isExpirationNotificationsEnabled: settings.isExpirationNotificationsEnabled,
  expirationNotificationFrequency: settings.expirationNotificationFrequency,
  expirationDaysThreshold: settings.expirationDaysThreshold,
  isLowStockAlertsEnabled: settings.isLowStockAlertsEnabled,
  isPantryChangesEnabled: settings.isPantryChangesEnabled,
  isShoppingListUpdatesEnabled: settings.isShoppingListUpdatesEnabled,
  isCollaborationInvitesEnabled: settings.isCollaborationInvitesEnabled,
  isHomeInvitesEnabled: settings.isHomeInvitesEnabled,
  isSharedListUpdatesEnabled: settings.isSharedListUpdatesEnabled,
  isRecipeRecommendationsEnabled: settings.isRecipeRecommendationsEnabled,
  isMealPlanRemindersEnabled: settings.isMealPlanRemindersEnabled,
  isCookingRemindersEnabled: settings.isCookingRemindersEnabled,
  isWeeklyDigestEnabled: settings.isWeeklyDigestEnabled,
  isMonthlyReportEnabled: settings.isMonthlyReportEnabled,
  isQuietHoursEnabled: settings.isQuietHoursEnabled,
  quietHoursStart: settings.quietHoursStart,
  quietHoursEnd: settings.quietHoursEnd,
  quietHoursTimezone: settings.quietHoursTimezone,
});

/** The columns among `keys` a change states, leaving out the ones it does not. */
function statedColumns<K extends FlatPreferenceKey>(
  columns: { [P in K]: PreferenceColumns[P] | undefined },
  keys: readonly K[],
): Partial<Pick<PreferenceColumns, K>> {
  const stated: Partial<Pick<PreferenceColumns, K>> = {};
  for (const key of keys) {
    const value = columns[key];
    if (value !== undefined) stated[key] = value;
  }
  return stated;
}

/** The keys of `flat` in `keys`, a null sent as omitted; `undefined` when none is present. */
function pickBucket<K extends FlatPreferenceKey>(
  flat: FlatPreferencesInput,
  keys: readonly K[],
): Partial<Pick<FlatPreferencesInput, K>> | undefined {
  const bucket: Partial<Pick<FlatPreferencesInput, K>> = {};
  let present = false;
  for (const key of keys) {
    if (!(key in flat)) continue;
    bucket[key] = flat[key] ?? undefined;
    present = true;
  }
  return present ? bucket : undefined;
}

/** The input for the stated columns, each in its bucket. */
function toNestedInput(
  flat: FlatPreferencesInput,
): UpdateNotificationPreferencesInput {
  const input: UpdateNotificationPreferencesInput = {};
  const channels = pickBucket(flat, CHANNELS_KEYS);
  if (channels) input.channels = channels;
  const expiration = pickBucket(flat, EXPIRATION_KEYS);
  if (expiration) input.expiration = expiration;
  const features = pickBucket(flat, FEATURES_KEYS);
  if (features) input.features = features;
  const quietHours = pickBucket(flat, QUIET_HOURS_KEYS);
  if (quietHours) input.quietHours = quietHours;
  return input;
}

/** True when the change counts as saved (queued included). */
async function saveSettings(
  cache: ApolloCache,
  userId: string | undefined,
  updates: Partial<NotificationSettings>,
  mutate: (
    write: LocalWriteSend<{ input: UpdateNotificationPreferencesInput }>,
  ) => Promise<{ data?: unknown; error?: unknown }>,
): Promise<boolean> {
  const fields = statedColumns(toColumns(updates), PREFERENCE_KEYS);
  const settled = await sendLocalWrite(
    cache,
    updateNotificationPreferencesWrite,
    { input: toNestedInput(fields) },
    mutate,
    {
      fallback: t('notifications.updateFailed'),
      // The screen alerts off the returned boolean; the timezone sync logs.
      present: 'none',
    },
    { userId, fields },
  );
  return settled.status !== 'failed';
}

/** Saves a change to the account's notification settings, local-first. */
export function useSaveNotificationSettings() {
  const client = useApolloClient();
  const userId = useAccountUser()?.id;
  const [mutate] = useMutation(UpdateNotificationPreferencesDocument, {
    context: { localFirst: true },
  });
  return (updates: Partial<NotificationSettings>) =>
    saveSettings(client.cache, userId, updates, mutate);
}
