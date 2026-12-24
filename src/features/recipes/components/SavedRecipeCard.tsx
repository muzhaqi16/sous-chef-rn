import React from 'react';
import type { SavedRecipeListing } from '#entities/recipe/domain/recipe';
import type { SavedVerdict } from '#features/recipes/domain/savedMatch';
import { savedMatchStatus } from '#features/recipes/ui/savedMatchStatus';
import { RecipeCardView, type RecipeCardAction } from './RecipeCardView';
import { recipeTotalMinutes } from '#features/recipes/utils/recipeTime';
import { useTranslation } from '#i18n';

interface SavedRecipeCardProps {
  saved: Pick<SavedRecipeListing, 'recipeId' | 'recipe'>;
  /** What the pantry covers of it; undefined while that is not answered. */
  match?: SavedVerdict;
  onPress: (recipeId: string) => void;
  onRemove?: (recipeId: string) => void;
}

export const SavedRecipeCard: React.FC<SavedRecipeCardProps> = ({
  saved: { recipe, recipeId },
  match,
  onPress,
  onRemove,
}) => {
  const { t } = useTranslation('recipes');
  const judgedFor = match && match !== 'leftOut' ? match.servings : null;

  const actions: RecipeCardAction[] = onRemove
    ? [
        {
          key: 'remove',
          icon: 'trash-outline',
          tone: 'error',
          labelKey: 'recipes.removeFromSaved',
          onPress: () => onRemove(recipeId),
        },
      ]
    : [];

  // Null once the recipe is unpublished: the save stays so it can be removed.
  return (
    <RecipeCardView
      name={recipe ? recipe.name : t('errors.resourceGone')}
      imageUrl={recipe?.imageUrl}
      servings={recipe ? judgedFor ?? recipe.servings : null}
      totalMinutes={recipe ? recipeTotalMinutes(recipe) : null}
      match={
        recipe && match !== undefined ? savedMatchStatus(match, t) : undefined
      }
      onPress={() => onPress(recipeId)}
      actions={actions}
    />
  );
};
