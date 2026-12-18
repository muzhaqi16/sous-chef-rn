import { addDaysToKey, daysBetweenKeys, type DaySpan } from '#domain/dateKey';
import { weekOf } from '#domain/week';
import type {
  MealReference,
  MealType,
} from '#entities/mealPlan/domain/mealPlan';
import type { DinnerCandidate } from './dinnerCandidate';
import { planDinners, type FilledNight } from './planDinners';

/** What the person is asked before a week is chosen. */
export interface PlannerAnswers {
  /** The nights to fill, as `LocalDate` keys. */
  readonly nights: readonly string[];
  readonly people: number;
  /** The longest a dinner may take; null for any time. */
  readonly maxMinutes: number | null;
}

/** A dinner the person chose for a night themselves. */
export interface PickedDinner {
  readonly meal: MealReference;
  readonly mealType: MealType;
  /** Its recipe's meat or fish, where the device holds the recipe. */
  readonly mainKindId: string | null;
}

/** One chosen night: a dinner proposed, one picked by hand, or none yet. */
export type WeekNight = { readonly day: string } & (
  | { readonly kind: 'proposed'; readonly dinner: DinnerCandidate }
  | { readonly kind: 'picked'; readonly picked: PickedDinner }
  | { readonly kind: 'open' }
);

/** A week of dinners nobody has accepted yet. */
export interface DinnerWeek {
  readonly nights: readonly WeekNight[];
  /** How many times the person asked for another dinner. */
  readonly swaps: number;
  /** The recipes swapped away, which this plan never proposes again. */
  readonly without: ReadonlySet<string>;
}

/** What a week is chosen from, read once so that it does not move on screen. */
export interface WeekBasis {
  readonly candidates: readonly DinnerCandidate[];
  /** The dinners already planned on the days around it. */
  readonly planned: readonly FilledNight[];
  readonly maxMinutes: number | null;
  readonly today: string;
}

/**
 * The days of the week holding `day` that are still to come: this week's when
 * that week is over.
 */
export function plannableSpan(day: string, today: string): DaySpan {
  const week = weekOf(day);
  const { startsOn, endsOn } = week.endsOn < today ? weekOf(today) : week;
  return { startsOn: startsOn < today ? today : startsOn, endsOn };
}

/** Each day of `span`, as `LocalDate` keys. */
export const daysIn = ({ startsOn, endsOn }: DaySpan): readonly string[] =>
  Array.from({ length: daysBetweenKeys(startsOn, endsOn) + 1 }, (_, index) =>
    addDaysToKey(startsOn, index),
  );

/** A span with the day before and after, whose meat its first and last heed. */
export const daysAround = ({ startsOn, endsOn }: DaySpan): DaySpan => ({
  startsOn: addDaysToKey(startsOn, -1),
  endsOn: addDaysToKey(endsOn, 1),
});

const recipeIdOf = (meal: MealReference): string | null =>
  'recipeId' in meal ? meal.recipeId : null;

const settledNights = (nights: readonly WeekNight[]): FilledNight[] =>
  nights.flatMap((night): FilledNight[] => {
    const { day } = night;
    switch (night.kind) {
      case 'proposed': {
        const { recipe, mainKindId } = night.dinner;
        return [{ day, recipeId: recipe.id, mainKindId }];
      }
      case 'picked': {
        const { meal, mainKindId } = night.picked;
        return [{ day, recipeId: recipeIdOf(meal), mainKindId }];
      }
      case 'open':
        return [];
    }
  });

/** `days` filled around the nights already settled, which stay as they are. */
function fillDays(
  days: readonly string[],
  settled: readonly WeekNight[],
  without: ReadonlySet<string>,
  { candidates, planned, maxMinutes, today }: WeekBasis,
): readonly WeekNight[] {
  const proposed = planDinners(candidates, {
    nights: days,
    maxMinutes,
    today,
    filled: [...planned, ...settledNights(settled)],
    without,
  }).map(
    ({ day, dinner }): WeekNight =>
      dinner ? { day, kind: 'proposed', dinner } : { day, kind: 'open' },
  );
  return [...settled, ...proposed].sort((a, b) => (a.day < b.day ? -1 : 1));
}

/**
 * A dinner for each of `days`. Asked again after the answers changed, the
 * nights picked by hand stay, and what was swapped away stays away.
 */
export function proposeWeek(
  days: readonly string[],
  basis: WeekBasis,
  previous: DinnerWeek | null,
): DinnerWeek {
  const picked = (previous?.nights ?? []).filter(
    night => night.kind === 'picked' && days.includes(night.day),
  );
  const without = previous?.without ?? new Set<string>();
  const open = days.filter(day => picked.every(night => night.day !== day));
  return {
    nights: fillDays(open, picked, without, basis),
    swaps: previous?.swaps ?? 0,
    without,
  };
}

/** Another dinner for one night; it opens when no other recipe fits it. */
export function swapDinner(
  week: DinnerWeek,
  day: string,
  basis: WeekBasis,
): DinnerWeek {
  const swapped = week.nights.find(night => night.day === day);
  if (swapped?.kind !== 'proposed') return week;
  const without = new Set([...week.without, swapped.dinner.recipe.id]);
  const others = week.nights.filter(night => night.day !== day);
  return {
    nights: fillDays([day], others, without, basis),
    swaps: week.swaps + 1,
    without,
  };
}

/** The person's own choice on one night. */
export const pickDinner = (
  week: DinnerWeek,
  day: string,
  picked: PickedDinner,
): DinnerWeek => ({
  ...week,
  nights: week.nights.map(night =>
    night.day === day ? { day, kind: 'picked', picked } : night,
  ),
});
