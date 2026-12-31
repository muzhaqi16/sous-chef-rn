import { useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { yupResolver } from '@hookform/resolvers/yup';
import { usePantryPermissions } from '#features/pantry/hooks/usePantryPermissions';
import { usePantrySettings } from '#features/pantry/hooks/usePantrySettings';
import {
  EMPTY_PANTRY_SETTINGS,
  pantrySettingsSchema,
  type PantrySettingsFormValues,
} from '#features/pantry/utils/pantrySettingsFormConfig';
import { useTranslation } from '#i18n';
import { alertService } from '#services/alertService';
import { destructiveConfirm } from '#services/destructiveConfirm';
import { useSelectedHomeId, useSetSelectedPantryId } from '#store/useAppStore';
import { executeWithLoadingState } from '#utils/finallyHelpers';
import { reportValidationErrors } from '#utils/validation/common';

interface PantrySettingsFormOptions {
  /** Absent for a new pantry. */
  pantryId: string | undefined;
  /** The pantry was made or deleted. */
  onLeave: () => void;
}

/** A pantry's settings, or a new pantry's, and what the person may do to it. */
export function usePantrySettingsForm({
  pantryId,
  onLeave,
}: PantrySettingsFormOptions) {
  const { t } = useTranslation('pantry');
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
    },
  );
  const [name, description] = useWatch({
    control,
    name: ['name', 'description'],
  });

  const toggleDefault = async (newValue: boolean) => {
    setValue('isDefault', newValue, { shouldDirty: true });
    if (!pantryId) return;
    // Put the switch back when the flag did not stick.
    if (!(await setDefault(pantryId))) setValue('isDefault', !newValue);
  };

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
          onLeave();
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

  const askDelete = () => {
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
          onLeave();
        });
      }),
    );
  };

  const canSave = pantryId
    ? permissions.canEditItems
    : permissions.canCreatePantry;

  return {
    control,
    pantry,
    pantryItemCount,
    /** Nothing to show yet; a pantry held shows while it is read again. */
    isLoading: !!pantryId && loadingPantry && !pantry,
    saving,
    // Save writes the name and description; the default flag saves on its own.
    hasChanges: pantryId
      ? name.trim() !== pantry?.name ||
        description.trim() !== (pantry.description ?? '')
      : undefined,
    canSave,
    // The API asks the right to edit for each field here, the default included.
    readOnly: !!pantryId && !canSave,
    canDelete: permissions.canDeletePantry,
    toggleDefault,
    save: () => {
      void handleSubmit(onValid, reportValidationErrors)();
    },
    askDelete,
  };
}
