import React from 'react';
import { MarkCookedModal } from '#features/recipes/ui/MarkCookedModal';
import { IngredientMatchingSheet } from '#features/recipes/components/modals/IngredientMatchingSheet';
import type { useRecipeCookingActions } from '#features/recipes/hooks/useRecipeCookingActions';
import { useUsesWithoutAccount } from '#store/useAppStore';

type RecipeCooking = Pick<
  ReturnType<typeof useRecipeCookingActions>,
  | 'handleMarkAsCooked'
  | 'handleSkipReview'
  | 'handleConfirmReview'
  | 'handleRecordWithoutDeducting'
  | 'ingredientMatching'
>;

interface RecipeCookFlowProps {
  /** The cook sheet; the review opens after it, as the cook asks. */
  visible: boolean;
  onClose: () => void;
  cooking: RecipeCooking;
  recipeName: string;
  defaultServings: number;
}

/**
 * Cooking a planned recipe meal: servings and deduction first, then each draw
 * reviewed stack by stack, over `useRecipeCookingActions`.
 */
export const RecipeCookFlow: React.FC<RecipeCookFlowProps> = ({
  visible,
  onClose,
  cooking: {
    handleMarkAsCooked,
    handleSkipReview,
    handleConfirmReview,
    handleRecordWithoutDeducting,
    ingredientMatching,
  },
  recipeName,
  defaultServings,
}) => {
  const withoutAccount = useUsesWithoutAccount();
  return (
    <>
      <MarkCookedModal
        visible={visible}
        recipeName={recipeName}
        defaultServings={defaultServings}
        onClose={onClose}
        onConfirm={handleMarkAsCooked}
        hasPantry={ingredientMatching.hasPantry}
      />
      <IngredientMatchingSheet
        visible={ingredientMatching.isSheetVisible}
        editableMatches={ingredientMatching.editableMatches}
        matchSummary={ingredientMatching.matchSummary}
        onUpdate={ingredientMatching.updateMatch}
        onConfirm={handleConfirmReview}
        onSkip={withoutAccount ? undefined : handleSkipReview}
        onRecordOnly={handleRecordWithoutDeducting}
        onClose={ingredientMatching.closeSheet}
        confirmLoading={ingredientMatching.confirmLoading}
      />
    </>
  );
};
