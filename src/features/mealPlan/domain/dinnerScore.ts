import { daysBetweenKeys } from '#domain/dateKey';
import type { DinnerCandidate } from './dinnerCandidate';
import { foodsLowering } from './dislikedInDinner';

/** Why a dinner was chosen, as its card says it. */
export type DinnerReason =
  | { readonly kind: 'usesExpiring'; readonly itemNames: readonly string[] }
  | { readonly kind: 'ownStars'; readonly stars: number }
  | { readonly kind: 'cookedAgain'; readonly times: number }
  | { readonly kind: 'inPantry' }
  | { readonly kind: 'saved' }
  | { readonly kind: 'wellRated' }
  | { readonly kind: 'new' };

const QUALITY = {
  /** Their shares of the catalog's quality. */
  score: 0.6,
  likes: 0.4,
  /** Likes count by their logarithm, up to this many. */
  mostLikes: 10_000,
  /** What a figure the catalog does not state counts as. */
  unstated: 0.5,
  /** The reviews at which their mean weighs as much as the catalog. */
  reviewsToBalance: 5,
  /** From here a dish is good enough to be chosen for its ratings. */
  wellRated: 0.7,
};

/** What each adds to quality: too little to make a poor recipe a good one. */
const LIFT = {
  fiveStars: 0.4,
  fourStars: 0.25,
  saved: 0.1,
  /** Cooked twice or more, and never rated. */
  cookedAgain: 0.1,
  usesExpiring: 0.15,
  fullCoverage: 0.1,
  /**
   * More than quality, every lift and two disliked foods together, so a recent
   * one comes last.
   */
  recent: -2.5,
};

/**
 * What each food the person doesn't like takes off, for so many at most: more
 * than any one lift but their own stars.
 */
const DISLIKED = { each: 0.2, most: 2 };

const RECENT_DAYS = 14;

/** The share of a recipe the pantry holds that is worth naming. */
const COVERAGE_WORTH_NAMING = 0.5;

function qualityOf(dish: DinnerCandidate): number {
  const score =
    dish.catalogScore === null ? QUALITY.unstated : dish.catalogScore / 100;
  const likes =
    dish.likes === null
      ? QUALITY.unstated
      : Math.log1p(dish.likes) / Math.log1p(QUALITY.mostLikes);
  const stated = Math.min(1, QUALITY.score * score + QUALITY.likes * likes);
  if (dish.averageRating === null) return stated;
  const { reviewsToBalance } = QUALITY;
  return (
    (reviewsToBalance * stated + dish.totalReviews * (dish.averageRating / 5)) /
    (reviewsToBalance + dish.totalReviews)
  );
}

interface Lift {
  readonly value: number;
  readonly reason: DinnerReason;
}

/** What lifts a dish, the most particular first: of two alike, it is the reason. */
function liftsOf(dish: DinnerCandidate): readonly Lift[] {
  const { expiringItemNames, cookedCount, coverage } = dish;
  const stars = dish.personalRating ?? dish.ownReviewRating;
  const lifts: Lift[] = [];
  if (expiringItemNames.length > 0) {
    lifts.push({
      value: LIFT.usesExpiring,
      reason: { kind: 'usesExpiring', itemNames: expiringItemNames },
    });
  }
  if (stars === 5 || stars === 4) {
    lifts.push({
      value: stars === 5 ? LIFT.fiveStars : LIFT.fourStars,
      reason: { kind: 'ownStars', stars },
    });
  }
  if (stars === null && cookedCount >= 2) {
    lifts.push({
      value: LIFT.cookedAgain,
      reason: { kind: 'cookedAgain', times: cookedCount },
    });
  }
  lifts.push({
    value: coverage * LIFT.fullCoverage,
    reason: { kind: 'inPantry' },
  });
  if (dish.isSaved) {
    lifts.push({ value: LIFT.saved, reason: { kind: 'saved' } });
  }
  return lifts;
}

/** How good a choice a dish is: its quality, with what lifts and lowers it. */
export function scoreOf(dish: DinnerCandidate, today: string): number {
  const isRecent = [dish.lastCookedOn, dish.lastPlannedOn].some(
    day => day !== null && daysBetweenKeys(day, today) <= RECENT_DAYS,
  );
  const disliked = Math.min(foodsLowering(dish).length, DISLIKED.most);
  return liftsOf(dish).reduce(
    (score, { value }) => score + value,
    qualityOf(dish) - disliked * DISLIKED.each + (isRecent ? LIFT.recent : 0),
  );
}

/** The main reason a dish was chosen: what lifted it most, else its quality. */
export function dinnerReason(dish: DinnerCandidate): DinnerReason {
  const [first, ...rest] = liftsOf(dish).filter(
    ({ reason }) =>
      reason.kind !== 'inPantry' || dish.coverage >= COVERAGE_WORTH_NAMING,
  );
  if (first) {
    return rest.reduce(
      (most, lift) => (lift.value > most.value ? lift : most),
      first,
    ).reason;
  }
  return { kind: qualityOf(dish) >= QUALITY.wellRated ? 'wellRated' : 'new' };
}
