import { useUser } from '#store/useAppStore';
import { useApolloClient, useMutation } from '@apollo/client/react';
import { UpdateNotificationPreferencesDocument } from '#operations/user/user.generated';
import { useAccount } from '#hooks/settings/useAccount';
import {
  ExpirationFrequency,
  type UpdateNotificationPreferencesInput,
} from '#graphql/generated/schemaTypes';
import type { ApolloCache } from '@apollo/client';
import type { LocalWriteSend } from '#apollo/pendingWrites/pendingWrites';
import { sendLocalWrite } from '#apollo/pendingWrites/useLocalWrite';
import { computeIsQuietTime } from '#features/notifications/utils/quietHours';
import { t } from '#i18n';
import { updateNotificationPreferencesWrite } from '#apollo/pendingWrites/sharedWrites';

export interface NotificationSettings {
  // Core toggles
  emailEnabled: boolean;
  pushEnabled: boolean;

  // Pantry notifications
  expirationNotifications: boolean;
  expirationNotificationFrequency: ExpirationFrequency;
  expirationDaysThreshold: number;
  lowStockAlerts: boolean;
  pantryChanges: boolean;

  // Shopping list and collaboration
  shoppingListUpdates: boolean;
  collaborationInvites: boolean;
  homeInvites: boolean;
  sharedListUpdates: boolean;

  // Recipe and meal planning
  recipeRecommendations: boolean;
  mealPlanReminders: boolean;
  cookingReminders: boolean;

  // Digests and reports
  weeklyDigest: boolean;
  monthlyReport: boolean;

  // Quiet hours
  quietHoursEnabled: boolean;
  quietHoursStart: string | null;
  quietHoursEnd: string | null;
  quietHoursTimezone: string | null;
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

/**
 * Module scope so the timezone effect's dependency never re-arms it. True when
 * the change counts as saved (queued included).
 */
export async function applySettingsUpdate({
  cache,
  userId,
  updates,
  mutate,
}: {
  cache: ApolloCache;
  userId: string | undefined;
  updates: Partial<NotificationSettings>;
  mutate: (
    write: LocalWriteSend<{ input: UpdateNotificationPreferencesInput }>,
  ) => Promise<{ data?: unknown; error?: unknown }>;
}): Promise<boolean> {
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

export const useNotificationSettings = () => {
  const user = useUser();
  const client = useApolloClient();
  const skipped = !user?.id;
  const { account, loading, refetch } = useAccount();
  const preferences = account?.notificationPreferences;

  const [updatePreferences] = useMutation(
    UpdateNotificationPreferencesDocument,
    { context: { localFirst: true } },
  );

  // PERFORMANCE: Memoize settings object to prevent recreating on every render
  const settings = (() => {
    return {
      // Core toggles
      emailEnabled: preferences?.emailEnabled ?? true,
      pushEnabled: preferences?.pushEnabled ?? false,

      // Pantry notifications
      expirationNotifications: preferences?.expirationNotifications ?? true,
      expirationNotificationFrequency:
        preferences?.expirationNotificationFrequency ??
        ExpirationFrequency.DailyMorning,
      expirationDaysThreshold: preferences?.expirationDaysThreshold ?? 3,
      lowStockAlerts: preferences?.lowStockAlerts ?? true,
      pantryChanges: preferences?.pantryChanges ?? true,

      // Shopping list and collaboration
      shoppingListUpdates: preferences?.shoppingListUpdates ?? true,
      collaborationInvites: preferences?.collaborationInvites ?? true,
      homeInvites: preferences?.homeInvites ?? true,
      sharedListUpdates: preferences?.sharedListUpdates ?? true,

      // Recipe and meal planning
      recipeRecommendations: preferences?.recipeRecommendations ?? true,
      mealPlanReminders: preferences?.mealPlanReminders ?? true,
      cookingReminders: preferences?.cookingReminders ?? true,

      // Digests and reports
      weeklyDigest: preferences?.weeklyDigest ?? false,
      monthlyReport: preferences?.monthlyReport ?? false,

      // Quiet hours
      quietHoursEnabled: preferences?.quietHoursEnabled ?? false,
      quietHoursStart: preferences?.quietHoursStart ?? '22:00',
      quietHoursEnd: preferences?.quietHoursEnd ?? '08:00',
      quietHoursTimezone: preferences?.quietHoursTimezone ?? null,
    };
  })();

  const updateMultipleSettings = async (
    updates: Partial<NotificationSettings>,
  ) =>
    applySettingsUpdate({
      cache: client.cache,
      userId: user?.id,
      updates,
      mutate: updatePreferences,
    });

  /** Single-key convenience over {@link updateMultipleSettings}. */
  const updateNotificationSetting = async (
    key: keyof NotificationSettings,
    value: boolean | string | number | ExpirationFrequency,
  ) =>
    updateMultipleSettings({
      [key]: value,
    });

  const resetToDefaults = async () => {
    // The API's defaults for a new account (`notificationPreferencesDefaults`).
    const defaultSettings: Partial<NotificationSettings> = {
      emailEnabled: false,
      pushEnabled: false,
      expirationNotifications: false,
      expirationNotificationFrequency: ExpirationFrequency.DailyMorning,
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

    return updateMultipleSettings(defaultSettings);
  };

  // Evaluated in the user's configured IANA timezone (not the device's) so
  // client suppression matches the server's. See computeIsQuietTime.
  const isQuietTime = (): boolean => computeIsQuietTime(settings);

  return {
    settings,
    loading,
    // `settings` always has a value (defaults fill it), so it cannot say
    // whether the device holds the account.
    hasPreferences: !!preferences,
    skipped,
    refetch,
    updateNotificationSetting,
    updateMultipleSettings,
    resetToDefaults,
    isQuietTime,
  };
};
