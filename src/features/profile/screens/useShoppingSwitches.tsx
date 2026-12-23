import React from 'react';
import { SettingSwitch } from '#components/molecules/SettingSwitch';
import { useFeatureFlag } from '#hooks/settings/useFeatureFlag';
import { useTranslation } from '#i18n';
import { profileTestIDs } from '#features/profile/testIDs';

interface ShoppingSwitchProps {
  value: boolean;
  onValueChange: (value: boolean) => void;
}

/** Store mode's switch, where the build offers store mode; else null. */
export function useStoreModeSwitch({
  value,
  onValueChange,
}: ShoppingSwitchProps): React.ReactElement | null {
  const offered = useFeatureFlag('storeMode');
  const { t } = useTranslation('profile');
  if (!offered) return null;
  return (
    <SettingSwitch
      testID={profileTestIDs.settingsStoreModeSwitch}
      title={t('settings.storeMode')}
      description={t('settings.storeModeDesc')}
      value={value}
      onValueChange={onValueChange}
    />
  );
}

/** Budget and prices' switch, where the build offers them; else null. */
export function useBudgetAndPricesSwitch({
  value,
  onValueChange,
}: ShoppingSwitchProps): React.ReactElement | null {
  const offered = useFeatureFlag('budgetAndPrices');
  const { t } = useTranslation('profile');
  if (!offered) return null;
  return (
    <SettingSwitch
      testID={profileTestIDs.settingsBudgetAndPricesSwitch}
      title={t('labels.budgetAndPrices')}
      description={t('settings.budgetAndPricesDesc')}
      value={value}
      onValueChange={onValueChange}
    />
  );
}
