import React from 'react';
import { useTranslation } from '#i18n';
import { Sheet } from '#components/templates/Sheet';
import { SheetHeader } from '#components/templates/SheetHeader';
import { useOpening } from '#hooks/ui/useOpening';
import type { RecipeTarget } from '#features/recipes/hooks/useOpenCatalogRecipe';
import { RecipePreview } from '#features/recipes/ui/RecipePreview';
import { mealPlanTestIDs } from '#features/mealPlan/testIDs';

interface RecipePreviewSheetProps {
  /** The recipe a row opened; null while none is. */
  recipe: { title: string; target: RecipeTarget } | null;
  adding: boolean;
  /** Back to the picker as it was left. */
  onClose: () => void;
  onAdd: () => void;
}

/**
 * A recipe opened from the add-meal picker, stacked over it: closing it
 * returns to the search as it was, and its confirm plans the recipe.
 */
export const RecipePreviewSheet: React.FC<RecipePreviewSheetProps> = ({
  recipe,
  adding,
  onClose,
  onAdd,
}) => {
  const { t } = useTranslation();
  const opening = useOpening(recipe !== null, recipe);
  const shown = opening?.payload;

  return (
    <Sheet
      mode="action"
      visible={recipe !== null}
      onDismiss={onClose}
      snapPoints={['85%']}
      // Over the picker, which a `switch` would minimize.
      modalOptions={{ stackBehavior: 'push' }}
      header={
        shown ? (
          <SheetHeader
            title={shown.title}
            leading="back"
            onClose={onClose}
            confirm={{
              kind: 'add',
              onPress: onAdd,
              accessibilityLabel: t('labels.addNamed', { name: shown.title }),
              loading: adding,
              testID: mealPlanTestIDs.recipePreviewAddButton,
            }}
          />
        ) : null
      }
    >
      {opening && shown ? (
        <RecipePreview key={opening.id} target={shown.target} />
      ) : null}
    </Sheet>
  );
};
