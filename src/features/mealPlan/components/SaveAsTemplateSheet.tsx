import React from 'react';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { Controller, useForm } from 'react-hook-form';
import { yupResolver } from '@hookform/resolvers/yup';
import { useTranslation } from '#i18n';
import {
  ChipScrollRow,
  type ChipOption,
} from '#components/molecules/ChipScrollRow';
import { FormInput } from '#components/atoms/FormInput';
import { FormTextArea } from '#components/atoms/FormTextArea';
import { Text } from '#components/atoms/Text';
import {
  TEMPLATE_CATEGORIES,
  type TemplateCategory,
} from '#entities/mealPlan/domain/mealPlan';
import type { TemplateFromPlanInput } from '#features/mealPlan/hooks/useMealTemplateActions';
import { TEMPLATE_CATEGORY_LABEL_KEYS } from '#features/mealPlan/utils/mealPlanEnumLabels';
import { Sheet } from '#components/templates/Sheet';
import { SheetHeader } from '#components/templates/SheetHeader';
import { SheetHeaderSlot } from '#components/templates/SheetHeaderSlot';
import { useOpening } from '#hooks/ui/useOpening';
import { reportValidationErrors } from '#utils/validation/common';
import { useSheetUnsavedInput } from '#components/templates/SheetCloseGuard';
import {
  saveAsTemplateSchema,
  templateCut,
  type SaveAsTemplateFormValues,
} from '#features/mealPlan/utils/saveAsTemplateFormConfig';

interface SaveAsTemplateSheetProps {
  visible: boolean;
  mealPlanId: string | null;
  mealPlanName?: string;
  homeName?: string | null;
  onClose: () => void;
  onSave: (input: TemplateFromPlanInput) => void;
  saving: boolean;
}

type SaveAsTemplateFormProps = Omit<
  SaveAsTemplateSheetProps,
  'visible' | 'mealPlanId'
> & { mealPlanId: string };

const SaveAsTemplateForm: React.FC<SaveAsTemplateFormProps> = ({
  mealPlanId,
  mealPlanName,
  homeName,
  onClose,
  onSave,
  saving,
}) => {
  const { t } = useTranslation('mealPlan');
  const categoryOptions: ChipOption<TemplateCategory>[] =
    TEMPLATE_CATEGORIES.map(key => ({
      key,
      label: t(TEMPLATE_CATEGORY_LABEL_KEYS[key]),
    }));
  const {
    control,
    handleSubmit,
    formState: { isDirty },
  } = useForm<SaveAsTemplateFormValues>({
    resolver: yupResolver(saveAsTemplateSchema),
    defaultValues: {
      name: mealPlanName
        ? t('saveAsTemplate.templateNameSuffix', { name: mealPlanName })
        : '',
      description: '',
      category: 'WEEKLY',
      tags: '',
    },
  });
  useSheetUnsavedInput(isDirty);

  const save = handleSubmit(values => {
    onSave({ mealPlanId, ...templateCut(values) });
  }, reportValidationErrors);

  return (
    <>
      <SheetHeaderSlot>
        <SheetHeader
          title={t('labels.saveAsTemplate')}
          onClose={onClose}
          confirm={{
            onPress: () => {
              void save();
            },
            loading: saving,
          }}
        />
      </SheetHeaderSlot>

      {!!homeName && (
        <View style={styles.infoNote}>
          <Text role="caption" tone="accent">
            {t('saveAsTemplate.sharedWithHome', { name: homeName })}
          </Text>
        </View>
      )}

      <Controller
        control={control}
        name="name"
        render={({ field, fieldState }) => (
          <FormInput
            ref={field.ref}
            label={t('labels.templateName')}
            value={field.value}
            onChangeText={field.onChange}
            onBlur={field.onBlur}
            placeholder={t('saveAsTemplate.templateNamePlaceholder')}
            error={fieldState.error?.message}
            required
          />
        )}
      />

      <Controller
        control={control}
        name="description"
        render={({ field, fieldState }) => (
          <FormTextArea
            ref={field.ref}
            label={t('labels.description')}
            value={field.value}
            onChangeText={field.onChange}
            onBlur={field.onBlur}
            error={fieldState.error?.message}
            placeholder={t('saveAsTemplate.descriptionPlaceholder')}
          />
        )}
      />

      {/* Category selector */}
      <View style={styles.section}>
        <Text role="label" tone="secondary">
          {t('labels.category')}
        </Text>
        <Controller
          control={control}
          name="category"
          render={({ field }) => (
            <ChipScrollRow
              options={categoryOptions}
              selected={field.value}
              onSelect={field.onChange}
              edgeFadeColor="surface"
            />
          )}
        />
      </View>

      <Controller
        control={control}
        name="tags"
        render={({ field, fieldState }) => (
          <FormInput
            ref={field.ref}
            label={t('saveAsTemplate.tagsLabel')}
            value={field.value}
            onChangeText={field.onChange}
            onBlur={field.onBlur}
            placeholder={t('saveAsTemplate.tagsPlaceholder')}
            error={fieldState.error?.message}
          />
        )}
      />
    </>
  );
};

export const SaveAsTemplateSheet: React.FC<SaveAsTemplateSheetProps> = ({
  visible,
  mealPlanId,
  ...form
}) => {
  const opening = useOpening(visible && mealPlanId !== null, mealPlanId);

  return (
    <Sheet
      mode="form"
      headerFromContent
      visible={visible}
      onDismiss={form.onClose}
      contentContainerStyle={styles.contentContainer}
      style={styles.scrollView}
    >
      {opening?.payload ? (
        <SaveAsTemplateForm
          key={opening.id}
          mealPlanId={opening.payload}
          {...form}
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
  section: {
    gap: theme.spacing.sm,
  },
  infoNote: {
    paddingVertical: theme.spacing.sm,
    paddingHorizontal: theme.spacing.md,
    backgroundColor: theme.colors.primaryLight,
    borderRadius: theme.radii.md,
    borderCurve: 'continuous',
  },
}));
