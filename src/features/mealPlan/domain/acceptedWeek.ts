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
const planOn = (plans: readonly PlanSpan[], day: string): PlanSpan | null =>
  plans.reduce<PlanSpan | null>(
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
  plans: readonly PlanSpan[],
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
  const covering = [...plans];
  const newPlans: Array<NewMealPlan & { id: string }> = [];
  const meals = nights.flatMap(night => {
    const dinner = dinnerOf(night);
    if (!dinner) return [];
    let plan = planOn(covering, night.day);
    if (!plan) {
      const span = freeSpan(covering, night.day, today);
      plan = { id: mintId(), ...span };
      covering.push(plan);
      newPlans.push({
        ...plan,
        name: nameOf(span),
        planType: 'WEEKLY',
        servings,
        ...(homeId !== null && { homeId }),
      });
    }
    return [
      {
        id: mintId(),
        mealPlanId: plan.id,
        plannedOn: night.day,
        servings,
        ...dinner,
      },
    ];
  });
  return { newPlans, meals };
}
