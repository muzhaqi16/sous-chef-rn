import React from 'react';
import { View } from 'react-native';
import type { MealType } from '#entities/mealPlan/domain/mealPlan';
import { dayNutritionOf } from '#entities/mealPlan/domain/planFigures';
import { MonthCalendar } from '#components/molecules/MonthCalendar';
import { CalendarToggleBar } from '#features/mealPlan/components/CalendarToggleBar';
import { DayMealList } from '#features/mealPlan/components/DayMealList';
import { NutritionPanel } from '#features/mealPlan/components/NutritionPanel';
import { NutritionSummaryCard } from '#features/mealPlan/components/NutritionSummaryCard';
import { PlanDinnersCard } from '#features/mealPlan/components/PlanDinnersCard';
import { WeekStrip } from '#features/mealPlan/components/WeekStrip';
import { useNutritionPane } from '#features/mealPlan/components/useNutritionPane';
import { useShortWindow } from '#hooks/ui/useShortWindow';
import { setNutritionBesideMeals } from '#store/displaySettings';
import { useUsesWithoutAccount } from '#store/useAppStore';
import type { useDailyMeals } from '#features/mealPlan/hooks/useDailyMeals';
import type { MealPlanFigures } from '#features/mealPlan/hooks/useMealPlanFigures';
import type { useMealPlanCalendar } from '#features/mealPlan/hooks/useMealPlanCalendar';
import type { MealPlanItemHandlers } from '#features/mealPlan/hooks/useMealPlanItemHandlers';
import { commonStyles } from '#styles/commonStyles';

interface MealPlanDayViewProps {
  /** What the server computes over the plan, read online. */
  figures: MealPlanFigures;
  calendar: ReturnType<typeof useMealPlanCalendar>;
  day: ReturnType<typeof useDailyMeals>;
  items: MealPlanItemHandlers;
  /** Absent where the user may not change the plan. */
  onAddMeal: ((mealType?: MealType) => void) | undefined;
  /** Plans the week in view; absent unless it is offered. */
  onPlanDinners: (() => void) | undefined;
  refreshing: boolean;
  onRefresh: () => void;
  /** Absent where the goals the plan tracks are not the person's to set. */
  onSetGoals: (() => void) | undefined;
}

/**
 * The plan's calendar, week or month, over the selected day's meals. In a short
 * window it scrolls with them: held in place, it would leave them no room.
 */
export const MealPlanDayView: React.FC<MealPlanDayViewProps> = ({
  figures,
  calendar,
  day,
  items,
  onAddMeal,
  onPlanDinners,
  refreshing,
  onRefresh,
  onSetGoals,
}) => {
  const canEdit = !!onAddMeal;
  const pane = useNutritionPane();
  const withoutAccount = useUsesWithoutAccount();
  const isShort = useShortWindow();
  const isMonth = calendar.viewMode === 'month';

  const dayNutrition = dayNutritionOf(
    day.dailyMeals.flatMap(group =>
      group.items.map(meal => figures.servingNutrition(meal.id)),
    ),
  );

  const dayPicker = (
    <>
      {isMonth ? (
        <MonthCalendar
          selectedDate={calendar.selectedDate}
          onSelectDate={calendar.selectDate}
          markedDays={day.daysWithMeals}
          minDate={calendar.minDate}
          maxDate={calendar.maxDate}
        />
      ) : (
        <WeekStrip
          weekDays={calendar.weekDays}
          selectedDate={calendar.selectedDate}
          onSelectDate={calendar.selectDate}
          onPrevWeek={calendar.goToPrevWeek}
          onNextWeek={calendar.goToNextWeek}
          daysWithMeals={day.daysWithMeals}
          canGoPrev={calendar.canGoPrevWeek}
          canGoNext={calendar.canGoNextWeek}
          minDate={calendar.minDate}
          maxDate={calendar.maxDate}
        />
      )}

      <CalendarToggleBar
        isExpanded={isMonth}
        onToggle={() => calendar.setViewMode(isMonth ? 'week' : 'month')}
      />
    </>
  );

  const hasNutrition =
    !!figures.nutritionSummary ||
    (figures.state === 'offline' && !withoutAccount);
  const nutrition = {
    nutritionSummary: figures.nutritionSummary,
    day: { date: calendar.selectedDate, nutrition: dayNutrition },
    nutritionGoalProgress: figures.nutritionGoalProgress,
    onSetGoals,
  };
  const panel = hasNutrition ? (
    <NutritionPanel
      {...nutrition}
      onFold={() => setNutritionBesideMeals(false)}
    />
  ) : null;

  return (
    <>
      {isShort ? null : (
        <View style={pane.isOpen ? null : commonStyles.pageColumn}>
          {dayPicker}
        </View>
      )}
      <DayMealList
        selectedDate={calendar.selectedDate}
        dailyMeals={day.dailyMeals}
        isEmpty={day.isEmpty}
        pantryUpdated={figures.drewFromPantry}
        onToggleCompleted={items.toggle}
        onItemPress={items.open}
        onDeleteItem={canEdit ? items.remove : undefined}
        onAddMeal={onAddMeal}
        refreshing={refreshing}
        onRefresh={onRefresh}
        dayPicker={isShort ? dayPicker : undefined}
        listHeader={
          <>
            {onPlanDinners ? <PlanDinnersCard onPress={onPlanDinners} /> : null}
            {hasNutrition && !pane.isOpen ? (
              <NutritionSummaryCard
                {...nutrition}
                onOpenBeside={
                  pane.hasRoom ? () => setNutritionBesideMeals(true) : undefined
                }
              />
            ) : null}
          </>
        }
        keepsPlaces={pane.hasRoom}
        sidePane={pane.isOpen ? panel : undefined}
        servingNutrition={pane.hasRoom ? figures.servingNutrition : undefined}
      />
    </>
  );
};
