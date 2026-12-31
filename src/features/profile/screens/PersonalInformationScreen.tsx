import React from 'react';
import { useTranslation } from '#i18n';
import { SettingsSection } from '#components/organisms/SettingsSection';
import type { SettingItem } from '#components/organisms/SettingRow';
import { SubScreen } from '#components/templates/SubScreen';
import { useProfileFields } from '#features/profile/hooks/useProfileFields';
import { useUsesWithoutAccount } from '#store/useAppStore';
import {
  PERSONAL_INFO_CONFIG,
  settingSectionsFor,
  type PersonalInfoItemConfig,
  type SettingOptionConfig,
} from './settingsConfig';
import { getValidationSchemaForField } from '#features/profile/utils/profileFieldFormConfig';
import { usePullToRefresh } from '#hooks/app/usePullToRefresh';
import { DataStateView } from '#components/organisms/DataStateView';

export const PersonalInformationScreen: React.FC = () => {
  const { t } = useTranslation('profile');
  const { fieldOf, state, refetch } = useProfileFields();
  const withoutAccount = useUsesWithoutAccount();
  const refresh = usePullToRefresh(refetch);

  const translateOptions = (options?: SettingOptionConfig[]) =>
    options?.map(opt => ({ value: opt.value, label: t(opt.labelKey) }));

  const createSettingItem = (config: PersonalInfoItemConfig): SettingItem => {
    const base = {
      key: config.key,
      label: t(config.labelKey),
      subtitle: config.subtitleKey ? t(config.subtitleKey) : undefined,
    };
    const { value, onSave } = fieldOf(config.key);
    switch (config.type) {
      case 'text':
        return {
          ...base,
          type: 'text',
          value,
          placeholder: config.placeholderKey
            ? t(config.placeholderKey)
            : undefined,
          validationSchema: getValidationSchemaForField(config.key),
          multiline: config.multiline,
          keyboardType: config.keyboardType,
          onSave,
        };
      case 'modal':
        return {
          ...base,
          type: 'modal',
          value,
          options: translateOptions(config.options),
          onSave,
        };
      case 'info':
        return { ...base, type: 'info', value };
    }
  };

  const sections = settingSectionsFor(PERSONAL_INFO_CONFIG, withoutAccount).map(
    section => ({
      title: section.titleKey ? t(section.titleKey) : '',
      items: section.items.map(createSettingItem),
    }),
  );

  if (state !== 'ready') {
    return (
      <SubScreen title={t('labels.personalInformation')} scroll="none">
        <DataStateView
          state={state}
          onRetry={() => {
            // A failed retry lands in the query's `error`, which this view renders.
            refetch().catch(() => {});
          }}
        />
      </SubScreen>
    );
  }

  return (
    <SubScreen title={t('labels.personalInformation')} refresh={refresh}>
      {sections.map((section, index) => (
        <SettingsSection
          key={`section-${index}`}
          title={section.title}
          items={section.items}
        />
      ))}
    </SubScreen>
  );
};

export default PersonalInformationScreen;
