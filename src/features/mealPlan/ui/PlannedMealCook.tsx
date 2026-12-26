import React from 'react';
import { useReviewedMealCook } from '#features/mealPlan/components/useReviewedMealCook';
import type {
  PlannedCook,
  PlannedMealCooking,
} from '#features/mealPlan/hooks/usePlannedMealCook';
import { MarkCookedModal } from '#features/recipes/ui/MarkCookedModal';

interface MealCookProps extends PlannedMealCooking {
  meal: PlannedCook;
}

/**
 * The cook sheet where it plugs in, else the meal's completion, which deducts
 * as it always has.
 */
const MealCook: React.FC<MealCookProps> = ({
  meal,
  visible,
  onClose,
  onComplete,
  onMealChanged,
}) => {
  const reviewed = useReviewedMealCook({
    meal,
    visible,
    onClose,
    onMealChanged,
  });
  return (
    reviewed ?? (
      <MarkCookedModal
        visible={visible}
        recipeName={meal.recipeName}
        defaultServings={meal.defaultServings}
        onClose={onClose}
        onConfirm={onComplete}
      />
    )
  );
};

/**
 * Cooking a planned recipe meal, on every screen that ticks one. Nothing
 * mounts or loads before the first cook: Today, the first screen, hosts it.
 */
export const PlannedMealCook: React.FC<PlannedMealCooking> = ({
  meal,
  ...cooking
}) => (meal ? <MealCook meal={meal} {...cooking} /> : null);
