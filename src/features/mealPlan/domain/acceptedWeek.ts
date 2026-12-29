import { addDaysToKey, type DaySpan } from '#domain/dateKey';
import { weekOf } from '#domain/week';
import type {
  MealReference,
  MealType,
  NewMealPlan,
  NewPlannedMeal,
} from '#entities/mealPlan/domain/mealPlan';
import type { WeekNight } from './dinnerWeek';

/** What accepting a week sends: its dinners, and a plan for the days none covers. */
export interface AcceptedWeek {
  readonly newPlans: ReadonlyArray<NewMealPlan & { readonly id: string }>;
  readonly meals: ReadonlyArray<NewPlannedMeal & { readonly id: string }>;
}

interface PlanSpan extends DaySpan {
  readonly id: string;
}

/** The plan a day's dinner goes on: of those covering it, the latest-starting. */
const planOn = <T extends DaySpan>(plans: readonly T[], day: string) =>
  plans.reduce<T | null>(
    (latest, plan) =>
      plan.startsOn <= day &&
      plan.endsOn >= day &&
      (!latest || plan.startsOn > latest.startsOn)
        ? plan
        : latest,
    null,
  );

/**
 * The days a plan made for `day` covers: the free days of its week from today
 * on, the next plan cutting it short, as the API refuses a person's own plans
 * that overlap.
 */
function freeSpan(
  plans: readonly DaySpan[],
  day: string,
  today: string,
): DaySpan {
  const week = weekOf(day);
  const earliest = week.startsOn > today ? week.startsOn : today;
  let startsOn = day;
  while (startsOn > earliest && !planOn(plans, addDaysToKey(startsOn, -1))) {
    startsOn = addDaysToKey(startsOn, -1);
  }
  const weekEnd = week.endsOn;
  return {
    startsOn,
    endsOn: plans
      .filter(plan => plan.startsOn > startsOn && plan.startsOn <= weekEnd)
      .reduce((endsOn, plan) => {
        const dayBefore = addDaysToKey(plan.startsOn, -1);
        return dayBefore < endsOn ? dayBefore : endsOn;
      }, weekEnd),
  };
}

/** The plans made for those of `days` that none of `plans` covers. */
export function plansToMake(
  days: readonly string[],
  plans: readonly DaySpan[],
  today: string,
): readonly DaySpan[] {
  const covering = [...plans];
  return days.flatMap(day => {
    if (planOn(covering, day)) return [];
    const span = freeSpan(covering, day, today);
    covering.push(span);
    return [span];
  });
}

const dinnerOf = (
  night: WeekNight,
): { meal: MealReference; mealType: MealType } | null => {
  switch (night.kind) {
    case 'proposed':
      return { meal: { recipeId: night.dinner.recipe.id }, mealType: 'DINNER' };
    case 'picked':
      return { meal: night.picked.meal, mealType: night.picked.mealType };
    case 'open':
      return null;
  }
};

interface AcceptOptions {
  /** The plans the person may edit. */
  readonly plans: readonly PlanSpan[];
  readonly today: string;
  readonly servings: number;
  /** The home a new plan is shared in; null for the person's own. */
  readonly homeId: string | null;
  readonly nameOf: (span: DaySpan) => string;
  readonly mintId: () => string;
}

/** A week as the primitives it is written with; a night left open adds nothing. */
export function acceptedWeek(
  nights: readonly WeekNight[],
  { plans, today, servings, homeId, nameOf, mintId }: AcceptOptions,
): AcceptedWeek {
  const dinners = nights.flatMap(night => {
    const dinner = dinnerOf(night);
    return dinner ? [{ day: night.day, dinner }] : [];
  });
  const newPlans: AcceptedWeek['newPlans'] = plansToMake(
    dinners.map(({ day }) => day),
    plans,
    today,
  ).map(span => ({
    id: mintId(),
    ...span,
    name: nameOf(span),
    planType: 'WEEKLY',
    servings,
    ...(homeId !== null && { homeId }),
  }));
  const covering: readonly PlanSpan[] = [...plans, ...newPlans];
  const meals = dinners.flatMap(({ day, dinner }) => {
    const plan = planOn(covering, day);
    return plan
      ? [
          {
            id: mintId(),
            mealPlanId: plan.id,
            plannedOn: day,
            servings,
            ...dinner,
          },
        ]
      : [];
  });
  return { newPlans, meals };
}
