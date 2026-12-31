import { dislikedFoodsNow } from '#entities/dislikedFood/dislikedFoodData';
import { lastPlannedDaysNow } from '#entities/mealPlan/mealPlanData';
import { readPantryItemsIn } from '#entities/pantryItem/pantryItemData';
import {
  recipesNeverSuggestedNow,
  savedDishesNow,
} from '#entities/recipe/recipeData';
import {
  suitsByTags,
  type AvoidedByTag,
} from '#features/mealPlan/domain/dietaryFit';
import type { DinnerCandidate } from '#features/mealPlan/domain/dinnerCandidate';
import { savedDinner } from '#features/mealPlan/domain/savedDinner';
import { heldReplica } from '#replica/heldReplica';

/**
 * The person's saved recipes to choose dinners from, as the device holds them
 * now, but those never to be suggested them: read once, so a week on screen
 * does not move under the person.
 */
export function savedDinnersNow({
  userId,
  pantryId,
  restrictions,
  today,
}: {
  userId: string;
  /** The pantry whose food counts; null with none. */
  pantryId: string | null;
  /** What the dinners must respect, by what the recipes' tags say. */
  restrictions: readonly AvoidedByTag[];
  today: string;
}): readonly DinnerCandidate[] {
  const store = heldReplica();
  const stacks = store && pantryId ? readPantryItemsIn(store, pantryId) : [];
  const disliked = dislikedFoodsNow();
  const lastPlanned = lastPlannedDaysNow();
  const neverSuggested = recipesNeverSuggestedNow(userId);
  return savedDishesNow(userId)
    .filter(
      dish =>
        !neverSuggested.has(dish.recipe.id) && suitsByTags(dish, restrictions),
    )
    .map(dish =>
      savedDinner(dish, {
        stacks,
        disliked,
        lastPlannedOn: lastPlanned.get(dish.recipe.id) ?? null,
        today,
      }),
    );
}
