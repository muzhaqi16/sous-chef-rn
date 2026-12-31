import { addMonths } from 'date-fns';
import {
  addDaysToKey,
  daysBetweenKeys,
  fromDateKey,
  toDateKey,
  type DaySpan,
} from '#domain/dateKey';
import type { MealPlanType } from '#entities/mealPlan/domain/mealPlan';

/** The kinds of plan a person makes by hand, each of a set length. */
export type NewPlanType = Extract<MealPlanType, 'WEEKLY' | 'MONTHLY'>;

export const NEW_PLAN_TYPES: readonly NewPlanType[] = ['WEEKLY', 'MONTHLY'];

/**
 * A new plan's days: a week runs seven, and a month to the day before the same
 * day next month.
 */
export function newPlanSpan(startsOn: string, planType: NewPlanType): DaySpan {
  switch (planType) {
    case 'WEEKLY':
      return { startsOn, endsOn: addDaysToKey(startsOn, 6) };
    case 'MONTHLY': {
      const sameDayNextMonth = addMonths(fromDateKey(startsOn), 1);
      return {
        startsOn,
        endsOn: addDaysToKey(toDateKey(sameDayNextMonth), -1),
      };
    }
  }
}

/** As many days as `plan` runs, from another first day. */
export const sameLengthFrom = (plan: DaySpan, startsOn: string): DaySpan => ({
  startsOn,
  endsOn: addDaysToKey(startsOn, daysBetweenKeys(plan.startsOn, plan.endsOn)),
});

/** A copy's days, `offset` days on from the day after `plan` ends. */
export const copySpan = (plan: DaySpan, offset: number): DaySpan =>
  sameLengthFrom(plan, addDaysToKey(plan.endsOn, 1 + offset));
