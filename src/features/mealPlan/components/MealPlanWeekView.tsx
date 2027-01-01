import React, { useRef } from 'react';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { IconButton } from '#components/atoms/IconButton';
import { RowGroup } from '#components/atoms/RowGroup';
import { Text } from '#components/atoms/Text';
import { toDateKey, type DaySpan } from '#domain/dateKey';
import type { PlannedMeal } from '#entities/mealPlan/domain/mealPlan';
import { dayNutritionOf } from '#entities/mealPlan/domain/planFigures';
import { PlanCalendar } from '#features/mealPlan/components/PlanCalendar';
import { PlanOverview } from '#features/mealPlan/components/PlanOverview';
import {
  WeekDays,
  type WeekDaysHandle,
} from '#features/mealPlan/components/WeekDays';
import type { useMealPlanCalendar } from '#features/mealPlan/hooks/useMealPlanCalendar';
import type { MealPlanFigures } from '#features/mealPlan/hooks/useMealPlanFigures';
import type { MealPlanItemHandlers } from '#features/mealPlan/hooks/useMealPlanItemHandlers';
import { useWeekMeals } from '#features/mealPlan/hooks/useWeekMeals';
import { MealPlanItemCard } from '#features/mealPlan/ui/MealPlanItemCard';
import { useToday } from '#hooks/app/useToday';
import { useSwipeableCoordinator } from '#hooks/ui/useSwipeableCoordinator';
import { useTranslation } from '#i18n';
import { formatWeekdayMonthDay } from '#utils/formatters/date';

interface MealPlanWeekViewProps {
  /** What the server computes over the plan, read online. */
  figures: MealPlanFigures;
  calendar: ReturnType<typeof useMealPlanCalendar>;
  /** The days the plan covers. */
  plan: Partial<DaySpan>;
  meals: readonly PlannedMeal[];
  items: MealPlanItemHandlers;
  /** Adds to a day, by its key; absent where the user may not change the plan. */
  onAddMeal: ((day: string) => void) | undefined;
  /** Plans the week in view; absent unless it is offered. */
  onPlanDinners: (() => void) | undefined;
  refreshing: boolean;
  onRefresh: () => void;
  /** Absent where the goals the plan tracks are not the person's to set. */
  onSetGoals: (() => void) | undefined;
}

/** The plan's dates over the whole week they show, every day with its meals. */
export const MealPlanWeekView: React.FC<MealPlanWeekViewProps> = ({
  figures,
  calendar,
  plan,
  meals,
  items,
  onAddMeal,
  onPlanDinners,
  refreshing,
  onRefresh,
  onSetGoals,
}) => {
  const { t } = useTranslation('mealPlan');
  const today = useToday();
  const week = useWeekMeals(meals, calendar.weekDays, plan);
  const daysRef = useRef<WeekDaysHandle>(null);
  // One row's swipe is open at a time across all the days.
  const { handleSwipeableWillOpen, handleSwipeableClose } =
    useSwipeableCoordinator();

  const renderDay = (key: string) => {
    const day = week.days.find(one => one.key === key);
    if (!day) return null;
    const name = formatWeekdayMonthDay(day.date);
    const { calories } = dayNutritionOf(
      day.meals.map(({ meal }) => figures.servingNutrition(meal.id)),
    );
    const isToday = key === today;
    return (
      <>
        <View style={styles.heading}>
          <View style={styles.headingText}>
            <Text
              role="bodyStrong"
              tone={!day.inPlan ? 'tertiary' : isToday ? 'accent' : 'primary'}
              accessibilityRole="header"
            >
              {isToday ? `${t('labels.today')} · ${name}` : name}
            </Text>
            {calories !== null ? (
              <Text role="caption" tone="secondary">
                {t('nutritionSummary.kcalPerServing', {
                  count: Math.round(calories),
                })}
              </Text>
            ) : null}
          </View>
          {onAddMeal && day.inPlan ? (
            <IconButton
              name="add"
              size="sm"
              tone="primary"
              pulled
              onPress={() => onAddMeal(key)}
              accessibilityLabel={t('addMealSheet.addToDay', { day: name })}
            />
          ) : null}
        </View>

        {day.meals.length > 0 ? (
          <RowGroup>
            {day.meals.map(({ meal, mealTypeLabel }) => (
              <MealPlanItemCard
                key={meal.id}
                item={meal}
                mealTypeLabel={mealTypeLabel}
                pantryUpdated={figures.drewFromPantry(meal.id)}
                onToggleCompleted={items.toggle}
                onPress={items.open}
                onDelete={onAddMeal ? items.remove : undefined}
                onSwipeableWillOpen={handleSwipeableWillOpen}
                onSwipeableClose={handleSwipeableClose}
              />
            ))}
          </RowGroup>
        ) : (
          <Text role="caption" tone={day.inPlan ? 'secondary' : 'tertiary'}>
            {day.inPlan ? t('emptyDay.title') : t('weekView.outsidePlan')}
          </Text>
        )}
      </>
    );
  };

  return (
    <>
      <PlanCalendar
        calendar={calendar}
        daysWithMeals={week.daysWithMeals}
        onSelectDate={date => {
          calendar.selectDate(date);
          daysRef.current?.showDay(toDateKey(date));
        }}
      />
      <WeekDays
        ref={daysRef}
        days={week.days.map(({ key }) => key)}
        opensOn={toDateKey(calendar.selectedDate)}
        renderDay={renderDay}
        header={
          <PlanOverview
            figures={figures}
            onPlanDinners={onPlanDinners}
            onSetGoals={onSetGoals}
          />
        }
        refresh={{ refreshing, onRefresh }}
      />
    </>
  );
};

const styles = StyleSheet.create(theme => ({
  heading: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.sm,
  },
  // The figure takes a line of its own when the two don't fit on one.
  headingText: {
    flex: 1,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    columnGap: theme.spacing.sm,
  },
}));
