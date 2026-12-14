import { useState } from 'react';
import type { MealType } from '#entities/mealPlan/domain/mealPlan';
import { AddToMealPlanSheet } from '#features/mealPlan/components/AddToMealPlanSheet/AddToMealPlanSheet';

interface Options {
  recipeId: string;
  initialMealType?: MealType;
}

/**
 * Public entry point to the "add this recipe to a meal plan" sheet. The sheet
 * itself reads mealPlan's private hooks, so other features take this instead —
 * top-level `hooks/` is a feature's public surface, `components/` is not.
 */
export const useAddToMealPlanSheet = ({
  recipeId,
  initialMealType,
}: Options) => {
  const [visible, setVisible] = useState(false);

  return {
    open: () => setVisible(true),
    element: (
      <AddToMealPlanSheet
        visible={visible}
        onClose={() => setVisible(false)}
        recipeId={recipeId}
        initialMealType={initialMealType}
      />
    ),
  };
};
