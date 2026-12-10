import type { ApolloCache } from '@apollo/client';
import { useApolloClient, useMutation } from '@apollo/client/react';
import type { LocalWriteSend } from '#apollo/pendingWrites/pendingWrites';
import { updateNotificationPreferencesWrite } from '#apollo/pendingWrites/sharedWrites';
import { sendLocalWrite } from '#apollo/pendingWrites/useLocalWrite';
import type { AccountRow } from '#entities/account/accountRows.generated';
import type { UpdateNotificationPreferencesInput } from '#graphql/generated/schemaTypes';
import { useAccount } from '#entities/account/accountData';
import { useAccountRow } from '#entities/account/accountRow';
import { t } from '#i18n';
import { UpdateNotificationPreferencesDocument } from '#operations/user/user.generated';
import { useUser, useUserId } from '#store/useAppStore';
import {
  UNSTATED_SETTINGS,
  type NotificationSettings,
} from '#features/notifications/domain/notificationSettings';

type Preferences = NonNullable<AccountRow['notificationPreferences']>;

const toSettings = (preferences: Preferences): NotificationSettings => ({
  emailEnabled: preferences.emailEnabled,
  pushEnabled: preferences.pushEnabled,
  expirationNotifications: preferences.expirationNotifications,
  expirationNotificationFrequency: preferences.expirationNotificationFrequency,
  expirationDaysThreshold: preferences.expirationDaysThreshold,
  lowStockAlerts: preferences.lowStockAlerts,
  pantryChanges: preferences.pantryChanges,
  shoppingListUpdates: preferences.shoppingListUpdates,
  collaborationInvites: preferences.collaborationInvites,
  homeInvites: preferences.homeInvites,
  sharedListUpdates: preferences.sharedListUpdates,
  recipeRecommendations: preferences.recipeRecommendations,
  mealPlanReminders: preferences.mealPlanReminders,
  cookingReminders: preferences.cookingReminders,
  weeklyDigest: preferences.weeklyDigest,
  monthlyReport: preferences.monthlyReport,
  quietHoursEnabled: preferences.quietHoursEnabled,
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
    useUserId() ?? null,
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
  emailEnabled: true,
  pushEnabled: true,
});

const EXPIRATION_KEYS = keysOf<ExpirationInput>({
  expirationNotifications: true,
  expirationNotificationFrequency: true,
  expirationDaysThreshold: true,
});

const FEATURES_KEYS = keysOf<FeaturesInput>({
  lowStockAlerts: true,
  pantryChanges: true,
  shoppingListUpdates: true,
  collaborationInvites: true,
  homeInvites: true,
  sharedListUpdates: true,
  recipeRecommendations: true,
  mealPlanReminders: true,
  cookingReminders: true,
  weeklyDigest: true,
  monthlyReport: true,
});

const QUIET_HOURS_KEYS = keysOf<QuietHoursInput>({
  quietHoursEnabled: true,
  quietHoursStart: true,
  quietHoursEnd: true,
  quietHoursTimezone: true,
});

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

/** A settings key with no home in the input schema makes the call site fail to compile. */
function toNestedInput(
  flat: FlatPreferencesInput & {
    [K in Exclude<keyof NotificationSettings, FlatPreferenceKey>]?: never;
  },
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
  const settled = await sendLocalWrite(
    cache,
    updateNotificationPreferencesWrite,
    { input: toNestedInput(updates) },
    mutate,
    {
      fallback: t('notifications.updateFailed'),
      // The screen alerts off the returned boolean; the timezone sync logs.
      present: 'none',
    },
    { userId, fields: { ...updates } },
  );
  return settled.status !== 'failed';
}

/** Saves a change to the account's notification settings, local-first. */
export function useSaveNotificationSettings() {
  const client = useApolloClient();
  const userId = useUser()?.id;
  const [mutate] = useMutation(UpdateNotificationPreferencesDocument, {
    context: { localFirst: true },
  });
  return (updates: Partial<NotificationSettings>) =>
    saveSettings(client.cache, userId, updates, mutate);
}
