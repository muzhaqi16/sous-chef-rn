/** The most stars that keep a recipe out of its rater's suggestions and plans. */
const BADLY_RATED_MAX = 2;

/** Whether the person's stars keep a recipe from being suggested to them, as the server keeps it. */
export const isBadlyRated = (stars: number | null): boolean =>
  stars !== null && stars <= BADLY_RATED_MAX;

/** The fewest of the person's stars that outweigh a food they don't like. */
const WELL_RATED_MIN = 4;

/**
 * Whether the person's stars keep a recipe in its place though it needs a food
 * they don't like, as the server decides it.
 */
export const outweighsDislikes = (stars: number | null): boolean =>
  stars !== null && stars >= WELL_RATED_MIN;

/** Whether a rating sent for a recipe lets it be suggested again once dismissed. */
export const liftsDismissal = (stars: number | null | undefined): boolean =>
  stars !== null && stars !== undefined && stars > BADLY_RATED_MAX;

/** Why a recipe is never suggested to the person: they turned it down, or rated it badly. */
export type NeverSuggestedReason = 'dismissed' | 'rated';
