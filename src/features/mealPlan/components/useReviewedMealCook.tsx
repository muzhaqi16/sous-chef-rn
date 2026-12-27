import React from 'react';
import { useFeatureFlag } from '#hooks/settings/useFeatureFlag';
import { CookMealSheet } from '#features/recipes/ui/CookMealSheet';
import { useUsesWithoutAccount } from '#store/useAppStore';
import type { PlannedCook } from '#features/mealPlan/hooks/usePlannedMealCook';

interface ReviewedMealCookProps {
  meal: PlannedCook;
  visible: boolean;
  onClose: () => void;
  onMealChanged: () => void;
}

/**
 * The cook sheet of a planned meal, completing the meal in the same write; null
 * with `pantryTrackingFoundation` off. Without an account the sheet is what
 * draws on the pantry, so it is always there.
 */
export function useReviewedMealCook(props: ReviewedMealCookProps) {
  const reviewed = useFeatureFlag('pantryTrackingFoundation');
  const withoutAccount = useUsesWithoutAccount();
  return reviewed || withoutAccount ? <CookMealSheet {...props} /> : null;
}
