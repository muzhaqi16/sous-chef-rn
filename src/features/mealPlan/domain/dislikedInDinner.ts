import type { DislikedFood } from '#entities/dislikedFood/domain/dislikedFood';
import {
  standsInFor,
  type FoodStack,
} from '#entities/pantryItem/domain/foodStacks';
import { outweighsDislikes } from '#entities/recipe/domain/ratings';
import type { DishLine } from '#entities/recipe/domain/recipe';
import type { DinnerCandidate } from './dinnerCandidate';

/**
 * The disliked foods a recipe's lines need, each once, as the server counts
 * them: pantry basics too, never an optional line. A line counts for the
 * broadest one it is a kind of, so a food and a kind of it are one.
 */
export function dislikedFoodsIn(
  lines: readonly DishLine[],
  disliked: readonly DislikedFood[],
): readonly DislikedFood[] {
  const byId = new Map(disliked.map(food => [food.id, food]));
  const needed = lines.flatMap(({ isOptional, item }) => {
    if (isOptional || !item) return [];
    const broadest = [item.id, ...item.broaderFoodIds]
      .flatMap(id => byId.get(id) ?? [])
      .at(-1);
    return broadest ? [broadest] : [];
  });
  return [...new Set(needed)];
}

type Judged = Pick<
  DinnerCandidate,
  'dislikedFoods' | 'personalRating' | 'ownReviewRating'
>;

const NONE: readonly DislikedFood[] = [];

/**
 * The disliked foods that put a dinner later: none once the person's own stars
 * outweigh them.
 */
export const foodsLowering = ({
  dislikedFoods,
  personalRating,
  ownReviewRating,
}: Judged): readonly DislikedFood[] =>
  outweighsDislikes(personalRating ?? ownReviewRating) ? NONE : dislikedFoods;

/**
 * The stacks worth using up in a dinner: in one a dislike puts later, none of a
 * disliked food.
 */
export const worthUsingUp = <
  S extends Pick<FoodStack, 'itemId' | 'foodId' | 'broaderFoodIds'>,
>(
  stacks: readonly S[],
  dish: Judged,
  disliked: readonly DislikedFood[],
): readonly S[] =>
  foodsLowering(dish).length === 0
    ? stacks
    : stacks.filter(
        stack => !disliked.some(({ id }) => standsInFor(stack, id)),
      );
