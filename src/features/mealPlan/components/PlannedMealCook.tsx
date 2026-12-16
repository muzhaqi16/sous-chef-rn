import React from 'react';
import { MarkCookedModal } from '#features/recipes/ui/MarkCookedModal';
import { useReviewedMealCook } from './useReviewedMealCook';

/** The planned meal a cook from the plan completes. */
export interface PlannedCook {
  id: string;
  recipeId: string;
  recipeName: string;
  defaultServings: number;
}

interface PlannedMealCookProps {
  /** Kept after the sheet closes: the review that follows still cooks it. */
  meal: PlannedCook | null;
  visible: boolean;
  onClose: () => void;
  /** Completes the meal and lets the server deduct, as the plan did before. */
  onComplete: (input: {
    servings: number;
    shouldDeductFromPantry: boolean;
    notes?: string;
  }) => void;
  /** Shows the plan as it now stands after another change to the meal. */
  onMealChanged: () => void;
}

/**
 * Cooking a planned recipe meal: the reviewed cook where it plugs in, else the
 * meal's completion, which deducts as it always has.
 */
export const PlannedMealCook: React.FC<PlannedMealCookProps> = ({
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
        recipeName={meal?.recipeName ?? ''}
        defaultServings={meal?.defaultServings ?? 1}
        wholeServings
        onClose={onClose}
        onConfirm={onComplete}
      />
    )
  );
};
