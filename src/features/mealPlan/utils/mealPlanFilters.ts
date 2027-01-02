import type { DaySpan } from '#domain/dateKey';
import type { MealPlanType } from '#entities/mealPlan/domain/mealPlan';
import { isPlanActiveOn } from '#features/mealPlan/domain/planInView';
import { matchesTerm } from '#hooks/search/useLocalSearch';

export interface MealPlanFilterState {
  search: string;
  activeOnly: boolean;
  planType: MealPlanType | null;
}

export const EMPTY_MEAL_PLAN_FILTERS: MealPlanFilterState = {
  search: '',
  activeOnly: false,
  planType: null,
};

interface FilterablePlan extends DaySpan {
  name: string;
  description?: string | null;
  planType: MealPlanType;
}

export function hasMealPlanFilter(filters: MealPlanFilterState): boolean {
  return (
    filters.search.trim() !== '' ||
    filters.activeOnly ||
    filters.planType !== null
  );
}

/** The selector filters: name or description substring, type, and active today. */
export function filterMealPlans<T extends FilterablePlan>(
  plans: readonly T[],
  filters: MealPlanFilterState,
  today: string,
): T[] {
  return plans.filter(plan => {
    if (!matchesTerm(plan, filters.search, ['name', 'description'])) {
      return false;
    }
    if (filters.planType && plan.planType !== filters.planType) return false;
    if (filters.activeOnly && !isPlanActiveOn(plan, today)) return false;
    return true;
  });
}
