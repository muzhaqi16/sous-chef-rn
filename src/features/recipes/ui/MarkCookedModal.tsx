import React from 'react';
import { Controller, useForm } from 'react-hook-form';
import { yupResolver } from '@hookform/resolvers/yup';
import { SheetHeader } from '#components/templates/SheetHeader';
import { View } from 'react-native';
import { useTranslation } from '#i18n';
import { StyleSheet } from 'react-native-unistyles';
import { BaseSwitch } from '#components/atoms/BaseSwitch';
import { FractionInput } from '#components/molecules/FractionInput';
import { FormInput } from '#components/atoms/FormInput';
import { recipesTestIDs } from '#features/recipes/testIDs';
import { reportValidationErrors } from '#utils/validation/common';
import { Text } from '#components/atoms/Text';
import { Sheet } from '#components/templates/Sheet';
import { SheetHeaderSlot } from '#components/templates/SheetHeaderSlot';
import { useOpening } from '#hooks/ui/useOpening';
import {
  cookedServings,
  plannedMealCookedSchema,
  type MarkCookedFormValues,
} from './markCookedFormConfig';
import { useSheetUnsavedInput } from '#components/templates/SheetCloseGuard';

interface MarkCookedModalProps {
  visible: boolean;
  recipeName: string;
  defaultServings: number;
  onClose: () => void;
  onConfirm: (input: {
    servings: number;
    shouldDeductFromPantry: boolean;
    notes?: string;
  }) => void;
}

type MarkCookedFormProps = Omit<MarkCookedModalProps, 'visible'>;

/** One opening, on the planned servings with the pantry deducted. */
const MarkCookedForm: React.FC<MarkCookedFormProps> = ({
  recipeName,
  defaultServings,
  onClose,
  onConfirm,
}) => {
  const { t } = useTranslation('recipes');

  const {
    control,
    handleSubmit,
    formState: { isSubmitting, isDirty },
  } = useForm<MarkCookedFormValues>({
    resolver: yupResolver(plannedMealCookedSchema),
    defaultValues: {
      servings: String(defaultServings),
      shouldDeductFromPantry: true,
      notes: '',
    },
    mode: 'onTouched',
  });
  useSheetUnsavedInput(isDirty);

  const onValid = (values: MarkCookedFormValues) => {
    onConfirm({
      servings: cookedServings(values, defaultServings),
      shouldDeductFromPantry: values.shouldDeductFromPantry,
      notes: values.notes || undefined,
    });
    onClose();
  };

  return (
    <>
      <SheetHeaderSlot>
        <SheetHeader
          title={t('markCookedModal.markCooked')}
          onClose={onClose}
          confirm={{
            onPress: () => {
              void handleSubmit(onValid, reportValidationErrors)();
            },
            accessibilityLabel: t('markCookedModal.markCooked'),
            loading: isSubmitting,
            testID: recipesTestIDs.cookConfirm,
          }}
        />
      </SheetHeaderSlot>

      {/* Recipe Info */}
      <View style={styles.recipeInfo}>
        <Text role="bodyStrong" numberOfLines={2}>
          {recipeName}
        </Text>
      </View>

      {/* Servings Input */}
      <Controller
        control={control}
        name="servings"
        render={({ field, fieldState }) => (
          <FractionInput
            ref={field.ref}
            label={t('markCookedModal.servingsMade')}
            value={field.value}
            onChangeText={field.onChange}
            placeholder={t('markCookedModal.servingsPlaceholderPrefix', {
              count: defaultServings || 1,
            })}
            error={fieldState.error?.message}
            testID={recipesTestIDs.cookServings}
          />
        )}
      />

      <View style={styles.toggleSection}>
        <View style={styles.toggleInfo}>
          <Text role="bodyStrong">{t('markCookedModal.deductFromPantry')}</Text>
          <Text
            role="caption"
            tone="secondary"
            style={styles.toggleDescription}
          >
            {t('markCookedModal.deductFromPantryDesc')}
          </Text>
        </View>
        <Controller
          control={control}
          name="shouldDeductFromPantry"
          render={({ field }) => (
            <BaseSwitch
              accessibilityLabel={t('markCookedModal.deductFromPantry')}
              value={field.value}
              onValueChange={field.onChange}
            />
          )}
        />
      </View>

      {/* Notes (Optional) */}
      <Controller
        control={control}
        name="notes"
        render={({ field }) => (
          <FormInput
            ref={field.ref}
            label={t('labels.notesOptional')}
            value={field.value}
            onChangeText={field.onChange}
            onBlur={field.onBlur}
            placeholder={t('markCookedModal.notesPlaceholder')}
            multiline
            numberOfLines={2}
          />
        )}
      />
    </>
  );
};

/**
 * Completing a planned recipe meal where the cook sheet is off: its servings,
 * and whether the server deducts what the recipe uses.
 */
export const MarkCookedModal: React.FC<MarkCookedModalProps> = ({
  visible,
  ...form
}) => {
  const opening = useOpening(visible);

  return (
    <Sheet
      mode="form"
      headerFromContent
      visible={visible}
      onDismiss={form.onClose}
      contentContainerStyle={styles.contentContainer}
      style={styles.scrollView}
    >
      {opening ? <MarkCookedForm key={opening.id} {...form} /> : null}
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
  recipeInfo: {
    paddingVertical: theme.spacing.sm,
    paddingHorizontal: theme.spacing.base,
    backgroundColor: theme.colors.surfaceVariant,
    borderRadius: theme.radii.md,
    borderCurve: 'continuous',
  },
  toggleSection: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: theme.spacing.md,
  },
  toggleInfo: {
    flex: 1,
    marginRight: theme.spacing.md,
  },
  toggleDescription: {
    marginTop: theme.spacing.xs,
  },
}));
