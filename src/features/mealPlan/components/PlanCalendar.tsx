import React from 'react';
import { MonthCalendar } from '#components/molecules/MonthCalendar';
import { CalendarToggleBar } from '#features/mealPlan/components/CalendarToggleBar';
import { WeekStrip } from '#features/mealPlan/components/WeekStrip';
import type { useMealPlanCalendar } from '#features/mealPlan/hooks/useMealPlanCalendar';

interface PlanCalendarProps {
  calendar: ReturnType<typeof useMealPlanCalendar>;
  daysWithMeals: Set<string>;
  onSelectDate: (date: Date) => void;
}

/** The plan's dates, a week or a month of them, and what switches the two. */
export const PlanCalendar: React.FC<PlanCalendarProps> = ({
  calendar,
  daysWithMeals,
  onSelectDate,
}) => {
  const isMonth = calendar.viewMode === 'month';
  return (
    <>
      {isMonth ? (
        <MonthCalendar
          selectedDate={calendar.selectedDate}
          onSelectDate={onSelectDate}
          markedDays={daysWithMeals}
          minDate={calendar.minDate}
          maxDate={calendar.maxDate}
        />
      ) : (
        <WeekStrip
          weekDays={calendar.weekDays}
          selectedDate={calendar.selectedDate}
          onSelectDate={onSelectDate}
          onPrevWeek={calendar.goToPrevWeek}
          onNextWeek={calendar.goToNextWeek}
          daysWithMeals={daysWithMeals}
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
};
