import React, { useState } from 'react';
import { View } from 'react-native';
import { Controller, useForm } from 'react-hook-form';
import { yupResolver } from '@hookform/resolvers/yup';
import { useTranslation } from '#i18n';
import {
  MEAL_TYPE_LABEL_KEYS,
  TEMPLATE_CATEGORY_LABEL_KEYS,
} from '#features/mealPlan/utils/mealPlanEnumLabels';
import { Button } from '#components/molecules/Button';
import { Sheet } from '#components/templates/Sheet';
import { SheetHeader } from '#components/templates/SheetHeader';
import { SheetHeaderSlot } from '#components/templates/SheetHeaderSlot';
import { StyleSheet } from 'react-native-unistyles';
import { FormInput } from '#components/atoms/FormInput';
import { DatePickerField } from '#components/molecules/DatePickerField';
import { AmountInput } from '#components/molecules/AmountInput';
import { useMealTemplate } from '#features/mealPlan/hooks/useMealTemplate';
import type { MealTemplate } from '#entities/mealPlan/domain/mealTemplate';
import { Text } from '#components/atoms/Text';
import { SectionHeader } from '#components/atoms/SectionHeader';
import { alertService } from '#services/alertService';
import { mealPlanTestIDs } from '#features/mealPlan/testIDs';
import { DataStateView } from '#components/organisms/DataStateView';
import { useDataState } from '#hooks/app/useDataState';
import { useOpening } from '#hooks/ui/useOpening';
import { toDateKey } from '#domain/dateKey';
import {
  confirmDiscardChanges,
  destructiveConfirm,
} from '#services/destructiveConfirm';
import { parseFractionalInput } from '#utils/fractionUtils';
import { reportValidationErrors } from '#utils/validation/common';
import {
  duplicateTemplateSchema,
  planFromTemplateSchema,
  type DuplicateTemplateFormValues,
  type PlanFromTemplateFormValues,
} from '#features/mealPlan/utils/templatePreviewFormConfig';
import { useSheetUnsavedInput } from '#components/templates/SheetCloseGuard';
import { templateSpan } from '#features/mealPlan/utils/templateSpan';
import { useHeldHome } from '#features/home/hooks/useHeldHome';

interface TemplatePreviewSheetProps {
  visible: boolean;
  template: MealTemplate | null;
  onClose: () => void;
  onConfirm: (config: {
    templateId: string;
    startsOn: string;
    name?: string;
    servings?: number;
  }) => void;
  confirmLoading: boolean;
  /** Each management action renders only when its handler is passed. */
  onEdit?: (templateId: string) => void;
  /** Called after the user confirms the deletion. */
  onDelete?: (templateId: string) => void;
  onDuplicate?: (templateId: string, newName: string) => void;
  duplicating?: boolean;
}

interface DuplicateTemplateFormProps {
  templateName: string;
  duplicating: boolean;
  onCancel: () => void;
  onDuplicate: (newName: string) => void;
}

const DuplicateTemplateForm: React.FC<DuplicateTemplateFormProps> = ({
  templateName,
  duplicating,
  onCancel,
  onDuplicate,
}) => {
  const { t } = useTranslation('mealPlan');
  const {
    control,
    handleSubmit,
    formState: { isDirty },
  } = useForm<DuplicateTemplateFormValues>({
    resolver: yupResolver(duplicateTemplateSchema),
    defaultValues: { name: t('labels.copyOfName', { name: templateName }) },
  });
  useSheetUnsavedInput(isDirty);

  const duplicate = handleSubmit(({ name }) => {
    onDuplicate(name);
  }, reportValidationErrors);

  // Asks for this name alone: the sheet's guard would also ask for, and on a
  // discard forget, what the plan form behind holds.
  const goBack = () => {
    if (isDirty) confirmDiscardChanges(onCancel);
    else onCancel();
  };

  return (
    <>
      <SheetHeaderSlot>
        <SheetHeader
          title={t('templatePreview.duplicateTemplate')}
          leading="back"
          onClose={goBack}
          confirm={{
            onPress: () => {
              void duplicate();
            },
            accessibilityLabel: t('duplicatePlan.duplicate'),
            loading: duplicating,
            testID: mealPlanTestIDs.templateDuplicateConfirmButton,
          }}
        />
      </SheetHeaderSlot>
      <Controller
        control={control}
        name="name"
        render={({ field, fieldState }) => (
          <FormInput
            ref={field.ref}
            label={t('templatePreview.duplicateNameLabel')}
            value={field.value}
            onChangeText={field.onChange}
            onBlur={field.onBlur}
            error={fieldState.error?.message}
            testID={mealPlanTestIDs.templateDuplicateNameInput}
          />
        )}
      />
    </>
  );
};

type TemplatePreviewContentProps = Omit<
  TemplatePreviewSheetProps,
  'visible' | 'template' | 'duplicating'
> & { template: MealTemplate; duplicating: boolean };

/** One opening: the template's days, the plan made from it, and its actions. */
const TemplatePreviewContent: React.FC<TemplatePreviewContentProps> = ({
  template,
  onClose,
  onConfirm,
  confirmLoading,
  onEdit,
  onDelete,
  onDuplicate,
  duplicating,
}) => {
  const { t } = useTranslation('mealPlan');
  const homeName = useHeldHome(template.homeId)?.name;

  const { groupedByDay, loading, hasResult, refetch } = useMealTemplate(
    template.id,
  );
  const previewState = useDataState({
    loading,
    hasResult,
    isEmpty: groupedByDay.length === 0,
  });
  // The copy is derived from the loaded items.
  const itemsLoaded = previewState === 'ready' || previewState === 'empty';

  const {
    control,
    handleSubmit,
    formState: { isDirty },
  } = useForm<PlanFromTemplateFormValues>({
    resolver: yupResolver(planFromTemplateSchema),
    defaultValues: {
      name: '',
      startsOn: new Date(),
      servings: template.servings.toString(),
    },
  });
  useSheetUnsavedInput(isDirty);
  const [copyFormOpen, setCopyFormOpen] = useState(false);

  const createPlan = handleSubmit(({ name, startsOn: startsOn, servings }) => {
    if (!startsOn) return;
    onConfirm({
      templateId: template.id,
      startsOn: toDateKey(startsOn),
      name: name || undefined,
      servings: parseFractionalInput(servings) ?? undefined,
    });
  }, reportValidationErrors);

  const handleDelete = (confirmDelete: (templateId: string) => void) => {
    alertService.alert(
      t('templatePreview.deleteTemplate'),
      t('labels.areYouSureYouWantToDeleteThisCannotBeUndone', {
        name: template.name,
      }),
      destructiveConfirm(t('labels.delete'), () => confirmDelete(template.id)),
    );
  };

  // Duplicating is a step of its own; the plan form keeps its values behind it.
  if (onDuplicate && copyFormOpen) {
    return (
      <DuplicateTemplateForm
        templateName={template.name}
        duplicating={duplicating}
        onCancel={() => setCopyFormOpen(false)}
        onDuplicate={newName => onDuplicate(template.id, newName)}
      />
    );
  }

  return (
    <>
      <SheetHeaderSlot>
        <SheetHeader
          title={template.name}
          onClose={onClose}
          confirm={{
            onPress: () => {
              void createPlan();
            },
            accessibilityLabel: t('labels.createMealPlan'),
            loading: confirmLoading,
            testID: mealPlanTestIDs.templatePreviewConfirmButton,
          }}
        />
      </SheetHeaderSlot>
      <View style={styles.templateHeader}>
        {!!template.description && (
          <Text
            role="caption"
            tone="secondary"
            style={styles.templateDescription}
          >
            {template.description}
          </Text>
        )}
        <View style={styles.metaRow}>
          <Text role="caption" tone="tertiary">
            {t('templatePreview.metaLine', {
              days: templateSpan(template.durationDays, groupedByDay),
              servings: template.servings,
            })}
            {homeName ? ` · ${homeName}` : ''}
          </Text>
          <Text role="label" tone="primary">
            {t(TEMPLATE_CATEGORY_LABEL_KEYS[template.templateCategory])}
          </Text>
        </View>
      </View>

      {/* Configuration form */}
      <View style={styles.configSection}>
        <SectionHeader variant="title">
          {t('templatePreview.configuration')}
        </SectionHeader>
        <Controller
          control={control}
          name="name"
          render={({ field, fieldState }) => (
            <FormInput
              ref={field.ref}
              label={t('templatePreview.planNameLabel')}
              value={field.value}
              onChangeText={field.onChange}
              onBlur={field.onBlur}
              error={fieldState.error?.message}
              placeholder={template.name}
            />
          )}
        />
        <Controller
          control={control}
          name="startsOn"
          render={({ field, fieldState }) => (
            <DatePickerField
              label={t('labels.startDate')}
              value={field.value}
              onChange={field.onChange}
              minimumDate={new Date()}
              error={fieldState.error?.message}
              required
            />
          )}
        />
        <Controller
          control={control}
          name="servings"
          render={({ field, fieldState }) => (
            <AmountInput
              ref={field.ref}
              label={t('labels.servings')}
              value={field.value}
              onChangeText={field.onChange}
              error={fieldState.error?.message}
              placeholder={String(template.servings)}
              min={1}
              step={1}
              notation="decimal"
            />
          )}
        />
      </View>

      {/* Day-by-day preview */}
      <View>
        <SectionHeader variant="title" style={styles.sectionTitle}>
          {t('templatePreview.preview')}
        </SectionHeader>
        {previewState !== 'ready' ? (
          <DataStateView
            state={previewState}
            onRetry={refetch}
            empty={{ title: t('templatePreview.emptyPreview') }}
          />
        ) : (
          <View style={styles.days}>
            {groupedByDay.map(day => (
              <View key={day.dayOffset}>
                <Text role="label" tone="primary" style={styles.dayLabel}>
                  {t('templatePreview.day', { day: day.dayOffset + 1 })}
                </Text>
                {day.items.map(item => (
                  <View key={item.id} style={styles.mealRow}>
                    <Text role="label" tone="tertiary" style={styles.mealType}>
                      {t(MEAL_TYPE_LABEL_KEYS[item.mealType])}
                    </Text>
                    <Text
                      role="caption"
                      style={styles.mealName}
                      numberOfLines={1}
                    >
                      {item.recipeName ??
                        item.customMealName ??
                        t('mealPlanItem.recipeUnavailable')}
                    </Text>
                  </View>
                ))}
              </View>
            ))}
          </View>
        )}
      </View>

      {onEdit || onDuplicate || onDelete ? (
        <View style={styles.actions}>
          {!!onEdit && (
            <Button
              variant="secondary"
              icon="create-outline"
              title={t('labels.editTemplate')}
              onPress={() => onEdit(template.id)}
              testID={mealPlanTestIDs.templatePreviewEditButton}
            />
          )}

          {!!onDuplicate && !copyFormOpen && (
            <Button
              variant="secondary"
              icon="copy-outline"
              title={t('templatePreview.duplicateTemplate')}
              onPress={() => setCopyFormOpen(true)}
              disabled={!itemsLoaded}
              testID={mealPlanTestIDs.templatePreviewDuplicateButton}
            />
          )}

          {!!onDelete && (
            <Button
              variant="danger"
              icon="trash-outline"
              title={t('templatePreview.deleteTemplate')}
              onPress={() => handleDelete(onDelete)}
              testID={mealPlanTestIDs.templatePreviewDeleteButton}
            />
          )}
        </View>
      ) : null}
    </>
  );
};

export const TemplatePreviewSheet: React.FC<TemplatePreviewSheetProps> = ({
  visible,
  template,
  onClose,
  duplicating = false,
  ...content
}) => {
  const presented = visible && !!template;
  const opening = useOpening(presented, template);

  // `form`: the sheet holds inputs, and only the form scrollable supplies
  // gorhom's input context, so the sheet sees the keyboard over a field.
  return (
    <Sheet
      mode="form"
      visible={presented}
      onDismiss={onClose}
      headerFromContent
      style={styles.scrollView}
      contentContainerStyle={styles.contentContainer}
    >
      {opening?.payload ? (
        <TemplatePreviewContent
          key={opening.id}
          template={opening.payload}
          duplicating={duplicating}
          onClose={onClose}
          {...content}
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
  templateHeader: {
    padding: theme.spacing.md,
    backgroundColor: theme.colors.surfaceVariant,
    borderRadius: theme.radii.md,
    borderCurve: 'continuous',
  },
  templateDescription: {
    marginBottom: theme.spacing.sm,
  },
  metaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  configSection: {
    gap: theme.layout.stackGap,
  },
  sectionTitle: {
    marginBottom: theme.spacing.sm,
  },
  days: {
    gap: theme.spacing.md,
  },
  dayLabel: {
    marginBottom: theme.spacing.xs,
  },
  mealRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.sm,
    paddingVertical: theme.spacing.xs,
    paddingLeft: theme.spacing.sm,
  },
  mealType: {
    width: 70,
  },
  mealName: {
    flex: 1,
  },
  actions: {
    gap: theme.spacing.sm,
  },
}));
