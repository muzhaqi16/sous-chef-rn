import type { DinnerCandidate } from '#features/mealPlan/domain/dinnerCandidate';
import { foodsLowering } from '#features/mealPlan/domain/dislikedInDinner';
import { useCatalogName } from '#hooks/data/useCatalogName';

/** The disliked foods that put a dinner later, by name in the app's language. */
export function useDislikedNames(dinner: DinnerCandidate): readonly string[] {
  const nameOf = useCatalogName();
  // The catalog may hold one food twice.
  return [...new Set(foodsLowering(dinner).map(nameOf))];
}
