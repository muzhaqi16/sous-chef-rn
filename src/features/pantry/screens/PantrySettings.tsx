import React, { useState } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { yupResolver } from '@hookform/resolvers/yup';
import { View } from 'react-native';
import { alertService } from '#services/alertService';
import { useTranslation } from '#i18n';
import { BaseInput } from '#components/molecules/BaseInput/BaseInput';
import { BaseSwitch } from '#components/atoms/BaseSwitch';
import { StyleSheet } from 'react-native-unistyles';
import { commonStyles } from '#styles/commonStyles';
import { Loading } from '#components/molecules/Loading';
import { InfoRow } from '#components/atoms/InfoRow';
import { usePantrySettings } from '#features/pantry/hooks/usePantrySettings';
import { useSelectedHomeId, useSetSelectedPantryId } from '#store/useAppStore';
import { useAppNavigation } from '#hooks/navigation/useAppNavigation';
import type { StaticScreenProps } from '@react-navigation/native';
import { executeWithLoadingState } from '#utils/finallyHelpers';
import { usePantryPermissions } from '#features/pantry/hooks/usePantryPermissions';
import { Text } from '#components/atoms/Text';
import { SubScreen } from '#components/templates/SubScreen';
import { SectionHeader } from '#components/atoms/SectionHeader';
import { DangerZone } from '#components/organisms/DangerZone';
import { destructiveConfirm } from '#services/destructiveConfirm';
import { reportValidationErrors } from '#utils/validation/common';
import {
  EMPTY_PANTRY_SETTINGS,
  MAX_PANTRY_DESCRIPTION_LENGTH,
  pantrySettingsSchema,
  type PantrySettingsFormValues,
} from './pantrySettingsFormConfig';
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

  const selectedHomeId = useSelectedHomeId();
  const setSelectedPantryId = useSetSelectedPantryId();
  const permissions = usePantryPermissions();

  const [saving, setSaving] = useState(false);

  const {
    pantry,
    pantryItemCount,
    loadingPantry,
    setDefault,
    createPantry,
    savePantry,
    deletePantry,
  } = usePantrySettings({ pantryId, homeId: selectedHomeId });

  const readValues: PantrySettingsFormValues | undefined = pantry
    ? {
        name: pantry.name,
        description: pantry.description ?? '',
        isDefault: pantry.isDefault,
      }
    : undefined;
  const { control, handleSubmit, setValue } = useForm<PantrySettingsFormValues>(
    {
      resolver: yupResolver(pantrySettingsSchema),
      // `values` lands in an effect after the first render, so a pantry cached
      // at mount seeds the defaults too.
      defaultValues: readValues ?? EMPTY_PANTRY_SETTINGS,
      // The pantry as read, whenever it changes; a field the user has touched
      // keeps what they typed.
      values: readValues,
      resetOptions: { keepDirtyValues: true },
      mode: 'onTouched',
    },
  );
  const [name, description] = useWatch({
    control,
    name: ['name', 'description'],
  });

  const handleToggleDefault = async (newValue: boolean) => {
    setValue('isDefault', newValue, { shouldDirty: true });
    if (!pantryId) return;
    // Put the switch back when the flag did not stick.
    if (!(await setDefault(pantryId))) setValue('isDefault', !newValue);
  };

  // Save writes the name and description; the default flag saves on its own.
  const hasChanges = pantryId
    ? name.trim() !== pantry?.name ||
      description.trim() !== (pantry.description ?? '')
    : undefined;

  const onValid = (values: PantrySettingsFormValues) => {
    if (!selectedHomeId) {
      alertService.alert(t('labels.error'), t('errors.noHomeSelected'));
      return;
    }

    void executeWithLoadingState(
      async () => {
        if (!pantryId) {
          const outcome = await createPantry({
            homeId: selectedHomeId,
            name: values.name,
            description:
              values.description || t('pantrySettings.userCreatedDescription'),
            isDefault: values.isDefault,
            tags: ['user-created'],
          });
          if (outcome.status === 'rejected') return;
          // Online echoes the same id, queued replays keyed by it — select and
          // leave either way.
          setSelectedPantryId(outcome.id);
          goBack();
        } else {
          await savePantry(pantryId, {
            name: values.name,
            description: values.description,
          });
        }
      },
      setSaving,
      () => {
        alertService.alert(
          t('labels.error'),
          pantryId
            ? t('errors.saveSettingsFailed')
            : t('errors.createPantryFailed'),
        );
      },
    );
  };

  const handleDelete = () => {
    if (!pantryId) return;

    alertService.alert(
      pantry?.name
        ? t('labels.deleteNamed', { name: pantry.name })
        : t('labels.deletePantry'),
      t('pantrySettings.deleteConfirmMessage'),
      destructiveConfirm(t('labels.delete'), () => {
        void deletePantry(pantryId).then(outcome => {
          if (outcome.status === 'rejected') return;
          setSelectedPantryId(null);
          goBack();
        });
      }),
    );
  };

  // `loading && !pantry` — a cached copy renders instead of blanking the screen.
  if (pantryId && loadingPantry && !pantry) {
    return (
      <SubScreen title={t('loading.loading')} scroll="none">
        <Loading message={t('pantrySettings.loadingData')} />
      </SubScreen>
    );
  }

  // The API asks the right to edit for each field here, the default included.
  const readOnly = !!pantryId && !permissions.canEditItems;

  return (
    <SubScreen
      title={
        !pantryId ? t('pantrySettings.createTitle') : t('pantrySettings.title')
      }
      actions={
        (!pantryId ? permissions.canCreatePantry : permissions.canEditItems)
          ? [
              {
                label: saving
                  ? t('labels.saving')
                  : !pantryId
                  ? t('labels.create')
                  : t('labels.save'),
                onPress: () => {
                  void handleSubmit(onValid, reportValidationErrors)();
                },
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
                  onValueChange={handleToggleDefault}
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
            permissions.canDeletePantry
              ? undefined
              : t('pantrySettings.deleteNeedsOwner')
          }
          onPress={handleDelete}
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
