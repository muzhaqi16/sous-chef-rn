import type { MealPlanType } from '#entities/mealPlan/domain/mealPlan';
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

/** A plan's first and last day, as `LocalDate` keys; both are days of the plan. */
interface PlanWindow {
  startsOn: string;
  endsOn: string;
}

interface FilterablePlan extends PlanWindow {
  name: string;
  description?: string | null;
  planType: MealPlanType;
}

/**
 * Whether `today` (a `LocalDate` key) is one of the plan's days. Keys of one
 * format order as their days do; compared as instants, a date-only last day
 * would end at its own midnight and the plan would lapse a day early.
 */
export function isPlanActiveOn(plan: PlanWindow, today: string): boolean {
  return plan.startsOn <= today && plan.endsOn >= today;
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

/**
 * Active (latest-starting, then the first listed) beats the nearest upcoming;
 * else `null`.
 */
export function resolveCurrentMealPlan<T extends PlanWindow>(
  plans: readonly T[],
  today: string,
): T | null {
  let active: T | null = null;
  let upcoming: T | null = null;
  for (const plan of plans) {
    const start = plan.startsOn;
    if (start > today) {
      if (!upcoming || start < upcoming.startsOn) upcoming = plan;
    } else if (plan.endsOn >= today && (!active || start > active.startsOn)) {
      active = plan;
    }
  }
  return active ?? upcoming;
}

/** The plan the plan screens open on: today's, else the first listed. */
export const planToOpen = <T extends PlanWindow>(
  plans: readonly T[],
  today: string,
): T | null => resolveCurrentMealPlan(plans, today) ?? plans[0] ?? null;
