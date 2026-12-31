import React from 'react';
import { IconButton } from '#components/atoms/IconButton';
import { View } from 'react-native';
import { Controller, useController, useForm } from 'react-hook-form';
import { yupResolver } from '@hookform/resolvers/yup';
import { useTranslation } from '#i18n';
import { Sheet } from '#components/templates/Sheet';
import { SheetHeader } from '#components/templates/SheetHeader';
import { SheetHeaderSlot } from '#components/templates/SheetHeaderSlot';
import { StyleSheet } from 'react-native-unistyles';
import { FormInput } from '#components/atoms/FormInput';
import { Icon } from '#components/atoms/Icon';
import type { MealPlan } from '#entities/mealPlan/domain/mealPlan';
import { Text } from '#components/atoms/Text';
import {
  formatMonthDay,
  formatMonthDayYear,
  formatWeekdayMonthDay,
} from '#utils/formatters/date';
import { fromDateKey } from '#domain/dateKey';
import { copySpan } from '#features/mealPlan/domain/planSpan';
import { useOpening } from '#hooks/ui/useOpening';
import { reportValidationErrors } from '#utils/validation/common';
import { useSheetUnsavedInput } from '#components/templates/SheetCloseGuard';
import {
  duplicatePlanSchema,
  type DuplicatePlanFormValues,
} from '#features/mealPlan/utils/duplicatePlanFormConfig';

/** What the sheet reads of the plan it copies. */
type CopiedPlan = Pick<MealPlan, 'id' | 'name' | 'startsOn' | 'endsOn'>;

interface DuplicatePlanSheetProps {
  visible: boolean;
  mealPlan: CopiedPlan | null;
  onClose: () => void;
  onDuplicate: (input: {
    mealPlanId: string;
    newName: string;
    newStartDate: string;
  }) => void;
  loading: boolean;
}

type DuplicatePlanFormProps = Omit<
  DuplicatePlanSheetProps,
  'visible' | 'mealPlan'
> & { mealPlan: CopiedPlan };

const DuplicatePlanForm: React.FC<DuplicatePlanFormProps> = ({
  mealPlan,
  onClose,
  onDuplicate,
  loading,
}) => {
  const { t } = useTranslation('mealPlan');
  const {
    control,
    handleSubmit,
    formState: { isDirty },
  } = useForm<DuplicatePlanFormValues>({
    resolver: yupResolver(duplicatePlanSchema),
    defaultValues: {
      name: t('labels.copyOfName', { name: mealPlan.name }),
      startDateOffset: 0,
    },
  });
  useSheetUnsavedInput(isDirty);
  const { field: offset } = useController({
    control,
    name: 'startDateOffset',
  });
  const copy = copySpan(mealPlan, offset.value);

  const duplicate = handleSubmit(({ name, startDateOffset }) => {
    onDuplicate({
      mealPlanId: mealPlan.id,
      newName: name,
      newStartDate: copySpan(mealPlan, startDateOffset).startsOn,
    });
  }, reportValidationErrors);

  return (
    <>
      <SheetHeaderSlot>
        <SheetHeader
          title={t('labels.duplicatePlan')}
          onClose={onClose}
          confirm={{
            onPress: () => {
              void duplicate();
            },
            accessibilityLabel: t('duplicatePlan.duplicate'),
            loading,
          }}
        />
      </SheetHeaderSlot>

      <View style={styles.currentInfo}>
        <Text role="caption" tone="secondary" style={styles.currentLabel}>
          {t('duplicatePlan.currentPlanLabel')}
        </Text>
        <Text role="bodyStrong">
          {formatMonthDay(fromDateKey(mealPlan.startsOn))} -{' '}
          {formatMonthDayYear(fromDateKey(mealPlan.endsOn))}
        </Text>
      </View>

      <Controller
        control={control}
        name="name"
        render={({ field, fieldState }) => (
          <FormInput
            ref={field.ref}
            label={t('duplicatePlan.newNameLabel')}
            value={field.value}
            onChangeText={field.onChange}
            onBlur={field.onBlur}
            placeholder={t('duplicatePlan.newNamePlaceholder')}
            error={fieldState.error?.message}
            required
          />
        )}
      />

      {/* Date adjustment */}
      <View style={styles.section}>
        <Text role="label" tone="secondary">
          {t('labels.startDate')}
        </Text>
        <View style={styles.dateAdjust}>
          <IconButton
            name="chevron-back"
            size="sm"
            tone="primary"
            onPress={() => offset.onChange(offset.value - 7)}
            accessibilityLabel={t('a11y.previousWeek')}
            filled={{ size: 'md', tone: 'background' }}
            pulled="start"
          />
          <View style={styles.dateDisplay}>
            <Text role="bodyStrong">
              {formatWeekdayMonthDay(fromDateKey(copy.startsOn))}
            </Text>
            <Text role="caption" tone="secondary" style={styles.dateSubtext}>
              {t('duplicatePlan.endDateSubtext', {
                date: formatWeekdayMonthDay(fromDateKey(copy.endsOn)),
              })}
            </Text>
          </View>
          <IconButton
            name="chevron-forward"
            size="sm"
            tone="primary"
            onPress={() => offset.onChange(offset.value + 7)}
            accessibilityLabel={t('a11y.nextWeek')}
            filled={{ size: 'md', tone: 'background' }}
            pulled="end"
          />
        </View>
      </View>

      <View style={styles.infoCard}>
        <Icon
          name="information-circle-outline"
          size="xsPlus"
          tone="textSecondary"
        />
        <Text role="caption" style={styles.infoText}>
          {t('duplicatePlan.infoText')}
        </Text>
      </View>
    </>
  );
};

export const DuplicatePlanSheet: React.FC<DuplicatePlanSheetProps> = ({
  visible,
  mealPlan,
  ...form
}) => {
  const opening = useOpening(visible && mealPlan !== null, mealPlan);

  return (
    <Sheet
      visible={visible}
      onDismiss={form.onClose}
      mode="form"
      headerFromContent
      style={styles.scrollView}
      contentContainerStyle={styles.contentContainer}
    >
      {opening?.payload ? (
        <DuplicatePlanForm
          key={opening.id}
          mealPlan={opening.payload}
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
  currentInfo: {
    paddingVertical: theme.spacing.md,
  },
  currentLabel: {
    marginBottom: theme.spacing.xs,
  },
  section: {
    gap: theme.spacing.sm,
  },
  dateAdjust: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: theme.spacing.sm,
  },
  dateDisplay: {
    alignItems: 'center',
    flex: 1,
  },
  dateSubtext: {
    marginTop: theme.spacing['2xs'],
  },
  infoCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.sm,
    paddingVertical: theme.spacing.md,
  },
  infoText: {
    flex: 1,
    color: theme.colors.textSecondary,
  },
}));
