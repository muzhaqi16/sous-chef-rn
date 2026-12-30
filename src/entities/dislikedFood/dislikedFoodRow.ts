import type { DislikedFoodFields } from './dislikedFoodRows.generated';

/** The id the server computes for a person's dislike of a food. */
export const dislikeIdOf = (userId: string, itemId: string): string =>
  `user:${userId}:${itemId}`;

/** A dislike as it shows before its answer. */
export const newDislikedFoodRow = (
  userId: string,
  food: DislikedFoodFields['food'],
): DislikedFoodFields => ({
  id: dislikeIdOf(userId, food.id),
  itemId: food.id,
  food,
  createdAt: new Date().toISOString(),
});
