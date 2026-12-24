import React from 'react';
import { useTranslation } from '#i18n';
import type { RecipeCard } from '#entities/recipe/domain/recipe';
import { RecipePickerRow } from './RecipePickerRow';

interface SavedRecipeRowProps {
  recipe: RecipeCard;
  onOpen: (recipe: { id: string; name: string; imageUrl?: string }) => void;
  onAdd: (recipeId: string) => void;
}

/**
 * One saved recipe in the add-meal sheet, by its card. Search filtering is the
 * PARENT's job — a row rendering `null` still occupies a slot in the list's
 * item count and leaves a blank gap.
 */
export const SavedRecipeRow: React.FC<SavedRecipeRowProps> = ({
  recipe,
  onOpen,
  onAdd,
}) => {
  const { t } = useTranslation('mealPlan');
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
