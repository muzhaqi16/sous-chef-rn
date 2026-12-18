import { useMealsOnDays } from '#entities/mealPlan/mealPlanData';
import {
  daysAround,
  daysIn,
  plannableSpan,
} from '#features/mealPlan/domain/dinnerWeek';
import { useMealPlans } from '#features/mealPlan/hooks/useMealPlans';
import { useToday } from '#hooks/app/useToday';
import { useSelectedHomeId } from '#store/useAppStore';

/**
 * The dinners planned around the days left in the week holding `day` (today's
 * when none is named), on the person's own plans and the selected home's: a
 * plan of another home says nothing of the dinners here.
 */
export function useDinnersAround(day?: string) {
  const today = useToday();
  const span = plannableSpan(day ?? today, today);
  const homeId = useSelectedHomeId() ?? null;
  const held = useMealPlans();
  const plans = held.mealPlans.filter(
    plan => plan.homeId === null || plan.homeId === homeId,
  );
  const planIds = new Set(plans.map(plan => plan.id));
  const dinners = useMealsOnDays(daysAround(span)).filter(
    meal => meal.mealType === 'DINNER' && planIds.has(meal.mealPlanId),
  );
  const planned = new Set(dinners.map(meal => meal.plannedOn));
  const days = daysIn(span);
  return {
    held,
    today,
    homeId,
    plans,
    dinners,
    /** The days a dinner can be planned for, the earliest first. */
    days,
    /** Those that have one already. */
    daysPlanned: days.filter(each => planned.has(each)),
  };
}
