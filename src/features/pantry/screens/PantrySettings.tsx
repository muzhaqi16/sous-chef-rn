import React from 'react';
import { Controller } from 'react-hook-form';
import { View } from 'react-native';
import { useTranslation } from '#i18n';
import { BaseInput } from '#components/molecules/BaseInput/BaseInput';
import { BaseSwitch } from '#components/atoms/BaseSwitch';
import { StyleSheet } from 'react-native-unistyles';
import { commonStyles } from '#styles/commonStyles';
import { Loading } from '#components/molecules/Loading';
import { InfoRow } from '#components/atoms/InfoRow';
import { usePantrySettingsForm } from '#features/pantry/hooks/usePantrySettingsForm';
import { useAppNavigation } from '#hooks/navigation/useAppNavigation';
import type { StaticScreenProps } from '@react-navigation/native';
import { Text } from '#components/atoms/Text';
import { SubScreen } from '#components/templates/SubScreen';
import { SectionHeader } from '#components/atoms/SectionHeader';
import { DangerZone } from '#components/organisms/DangerZone';
import { MAX_PANTRY_DESCRIPTION_LENGTH } from '#features/pantry/utils/pantrySettingsFormConfig';
import { HeldDataGate } from '#components/templates/HeldDataGate';

const PantrySettingsContent: React.FC<
  StaticScreenProps<
    | {
        pantryId?: string;
      }
    | undefined
  >
> = ({ route }) => {
  const { t } = useTranslation('pantry');
  const { goBack } = useAppNavigation();
  const pantryId = route.params?.pantryId;

  const {
    control,
    pantry,
    pantryItemCount,
    isLoading,
    saving,
    hasChanges,
    canSave,
    readOnly,
    canDelete,
    toggleDefault,
    save,
    askDelete,
  } = usePantrySettingsForm({ pantryId, onLeave: goBack });

  if (isLoading) {
    return (
      <SubScreen title={t('loading.loading')} scroll="none">
        <Loading message={t('pantrySettings.loadingData')} />
      </SubScreen>
    );
  }

  return (
    <SubScreen
      title={
        !pantryId ? t('pantrySettings.createTitle') : t('pantrySettings.title')
      }
      actions={
        canSave
          ? [
              {
                label: saving
                  ? t('labels.saving')
                  : !pantryId
                  ? t('labels.create')
                  : t('labels.save'),
                onPress: save,
                variant: 'primary',
                hasChanges,
                disabled: saving,
              },
            ]
          : undefined
      }
    >
      {readOnly ? (
        <View>
          <SectionHeader variant="overline">
            {t('labels.general')}
          </SectionHeader>
          <InfoRow label={t('labels.pantryName')} value={pantry?.name} />
          {pantry?.description ? (
            <InfoRow
              label={t('labels.description')}
              value={pantry.description}
            />
          ) : null}
          <InfoRow
            label={t('pantrySettings.defaultPantry')}
            value={pantry?.isDefault ? t('labels.yes') : t('labels.no')}
          />
          <Text role="caption" tone="secondary" style={styles.readOnlyNote}>
            {t('pantrySettings.readOnlyNote')}
          </Text>
        </View>
      ) : (
        <View style={styles.section}>
          <SectionHeader variant="overline">
            {t('labels.general')}
          </SectionHeader>

          <Controller
            control={control}
            name="name"
            render={({ field, fieldState }) => (
              <BaseInput
                ref={field.ref}
                label={t('labels.pantryName')}
                value={field.value}
                onChangeText={field.onChange}
                onBlur={field.onBlur}
                errorMessage={fieldState.error?.message}
                placeholder={t('pantrySettings.namePlaceholder')}
              />
            )}
          />

          <Controller
            control={control}
            name="description"
            render={({ field }) => (
              <BaseInput
                ref={field.ref}
                label={t('storageLocationForm.descriptionLabel')}
                value={field.value}
                onChangeText={field.onChange}
                onBlur={field.onBlur}
                placeholder={t('pantrySettings.descriptionPlaceholder')}
                maxLength={MAX_PANTRY_DESCRIPTION_LENGTH}
                multiline
                numberOfLines={3}
              />
            )}
          />

          <View style={commonStyles.settingsRow}>
            <View style={commonStyles.settingsRowInfo}>
              <Text role="bodyStrong">{t('pantrySettings.defaultPantry')}</Text>
              <Text role="caption" style={commonStyles.settingsRowDescription}>
                {t('pantrySettings.defaultPantryDesc')}
              </Text>
            </View>
            <Controller
              control={control}
              name="isDefault"
              render={({ field }) => (
                <BaseSwitch
                  accessibilityLabel={t('pantrySettings.defaultPantry')}
                  value={field.value}
                  onValueChange={toggleDefault}
                />
              )}
            />
          </View>
        </View>
      )}

      {!!pantryId && !!pantry && (
        <View style={styles.section}>
          <SectionHeader variant="overline">
            {t('labels.information')}
          </SectionHeader>

          <InfoRow
            label={t('pantrySettings.itemsInPantry')}
            value={t('labels.itemCount', {
              count: pantryItemCount,
            })}
          />
        </View>
      )}

      {pantryId ? (
        <DangerZone
          heading="overline"
          description={t('pantrySettings.deleteWarning')}
          actionLabel={t('labels.deletePantry')}
          disabledReason={
            canDelete ? undefined : t('pantrySettings.deleteNeedsOwner')
          }
          onPress={askDelete}
        />
      ) : null}
    </SubScreen>
  );
};

const styles = StyleSheet.create(theme => ({
  section: {
    gap: theme.layout.stackGap,
  },
  readOnlyNote: {
    marginTop: theme.spacing.sm,
  },
}));

export const PantrySettings: typeof PantrySettingsContent = props => {
  const { t } = useTranslation('pantry');
  const { goBack } = useAppNavigation();
  const title = props.route.params?.pantryId
    ? t('pantrySettings.title')
    : t('pantrySettings.createTitle');
  return (
    <HeldDataGate header={{ title, back: goBack }}>
      <PantrySettingsContent {...props} />
    </HeldDataGate>
  );
};
