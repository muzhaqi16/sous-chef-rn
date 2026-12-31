import type { ApolloCache } from '@apollo/client';
import { DIETARY_RESTRICTION_TABLE } from '#entities/account/accountRows.generated';
import type { DislikedFoodFields } from '#entities/dislikedFood/dislikedFoodRows.generated';
import { heldRow } from '#replica/useRow';
import { heldFoodIn } from './restrictionRow';

/** The id the server computes for a person's dislike of a food. */
export const dislikeIdOf = (userId: string, itemId: string): string =>
  `user:${userId}:${itemId}`;

const dislikedFoodRow = (
  userId: string,
  food: DislikedFoodFields['food'],
): DislikedFoodFields => ({
  id: dislikeIdOf(userId, food.id),
  itemId: food.id,
  food,
  createdAt: new Date().toISOString(),
});

/**
 * A dislike as it shows before its answer; none for a food the cache has never
 * read, whose name only the feed can give.
 */
export function newDislikedFoodRow(
  cache: ApolloCache,
  userId: string,
  itemId: string,
): DislikedFoodFields | undefined {
  const food = heldFoodIn(cache, itemId);
  return food ? dislikedFoodRow(userId, food) : undefined;
}

/** The dislike an avoided food moves to, named as its restriction's row names it. */
export function movedFoodRow(
  userId: string,
  restrictionId: string,
): DislikedFoodFields | undefined {
  const food = heldRow(DIETARY_RESTRICTION_TABLE, restrictionId)?.item;
  return food ? dislikedFoodRow(userId, food) : undefined;
}
