import { daysBetweenKeys } from '#domain/dateKey';
import { isBadlyRated } from '#entities/recipe/domain/ratings';
import type { RecipeCategory } from '#entities/recipe/domain/recipeCategories';
import type { DinnerCandidate } from './dinnerCandidate';
import { scoreOf } from './dinnerScore';

/** A night whose dinner is settled. */
export interface FilledNight {
  /** Its day, as a `LocalDate` key. */
  readonly day: string;
  readonly recipeId: string | null;
  readonly mainKindId: string | null;
}

export interface DinnerAnswers {
  /** The nights to fill, as `LocalDate` keys. */
  readonly nights: readonly string[];
  /** The longest a dinner may take; null for any time. */
  readonly maxMinutes: number | null;
  readonly today: string;
  /** The dinners already on nearby nights, which the variety rules count. */
  readonly filled?: readonly FilledNight[];
  /** The recipes swapped away. */
  readonly without?: ReadonlySet<string>;
}

export interface ProposedNight {
  readonly day: string;
  /** Null when no recipe fits the night. */
  readonly dinner: DinnerCandidate | null;
}

const DINNER_CATEGORIES: ReadonlySet<RecipeCategory> = new Set([
  'DINNER',
  'MAIN_COURSE',
]);

/** The most nights of a week one meat or fish is on. */
const MAX_NIGHTS_PER_MEAT = 2;

/** The dishes that may be proposed, the best first; ties go by recipe id. */
function rank(
  dishes: readonly DinnerCandidate[],
  { maxMinutes, without, filled = [], today }: DinnerAnswers,
): DinnerCandidate[] {
  const taken = new Set(filled.map(night => night.recipeId));
  return dishes
    .filter(
      ({ recipe, category, personalRating, ownReviewRating }) =>
        category !== null &&
        DINNER_CATEGORIES.has(category) &&
        // A dish that states no time cannot be said to fit a limit.
        (maxMinutes === null ||
          (recipe.totalTimeMinutes !== null &&
            recipe.totalTimeMinutes <= maxMinutes)) &&
        !isBadlyRated(personalRating) &&
        !isBadlyRated(ownReviewRating) &&
        !without?.has(recipe.id) &&
        !taken.has(recipe.id),
    )
    .map(dish => ({ dish, score: scoreOf(dish, today) }))
    .sort(
      (a, b) =>
        b.score - a.score || (a.dish.recipe.id < b.dish.recipe.id ? -1 : 1),
    )
    .map(({ dish }) => dish);
}

/**
 * The dishes by night, each on the earliest night it can have; null when every
 * order puts one meat on two nights in a row.
 */
function layOut(
  dishes: readonly DinnerCandidate[],
  nights: readonly string[],
  filled: readonly FilledNight[],
): ReadonlyMap<string, DinnerCandidate> | null {
  const [dish, ...rest] = dishes;
  if (!dish) return new Map();
  const { mainKindId } = dish;
  for (const day of nights) {
    const isNextToItself =
      mainKindId !== null &&
      filled.some(
        night =>
          night.mainKindId === mainKindId &&
          Math.abs(daysBetweenKeys(night.day, day)) <= 1,
      );
    if (isNextToItself) continue;
    const others = layOut(
      rest,
      nights.filter(night => night !== day),
      [...filled, { day, recipeId: dish.recipe.id, mainKindId }],
    );
    if (others) return new Map([[day, dish], ...others]);
  }
  return null;
}

/**
 * A dinner for each night: the best dishes that make a varied week, or none
 * where too few fit. The same input gives the same week.
 */
export function planDinners(
  candidates: readonly DinnerCandidate[],
  answers: DinnerAnswers,
): readonly ProposedNight[] {
  const { filled = [] } = answers;
  const nights = [...answers.nights].sort();
  const chosen: DinnerCandidate[] = [];
  let week: ReadonlyMap<string, DinnerCandidate> = new Map();
  for (const dish of rank(candidates, answers)) {
    if (chosen.length === nights.length) break;
    if (chosen.some(({ recipe }) => recipe.id === dish.recipe.id)) continue;
    const nightsWithIt = [...filled, ...chosen].filter(
      ({ mainKindId }) => mainKindId !== null && mainKindId === dish.mainKindId,
    ).length;
    if (nightsWithIt >= MAX_NIGHTS_PER_MEAT) continue;
    const laidOut = layOut([...chosen, dish], nights, filled);
    if (!laidOut) continue;
    chosen.push(dish);
    week = laidOut;
  }
  return nights.map(day => ({ day, dinner: week.get(day) ?? null }));
}
