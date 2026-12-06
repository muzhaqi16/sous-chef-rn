import { useMirroredSettings } from '#store/useAppStore';
import { useAccount } from '#hooks/settings/useAccount';
import { AppTheme, UnitSystem } from '#graphql/generated/schemaTypes';
import { MIRRORED_SETTINGS, type SettingValues } from '#domain/serverSettings';
import { useUpdateSettings } from '#hooks/settings/useUpdateSettings';
import { useTranslation } from '#i18n';

/** The screen's settings; language and the zone each have their own owner. */
export type AppSettings = Omit<SettingValues, 'language' | 'timezone'>;

/** What a user with no settings row reads: the server's defaults. */
const DEFAULT_SETTINGS: AppSettings = {
  theme: AppTheme.System,
  compactMode: false,
  preferredUnitSystem: UnitSystem.System,
  ...MIRRORED_SETTINGS,
};

export const useAppSettings = () => {
  const { t } = useTranslation();
  const { account, loading, refetch } = useAccount();
  const { updateSettings } = useUpdateSettings();

  const settings = account?.settings;
  const mirrored = useMirroredSettings();

  // The account's row once held; before it, the store's mirror of it.
  const current: AppSettings = settings ?? { ...DEFAULT_SETTINGS, ...mirrored };

  /** Single-key convenience over {@link useUpdateSettings}. */
  const updateAppSetting = async <K extends keyof AppSettings>(
    key: K,
    value: AppSettings[K],
  ) => updateSettings({ [key]: value });

  const resetToDefaults = async () => {
    const defaultSettings: Partial<AppSettings> = {
      theme: AppTheme.System,
      compactMode: false,
      showTutorials: true,
      preferredUnitSystem: UnitSystem.System,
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
    refetch,
  };
};
