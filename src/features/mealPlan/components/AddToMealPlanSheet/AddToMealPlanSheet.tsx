import React, { useState } from 'react';
import { View } from 'react-native';
import { useTranslation } from '#i18n';
import { StyleSheet } from 'react-native-unistyles';
import { parseISO, startOfDay } from 'date-fns';
import { Sheet } from '#components/templates/Sheet';
import { SheetHeader } from '#components/templates/SheetHeader';
import { SheetHeaderSlot } from '#components/templates/SheetHeaderSlot';
import { MealType } from '#graphql/generated/schemaTypes';
import { MEAL_TYPE_LABEL_KEYS } from '#features/mealPlan/utils/mealPlanEnumLabels';
import { MEAL_TYPE_ORDER } from '#domain/mealTypeOrder';
import { useAddRecipeToMealPlan } from '#features/mealPlan/hooks/useAddRecipeToMealPlan';
import { useMealPlanCalendar } from '#features/mealPlan/hooks/useMealPlanCalendar';
import { useMealPlans } from '#features/mealPlan/hooks/useMealPlans';
import { WeekStrip } from '#features/mealPlan/components/WeekStrip';
import { Text } from '#components/atoms/Text';
import {
  formatDateRange,
  formatFullWeekdayMonthDay,
} from '#utils/formatters/date';
import { Chip } from '#components/molecules/Chip';
import { ChipScrollRow } from '#components/molecules/ChipScrollRow';
import { SectionHeader } from '#components/atoms/SectionHeader';
import { useOpening } from '#hooks/ui/useOpening';

interface AddToMealPlanSheetProps {
  visible: boolean;
  onClose: () => void;
  recipeId: string;
  initialMealType?: MealType;
}

type AddToMealPlanFormProps = Omit<AddToMealPlanSheetProps, 'visible'>;

/** One opening: the plan, day and meal the recipe goes on. */
const AddToMealPlanForm: React.FC<AddToMealPlanFormProps> = ({
  onClose,
  recipeId,
  initialMealType,
}) => {
  const { t } = useTranslation();
  const [selectedPlanId, setSelectedPlanId] = useState<string | null>(null);
  const [selectedMealType, setSelectedMealType] = useState<MealType>(
    initialMealType ?? MealType.Dinner,
  );

  const {
    addRecipeToMealPlan,
    adding,
    hasPlan,
    mealPlans,
    activePlan,
    activePlanId,
    hasMorePlans,
    loadingMorePlans,
    loadMorePlans,
  } = useAddRecipeToMealPlan({ planId: selectedPlanId });

  const minDate = activePlan
    ? startOfDay(parseISO(activePlan.startDate))
    : undefined;
  const maxDate = activePlan
    ? startOfDay(parseISO(activePlan.endDate))
    : undefined;

  const calendar = useMealPlanCalendar({ minDate, maxDate });

  const handleConfirm = async () => {
    const success = await addRecipeToMealPlan({
      recipeId,
      mealType: selectedMealType,
      date: calendar.selectedDate,
    });
    if (success) {
      onClose();
    }
  };

  return (
    <>
      <SheetHeaderSlot>
        <SheetHeader
          title={t('addToMealPlan.title')}
          onClose={onClose}
          confirm={{
            onPress: () => {
              void handleConfirm();
            },
            accessibilityLabel: t('labels.add'),
            loading: adding,
            // The warning below says why.
            disabled: !hasPlan,
          }}
        />
      </SheetHeaderSlot>

      {!hasPlan && (
        <Text role="caption" tone="warning" align="center">
          {t('errors.noActiveMealPlan')}
        </Text>
      )}

      {hasPlan && (mealPlans.length > 1 || hasMorePlans) ? (
        <View style={styles.field}>
          <SectionHeader variant="overline">
            {t('labels.mealPlan')}
          </SectionHeader>
          <ChipScrollRow
            options={mealPlans.map(plan => ({
              key: plan.id,
              label: plan.name,
              detail: formatDateRange(
                parseISO(plan.startDate),
                parseISO(plan.endDate),
              ),
            }))}
            selected={activePlanId}
            onSelect={setSelectedPlanId}
            edgeFadeColor="surface"
            trailing={
              hasMorePlans ? (
                <Chip
                  label={t('addToMealPlan.morePlans')}
                  onPress={loadMorePlans}
                  disabled={loadingMorePlans}
                />
              ) : null
            }
          />
        </View>
      ) : null}

      {hasPlan ? (
        <View style={styles.field}>
          <SectionHeader variant="overline">
            {t('addToMealPlan.dateLabel')}
          </SectionHeader>
          <WeekStrip
            weekDays={calendar.weekDays}
            selectedDate={calendar.selectedDate}
            onSelectDate={calendar.selectDate}
            onPrevWeek={calendar.goToPrevWeek}
            onNextWeek={calendar.goToNextWeek}
            canGoPrev={calendar.canGoPrevWeek}
            canGoNext={calendar.canGoNextWeek}
            minDate={minDate}
            maxDate={maxDate}
          />
          <Text role="bodyStrong" align="center">
            {formatFullWeekdayMonthDay(calendar.selectedDate)}
          </Text>
        </View>
      ) : null}

      <View style={styles.field}>
        <SectionHeader variant="overline">{t('labels.mealType')}</SectionHeader>
        <ChipScrollRow
          options={MEAL_TYPE_ORDER.map(type => ({
            key: type,
            label: t(MEAL_TYPE_LABEL_KEYS[type]),
          }))}
          selected={selectedMealType}
          onSelect={setSelectedMealType}
          edgeFadeColor="surface"
        />
      </View>
    </>
  );
};

export const AddToMealPlanSheet: React.FC<AddToMealPlanSheetProps> = ({
  visible,
  ...form
}) => {
  // The plans are read while the sheet is closed too, so an opening finds them
  // held instead of saying there is no plan until they arrive.
  useMealPlans({ fetchPolicy: 'cache-first' });
  const opening = useOpening(visible);

  return (
    <Sheet
      mode="form"
      headerFromContent
      visible={visible}
      onDismiss={form.onClose}
    >
      {opening ? <AddToMealPlanForm key={opening.id} {...form} /> : null}
    </Sheet>
  );
};

const styles = StyleSheet.create(theme => ({
  // A label over its control; the sheet spaces one field from the next.
  field: {
    gap: theme.spacing.sm,
  },
}));
