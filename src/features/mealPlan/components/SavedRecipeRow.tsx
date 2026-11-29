import React from 'react';
import { useFragment } from '@apollo/client/react';
import { useTranslation } from '#i18n';
import type { SavedRecipeNode } from '#features/recipes/screens/useSavedRecipes';
import { RecipePickerRow } from './RecipePickerRow';
import { SavedRecipeRow_SavedRecipeFragmentDoc } from './SavedRecipeRow.generated';

interface SavedRecipeRowProps {
  savedRecipeRef: SavedRecipeNode;
  onOpen: (recipe: { id: string; name: string; imageUrl?: string }) => void;
  onAdd: (recipeId: string) => void;
}

/**
 * One saved recipe in the add-meal sheet, read through its own fragment so it
 * stays independent of the recipes feature's internals. Search filtering is
 * the PARENT's job — a row rendering `null` still occupies a slot in the
 * list's item count and leaves a blank gap.
 */
export const SavedRecipeRow: React.FC<SavedRecipeRowProps> = ({
  savedRecipeRef,
  onOpen,
  onAdd,
}) => {
  const { t } = useTranslation();
  const { data, complete } = useFragment({
    fragment: SavedRecipeRow_SavedRecipeFragmentDoc,
    fragmentName: 'SavedRecipeRow_savedRecipe',
    from: savedRecipeRef,
  });

  const recipe = complete ? data.recipe : null;
  // An unpublished recipe cannot be planned; the sheet filters it out first.
  if (!recipe) return null;
  // As a recipe card's line, so saved rows and search results read alike.
  const meta = [
    recipe.totalTimeMinutes
      ? t('labels.min', { count: recipe.totalTimeMinutes })
      : null,
    recipe.servings
      ? t('labels.servingsCount', { count: recipe.servings })
      : null,
  ].filter(Boolean);
  return (
    <RecipePickerRow
      title={recipe.name}
      subtitle={meta.length > 0 ? meta.join(' • ') : undefined}
      imageUrl={recipe.imageUrl}
      onOpen={() =>
        onOpen({
          id: recipe.id,
          name: recipe.name,
          imageUrl: recipe.imageUrl ?? undefined,
        })
      }
      onAdd={() => onAdd(recipe.id)}
    />
  );
};
