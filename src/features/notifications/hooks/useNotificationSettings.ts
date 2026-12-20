import { useAccountUser } from '#store/useAppStore';
import {
  NEW_ACCOUNT_SETTINGS,
  type NotificationSettings,
} from '#features/notifications/domain/notificationSettings';
import {
  useAccountNotificationSettings,
  useSaveNotificationSettings,
} from '#features/notifications/offline/notificationSettingsData';
import { computeIsQuietTime } from '#features/notifications/utils/quietHours';

export const useNotificationSettings = () => {
  const skipped = !useAccountUser()?.id;
  const { settings, held, loading, refetch } = useAccountNotificationSettings();
  const save = useSaveNotificationSettings();

  /** True when the change counts as saved (queued included). */
  const updateMultipleSettings = (updates: Partial<NotificationSettings>) =>
    save(updates);

  /** Single-key convenience over {@link updateMultipleSettings}. */
  const updateNotificationSetting = (
    key: keyof NotificationSettings,
    value: NotificationSettings[keyof NotificationSettings],
  ) => save({ [key]: value });

  const resetToDefaults = () => save(NEW_ACCOUNT_SETTINGS);

  // Evaluated in the user's configured IANA timezone (not the device's) so
  // client suppression matches the server's. See computeIsQuietTime.
  const isQuietTime = (): boolean => computeIsQuietTime(settings);

  return {
    settings,
    loading,
    // `settings` always has a value (defaults fill it), so it cannot say
    // whether the device holds the account.
    hasPreferences: held,
    skipped,
    refetch,
    updateNotificationSetting,
    updateMultipleSettings,
    resetToDefaults,
    isQuietTime,
  };
};
