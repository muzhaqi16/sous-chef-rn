import type { DaySpan } from '#domain/dateKey';

/**
 * Whether `today` (a `LocalDate` key) is one of the plan's days. Keys of one
 * format order as their days do; compared as instants, a date-only last day
 * would end at its own midnight and the plan would lapse a day early.
 */
export function isPlanActiveOn(plan: DaySpan, today: string): boolean {
  return plan.startsOn <= today && plan.endsOn >= today;
}

/**
 * Active (latest-starting, then the first listed) beats the nearest upcoming;
 * else `null`.
 */
export function resolveCurrentMealPlan<T extends DaySpan>(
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
export const planToOpen = <T extends DaySpan>(
  plans: readonly T[],
  today: string,
): T | null => resolveCurrentMealPlan(plans, today) ?? plans[0] ?? null;

/**
 * Whether a plan picked on `pickedOn` is still the one to show: while it covers
 * today, and for the rest of the day it was picked on when it does not.
 */
export const isPickCurrent = (
  plan: DaySpan,
  pickedOn: string | null,
  today: string,
): boolean => isPlanActiveOn(plan, today) || pickedOn === today;
