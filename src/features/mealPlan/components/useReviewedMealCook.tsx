import React from 'react';
import { useFeatureFlag } from '#hooks/settings/useFeatureFlag';
import { RecipeCookFlow } from '#features/recipes/ui/RecipeCookFlow';
import { useRecipeCookingActions } from '#features/recipes/hooks/useRecipeCookingActions';
import { useUsesWithoutAccount } from '#store/useAppStore';
import type { PlannedCook } from './PlannedMealCook';

interface ReviewedMealCookProps {
  meal: PlannedCook | null;
  visible: boolean;
  onClose: () => void;
  onMealChanged: () => void;
}

/**
 * The recipe's own reviewed cook of a planned meal, completing the meal in the
 * same write; null with `pantryTrackingFoundation` off. Without an account the
 * review is what draws on the pantry, so it is always there.
 */
export function useReviewedMealCook(props: ReviewedMealCookProps) {
  const reviewed = useFeatureFlag('pantryTrackingFoundation');
  const withoutAccount = useUsesWithoutAccount();
  return reviewed || withoutAccount ? <ReviewedMealCook {...props} /> : null;
}

const ReviewedMealCook: React.FC<ReviewedMealCookProps> = ({
  meal,
  visible,
  onClose,
  onMealChanged,
}) => {
  const cooking = useRecipeCookingActions({
    recipeId: meal?.recipeId,
    plannedMeal: meal ? { id: meal.id } : null,
    onMealChanged,
  });
  return (
    <RecipeCookFlow
      visible={visible}
      onClose={onClose}
      cooking={cooking}
      recipeName={meal?.recipeName ?? ''}
      defaultServings={meal?.defaultServings ?? 1}
    />
  );
};
