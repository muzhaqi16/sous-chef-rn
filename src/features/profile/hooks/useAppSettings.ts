import { useMirroredSettings } from '#store/useAppStore';
import { useAccount, useUpdateSettings } from '#entities/account/accountData';
import { useReplayTips } from '#entities/account/tutorialProgressData';
import type { AccountSettings } from '#entities/account/domain/account';
import { useTranslation } from '#i18n';
import {
  MIRRORED_SETTINGS,
  UNMIRRORED_SETTING_DEFAULTS,
} from '#domain/serverSettings';

/**
 * The screen's settings; the currency and the zone have their own owners, and
 * the device's unit system is the device's.
 */
export type AppSettings = Omit<
  AccountSettings,
  | 'id'
  | 'preferredCurrency'
  | 'timezone'
  | 'deviceUnitSystem'
  | 'pantryItemOrder'
>;

/** What a user with no settings row reads: the server's defaults. */
const DEFAULT_SETTINGS: AppSettings = {
  ...UNMIRRORED_SETTING_DEFAULTS,
  ...MIRRORED_SETTINGS,
};

export const useAppSettings = () => {
  const { t } = useTranslation('profile');
  const { account, loading, refetch } = useAccount();
  const { updateSettings } = useUpdateSettings();

  const settings = account?.settings;
  const mirrored = useMirroredSettings();

  // The account's row once held; before it, the store's mirror of it.
  const current: AppSettings = settings ?? {
    ...DEFAULT_SETTINGS,
    ...mirrored,
  };

  /** Single-key convenience over {@link useUpdateSettings}. */
  const updateAppSetting = async <K extends keyof AppSettings>(
    key: K,
    value: AppSettings[K],
  ) => updateSettings({ [key]: value });

  const resetToDefaults = async () => {
    const defaultSettings: Partial<AppSettings> = {
      isTutorialsEnabled: MIRRORED_SETTINGS.isTutorialsEnabled,
      ...UNMIRRORED_SETTING_DEFAULTS,
    };

    return updateSettings(defaultSettings, t('errors.resetSettingsFailed'));
  };

  return {
    settings: current,
    loading,
    // `settings` is never empty (defaults fill every field), so it cannot
    // say whether the device holds the account.
    hasLoadedSettings: !!settings,
    updateAppSetting,
    resetToDefaults,
    /** Every tour and tip shows again, on every device signed in. */
    replayTips: useReplayTips(),
    refetch,
  };
};
