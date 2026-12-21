import React, { useState } from 'react';
import { PasteIngredientsSheet } from '#features/recipes/components/recipeForm/PasteIngredientsSheet';
import type { PastedIngredient } from '#features/recipes/utils/pastedIngredients';
import { useFeatureFlag } from '#hooks/settings/useFeatureFlag';
import { offerAccount } from '#services/auth/accountOffer';
import { useUsesWithoutAccount } from '#store/useAppStore';

interface IngredientPasteOptions {
  /** How many more ingredients the recipe can hold. */
  room: number;
  onPasted: (rows: PastedIngredient[]) => void;
}

/**
 * Pasting ingredient lines: the action that opens the sheet, and the sheet;
 * null where the build or the server switches pasting off.
 */
export function useIngredientPasteSheet({
  room,
  onPasted,
}: IngredientPasteOptions): {
  open: () => void;
  sheet: React.ReactElement;
} | null {
  const enabled = useFeatureFlag('ingredientPaste');
  const withoutAccount = useUsesWithoutAccount();
  const [visible, setVisible] = useState(false);
  if (!enabled) return null;
  return {
    // The server reads the lines, so the sheet could only refuse them.
    open: withoutAccount ? () => offerAccount() : () => setVisible(true),
    sheet: (
      <PasteIngredientsSheet
        visible={visible}
        onDismiss={() => setVisible(false)}
        room={room}
        onPasted={onPasted}
      />
    ),
  };
}
