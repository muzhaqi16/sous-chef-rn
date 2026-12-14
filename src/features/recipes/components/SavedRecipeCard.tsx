import React from 'react';
import type { SavedRecipeListing } from '#entities/recipe/domain/recipe';
import { RecipeCardView, type RecipeCardAction } from './RecipeCardView';
import { recipeTotalMinutes } from '#features/recipes/utils/recipeTime';
import { useTranslation } from '#i18n';

interface SavedRecipeCardProps {
  saved: Pick<SavedRecipeListing, 'recipeId' | 'recipe'>;
  onPress: (recipeId: string) => void;
  onRemove?: (recipeId: string) => void;
}

export const SavedRecipeCard: React.FC<SavedRecipeCardProps> = ({
  saved: { recipe, recipeId },
  onPress,
  onRemove,
}) => {
  const { t } = useTranslation();

  const actions: RecipeCardAction[] = onRemove
    ? [
        {
          key: 'remove',
          icon: 'trash-outline',
          tone: 'error',
          labelKey: 'recipes.removeFromSavedA11y',
          onPress: () => onRemove(recipeId),
        },
      ]
    : [];

  // Null once the recipe is unpublished: the save stays so it can be removed.
  return (
    <RecipeCardView
      name={recipe ? recipe.name : t('errors.resourceGone')}
      imageUrl={recipe?.imageUrl}
      servings={recipe ? recipe.servings : null}
      totalMinutes={recipe ? recipeTotalMinutes(recipe) : null}
      onPress={() => onPress(recipeId)}
      actions={actions}
    />
  );
};
