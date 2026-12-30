import type { ApolloCache } from '@apollo/client';
import type { DislikedFoodFields } from '#entities/dislikedFood/dislikedFoodRows.generated';
import { heldFoodIn } from './restrictionRow';

/** The id the server computes for a person's dislike of a food. */
export const dislikeIdOf = (userId: string, itemId: string): string =>
  `user:${userId}:${itemId}`;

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
  if (!food) return undefined;
  return {
    id: dislikeIdOf(userId, itemId),
    itemId,
    food,
    createdAt: new Date().toISOString(),
  };
}
