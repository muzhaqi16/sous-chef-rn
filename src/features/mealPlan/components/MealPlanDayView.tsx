import React from 'react';
import { View } from 'react-native';
import type { MealType } from '#entities/mealPlan/domain/mealPlan';
import { dayNutritionOf } from '#entities/mealPlan/domain/planFigures';
import type { ScreenProps } from '#components/templates/Screen';
import { DayMealList } from '#features/mealPlan/components/DayMealList';
import { PlanCalendar } from '#features/mealPlan/components/PlanCalendar';
import { PlanOverview } from '#features/mealPlan/components/PlanOverview';
import { useShortWindow } from '#hooks/ui/useShortWindow';
import type { useDailyMeals } from '#features/mealPlan/hooks/useDailyMeals';
import type { MealPlanFigures } from '#features/mealPlan/hooks/useMealPlanFigures';
import type { useMealPlanCalendar } from '#features/mealPlan/hooks/useMealPlanCalendar';
import type { MealPlanItemHandlers } from '#features/mealPlan/hooks/useMealPlanItemHandlers';
import { commonStyles } from '#styles/commonStyles';

interface MealPlanDayViewProps {
  /** As the page's own (`Screen`). */
  width: ScreenProps['width'];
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
  width,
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
  const isShort = useShortWindow();

  const dayNutrition = dayNutritionOf(
    day.dailyMeals.flatMap(group =>
      group.items.map(meal => figures.servingNutrition(meal.id)),
    ),
  );

  const dayPicker = (
    <PlanCalendar
      calendar={calendar}
      daysWithMeals={day.daysWithMeals}
      onSelectDate={calendar.selectDate}
    />
  );

  return (
    <>
      {isShort ? null : (
        <View style={width === 'window' ? null : commonStyles.pageColumn}>
          {dayPicker}
        </View>
      )}
      <DayMealList
        width={width}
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
          <PlanOverview
            figures={figures}
            day={{ date: calendar.selectedDate, nutrition: dayNutrition }}
            onPlanDinners={onPlanDinners}
            onSetGoals={onSetGoals}
          />
        }
      />
    </>
  );
};
