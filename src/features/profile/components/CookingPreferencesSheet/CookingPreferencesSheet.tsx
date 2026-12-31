import React, { useState } from 'react';
import { StyleSheet } from 'react-native-unistyles';
import { Controller, useForm } from 'react-hook-form';
import { yupResolver } from '@hookform/resolvers/yup';
import { useTranslation } from '#i18n';
import { alertService } from '#services/alertService';
import { Sheet } from '#components/templates/Sheet';
import { SheetHeader } from '#components/templates/SheetHeader';
import { SheetHeaderSlot } from '#components/templates/SheetHeaderSlot';
import { FormInput } from '#components/atoms/FormInput';
import { useOpening } from '#hooks/ui/useOpening';
import { parseFractionalInput } from '#utils/fractionUtils';
import { reportValidationErrors } from '#utils/validation/common';
import { useSheetUnsavedInput } from '#components/templates/SheetCloseGuard';
import {
  cookingPreferencesSchema,
  type CookingPreferencesFormValues,
} from '#features/profile/utils/cookingPreferencesFormConfig';

interface CookingPreferencesSheetProps {
  visible: boolean;
  onClose: () => void;
  /** An emptied limit arrives as null, which clears it. */
  onSave: (values: { maxCookTimeMinutes?: number | null }) => Promise<boolean>;
  initialValues?: { maxCookTimeMinutes?: number | null };
}

type CookingPreferencesFormProps = Omit<
  CookingPreferencesSheetProps,
  'visible'
>;

const CookingPreferencesForm: React.FC<CookingPreferencesFormProps> = ({
  onClose,
  onSave,
  initialValues,
}) => {
  const { t } = useTranslation('profile');
  const [saving, setSaving] = useState(false);
  const stored = initialValues?.maxCookTimeMinutes;
  const {
    control,
    handleSubmit,
    formState: { isDirty },
  } = useForm<CookingPreferencesFormValues>({
    resolver: yupResolver(cookingPreferencesSchema),
    defaultValues: { cookTime: stored?.toString() ?? '' },
  });
  useSheetUnsavedInput(isDirty);

  const save = handleSubmit(async ({ cookTime }) => {
    const updates: { maxCookTimeMinutes?: number | null } = {};
    const minutes = parseFractionalInput(cookTime);
    // Left blank sends nothing; emptied from a stored limit, it clears it.
    if (minutes !== null || stored != null)
      updates.maxCookTimeMinutes = minutes;

    setSaving(true);
    const success = await onSave(updates);
    setSaving(false);

    if (!success) {
      alertService.alert(
        t('labels.error'),
        t('cookingPreferences.updateFailed'),
      );
    }
  }, reportValidationErrors);

  return (
    <>
      <SheetHeaderSlot>
        <SheetHeader
          title={t('labels.cookingPreferences')}
          onClose={onClose}
          confirm={{
            onPress: () => {
              void save();
            },
            loading: saving,
          }}
        />
      </SheetHeaderSlot>
      <Controller
        control={control}
        name="cookTime"
        render={({ field, fieldState }) => (
          <FormInput
            ref={field.ref}
            label={t('cookingPreferences.maxCookTime')}
            value={field.value}
            onChangeText={field.onChange}
            onBlur={field.onBlur}
            error={fieldState.error?.message}
            keyboardType="number-pad"
            placeholder={t('cookingPreferences.cookTimePlaceholder')}
          />
        )}
      />
    </>
  );
};

/** The longest cooking time the user wants, which Recipes' search filters by. */
export const CookingPreferencesSheet: React.FC<
  CookingPreferencesSheetProps
> = ({ visible, ...form }) => {
  const opening = useOpening(visible, form.initialValues);

  return (
    <Sheet
      mode="form"
      headerFromContent
      visible={visible}
      onDismiss={form.onClose}
      style={styles.scrollView}
      contentContainerStyle={styles.contentContainer}
    >
      {opening ? (
        <CookingPreferencesForm
          key={opening.id}
          {...form}
          initialValues={opening.payload}
        />
      ) : null}
    </Sheet>
  );
};

const styles = StyleSheet.create(theme => ({
  scrollView: {
    flex: 1,
  },
  contentContainer: {
    paddingVertical: theme.spacing.md,
  },
}));
