import React, { useState } from 'react';
import { useTranslation } from '#i18n';
import { alertService } from '#services/alertService';
import { toastService } from '#services/toastService';
import { SettingSwitch } from '#components/molecules/SettingSwitch';
import { SettingPressRow } from '#components/molecules/SettingPressRow';
import { SettingsSection } from '#components/organisms/SettingsSection';
import { SubScreen } from '#components/templates/SubScreen';
import {
  useAppSettings,
  type AppSettings,
} from '#features/profile/hooks/useAppSettings';
import type { UnitSystem } from '#entities/account/domain/account';
import { ModalPicker } from '#components/molecules/ModalPicker';
import {
  useHapticFeedbackOn,
  useShowNavigationLabels,
  useUsageDataConsent,
} from '#store/useAppStore';
import {
  recordUsageDataConsent,
  setNavigationLabelsShown,
} from '#store/accessors';
import { setHapticFeedbackOn } from '#store/preferenceAccessors';
import { telemetryConfig } from '#store/telemetryAccessors';
import { tutorialSession } from '#hooks/ui/tutorialSession';
import { useFeatureFlag } from '#hooks/settings/useFeatureFlag';
import { executeAsyncWithCleanup } from '#utils/finallyHelpers';
import { Telemetry } from '#services/telemetry';
import { useDataState } from '#hooks/app/useDataState';
import { DataStateView } from '#components/organisms/DataStateView';
import { profileTestIDs } from '#features/profile/testIDs';
import { useReceiptPhotoConsent } from '#features/receipts/hooks/useReceiptPhotoConsent';
import { destructiveConfirm } from '#services/destructiveConfirm';

export const AppSettingsScreen: React.FC = () => {
  const { t } = useTranslation();
  const [updating, setUpdating] = useState<string | null>(null);
  const [unitPickerVisible, setUnitPickerVisible] = useState(false);

  const {
    settings,
    loading,
    hasLoadedSettings,
    refetch,
    updateAppSetting,
    resetToDefaults,
    replayTips,
  } = useAppSettings();

  // `settings` always has a value (defaults are filled in), so availability has
  // to come from `hasLoadedSettings`.
  const dataState = useDataState({
    loading,
    hasResult: hasLoadedSettings,
    isEmpty: false,
  });

  const hapticFeedbackEnabled = useHapticFeedbackOn();
  const showNavigationLabels = useShowNavigationLabels();

  const storeModeOffered = useFeatureFlag('storeMode');
  const budgetAndPricesOffered = useFeatureFlag('budgetAndPrices');

  const receiptPhotos = useReceiptPhotoConsent();
  // The switch shows the account's answer, so one not recorded springs back.
  const handleReceiptPhotosChange = async (isGranted: boolean) => {
    const outcome = await receiptPhotos.answer(isGranted, 'settings');
    if (outcome === 'failed') toastService.error(t('settings.updateFailed'));
  };

  // Telemetry consent
  const userConsent = useUsageDataConsent();

  const handleConsentChange = (consent: boolean) => {
    recordUsageDataConsent(consent);
    // Immediately update running telemetry service to respect new consent
    Telemetry.updateConfig(telemetryConfig());
  };

  /**
   * No `loading` on the switches: `SettingSwitch` forwards it to `disabled`,
   * dropping taps for a frame, and the change is cached before it fires.
   * `updating` is kept for the reset row, a one-shot command.
   */
  const handleSettingChange = <K extends keyof AppSettings>(
    key: K,
    value: AppSettings[K],
  ) => {
    setUpdating(key);
    // No alert here: `updateAppSetting` is the single alerter for its own
    // failure, and a second one on `!success` stacks two dialogs.
    void executeAsyncWithCleanup(
      () => updateAppSetting(key, value),
      () => setUpdating(null),
    );
  };

  // This account only: others on the device keep their progress.
  const handleReplayTips = () => {
    if (!settings.isTutorialsEnabled)
      handleSettingChange('isTutorialsEnabled', true);
    tutorialSession.replay();
    replayTips();
    toastService.success(t('settings.replayTipsDone'));
  };

  const handleResetToDefaults = () => {
    alertService.alert(
      t('settings.resetToDefaults'),
      t('settings.resetConfirm'),
      destructiveConfirm(t('settings.resetSection'), () => {
        setUpdating('reset');
        void executeAsyncWithCleanup(
          async () => {
            const success = await resetToDefaults();
            // Only the success path speaks: `resetToDefaults` already
            // surfaces its own failure with `errors.resetSettingsFailed`.
            if (success) toastService.success(t('settings.resetSuccess'));
          },
          () => setUpdating(null),
        );
      }),
    );
  };

  // `ModalPicker`, NOT `@react-native-picker/picker`: on Android its dropdown is
  // an Activity-themed DIALOG that follows the OS `uiMode`, not the app's theme
  // (so do `Alert.alert` and the date pickers).
  const unitSystemOptions: { label: string; value: UnitSystem }[] = [
    { label: t('settings.unitMetric'), value: 'METRIC' },
    { label: t('settings.unitImperial'), value: 'IMPERIAL' },
    { label: t('settings.unitSystemDefault'), value: 'SYSTEM' },
  ];
  const selectedUnitLabel =
    unitSystemOptions.find(o => o.value === settings.preferredUnitSystem)
      ?.label ?? t('labels.select');

  // Inside the wrapper so the back button survives: the screen has to be
  // leavable while it waits.
  if (dataState !== 'ready') {
    return (
      <SubScreen
        title={t('labels.appSettings')}
        testID={profileTestIDs.settingsScreen}
        scroll="none"
      >
        <DataStateView
          state={dataState}
          onRetry={() => {
            // A failed retry lands in the query's `error`, which this view renders.
            refetch().catch(() => {});
          }}
          testID={profileTestIDs.settingsState}
        />
      </SubScreen>
    );
  }

  return (
    <SubScreen
      title={t('labels.appSettings')}
      testID={profileTestIDs.settingsScreen}
    >
      <SettingsSection title={t('settings.unitsSection')}>
        <SettingPressRow
          testID={profileTestIDs.settingsUnitSystemPicker}
          title={t('settings.preferredUnitSystem')}
          value={selectedUnitLabel}
          trailingIcon="chevron-forward"
          onPress={() => setUnitPickerVisible(true)}
        />
        <ModalPicker
          label={t('settings.preferredUnitSystem')}
          visible={unitPickerVisible}
          options={unitSystemOptions}
          selected={settings.preferredUnitSystem}
          onSelect={value => {
            handleSettingChange('preferredUnitSystem', value);
            setUnitPickerVisible(false);
          }}
          onCancel={() => setUnitPickerVisible(false)}
        />
      </SettingsSection>

      <SettingsSection title={t('settings.features')}>
        <SettingSwitch
          testID={profileTestIDs.settingsShowTutorialsSwitch}
          title={t('settings.showTutorials')}
          description={t('settings.showTutorialsDesc')}
          value={settings.isTutorialsEnabled}
          onValueChange={value =>
            handleSettingChange('isTutorialsEnabled', value)
          }
        />
        {/* Acts in place, so it promises no screen: a replay, not a chevron. */}
        <SettingPressRow
          testID={profileTestIDs.settingsReplayTips}
          title={t('settings.replayTips')}
          description={t('settings.replayTipsDesc')}
          trailingIcon="refresh"
          onPress={handleReplayTips}
        />
        <SettingSwitch
          testID={profileTestIDs.settingsReceiptPhotosSwitch}
          title={t('receipts.photoSetting.title')}
          description={t(
            receiptPhotos.canAnswer
              ? 'receipts.photoSetting.description'
              : 'errors.notAvailableOffline',
          )}
          value={receiptPhotos.consent === 'granted'}
          disabled={!receiptPhotos.canAnswer}
          onValueChange={value => {
            void handleReceiptPhotosChange(value);
          }}
        />
      </SettingsSection>

      <SettingsSection title={t('settings.experience')}>
        <SettingSwitch
          testID={profileTestIDs.settingsHapticFeedbackSwitch}
          title={t('settings.hapticFeedback')}
          description={t('settings.hapticFeedbackDesc')}
          value={hapticFeedbackEnabled}
          onValueChange={setHapticFeedbackOn}
        />
        <SettingSwitch
          testID={profileTestIDs.settingsNavigationLabelsSwitch}
          title={t('settings.navigationLabels')}
          description={t('settings.navigationLabelsDesc')}
          value={showNavigationLabels}
          onValueChange={setNavigationLabelsShown}
        />
        <SettingSwitch
          testID={profileTestIDs.settingsShowShoppingListImagesSwitch}
          title={t('settings.shoppingListImages')}
          description={t('settings.shoppingListImagesDesc')}
          value={settings.isShoppingListItemImagesEnabled}
          onValueChange={value =>
            handleSettingChange('isShoppingListItemImagesEnabled', value)
          }
        />
        <SettingSwitch
          testID={profileTestIDs.settingsShareUsageDataSwitch}
          title={t('settings.shareUsageData')}
          description={t('settings.shareUsageDataDesc')}
          value={userConsent ?? true}
          onValueChange={handleConsentChange}
        />
      </SettingsSection>

      {storeModeOffered || budgetAndPricesOffered ? (
        <SettingsSection title={t('labels.shopping')}>
          {storeModeOffered ? (
            <SettingSwitch
              testID={profileTestIDs.settingsStoreModeSwitch}
              title={t('settings.storeMode')}
              description={t('settings.storeModeDesc')}
              value={settings.isStoreModeEnabled}
              onValueChange={value =>
                handleSettingChange('isStoreModeEnabled', value)
              }
            />
          ) : null}
          {budgetAndPricesOffered ? (
            <SettingSwitch
              testID={profileTestIDs.settingsBudgetAndPricesSwitch}
              title={t('labels.budgetAndPrices')}
              description={t('settings.budgetAndPricesDesc')}
              value={settings.isBudgetAndPricesEnabled === true}
              onValueChange={value =>
                handleSettingChange('isBudgetAndPricesEnabled', value)
              }
            />
          ) : null}
        </SettingsSection>
      ) : null}

      <SettingsSection title={t('settings.resetSection')}>
        <SettingSwitch
          title={t('settings.resetToDefaults')}
          description={t('settings.resetToDefaultsDesc')}
          value={false}
          onValueChange={handleResetToDefaults}
          loading={updating === 'reset'}
        />
      </SettingsSection>
    </SubScreen>
  );
};

export default AppSettingsScreen;
