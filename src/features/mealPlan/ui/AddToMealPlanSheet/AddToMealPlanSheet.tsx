import React, { useState } from 'react';
import { View } from 'react-native';
import { useTranslation } from '#i18n';
import { StyleSheet } from 'react-native-unistyles';
import { parseISO, startOfDay } from 'date-fns';
import { Sheet } from '#components/templates/Sheet';
import { SheetHeader } from '#components/templates/SheetHeader';
import { SheetHeaderSlot } from '#components/templates/SheetHeaderSlot';
import type { MealType } from '#entities/mealPlan/domain/mealPlan';
import { MEAL_TYPE_LABEL_KEYS } from '#features/mealPlan/utils/mealPlanEnumLabels';
import { MEAL_TYPE_ORDER } from '#domain/mealTypeOrder';
import { useAddRecipeToMealPlan } from '#features/mealPlan/hooks/useAddRecipeToMealPlan';
import { useMealPlanCalendar } from '#features/mealPlan/hooks/useMealPlanCalendar';
import { WeekStrip } from '#features/mealPlan/components/WeekStrip';
import { Text } from '#components/atoms/Text';
import {
  formatDateRange,
  formatFullWeekdayMonthDay,
} from '#utils/formatters/date';
import { ChipScrollRow } from '#components/molecules/ChipScrollRow';
import { SectionHeader } from '#components/atoms/SectionHeader';
import { useOpening } from '#hooks/ui/useOpening';
import { useMealTypeNow } from '#features/mealPlan/hooks/useMealIsOver';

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
  const { t } = useTranslation('mealPlan');
  const [selectedPlanId, setSelectedPlanId] = useState<string | null>(null);
  // The meal asked for, else the one whose part of the day it is, until one
  // is picked.
  const mealTypeNow = useMealTypeNow();
  const [pickedMealType, setSelectedMealType] = useState<MealType | null>(
    initialMealType ?? null,
  );
  const selectedMealType = pickedMealType ?? mealTypeNow ?? 'DINNER';

  const {
    addRecipeToMealPlan,
    adding,
    hasPlan,
    mealPlans,
    activePlan,
    activePlanId,
  } = useAddRecipeToMealPlan({ planId: selectedPlanId });

  const minDate = activePlan
    ? startOfDay(parseISO(activePlan.startsOn))
    : undefined;
  const maxDate = activePlan
    ? startOfDay(parseISO(activePlan.endsOn))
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

      {hasPlan && mealPlans.length > 1 ? (
        <View style={styles.field}>
          <SectionHeader variant="overline">
            {t('labels.mealPlan')}
          </SectionHeader>
          <ChipScrollRow
            options={mealPlans.map(plan => ({
              key: plan.id,
              label: plan.name,
              detail: formatDateRange(
                parseISO(plan.startsOn),
                parseISO(plan.endsOn),
              ),
            }))}
            selected={activePlanId}
            onSelect={setSelectedPlanId}
            edgeFadeColor="surface"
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
