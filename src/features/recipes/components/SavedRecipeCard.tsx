import React from 'react';
import { deleteAction } from '#components/organisms/SwipeableItem/commonActions';
import type { SwipeableRef } from '#components/organisms/SwipeableItem/types';
import type { SavedRecipeListing } from '#entities/recipe/domain/recipe';
import type { MatchVerdict } from '#features/recipes/domain/pantryMatch';
import { matchCard } from '#features/recipes/utils/matchCard';
import { RecipeCardView } from './RecipeCardView';
import { recipeTotalMinutes } from '#features/recipes/utils/recipeTime';
import { useTranslation } from '#i18n';

interface SavedRecipeCardProps {
  saved: Pick<SavedRecipeListing, 'recipeId' | 'recipe'>;
  /** What the pantry covers of it; undefined while that is not answered. */
  match?: MatchVerdict;
  onPress: (recipeId: string) => void;
  onRemove: () => void;
  onSwipeableWillOpen?: (ref: SwipeableRef) => void;
}

export const SavedRecipeCard: React.FC<SavedRecipeCardProps> = ({
  saved: { recipe, recipeId },
  match,
  onPress,
  onRemove,
  onSwipeableWillOpen,
}) => {
  const { t } = useTranslation('recipes');
  const judgedFor = match && match !== 'leftOut' ? match.servings : null;

  // Null once the recipe is unpublished: the save stays so it can be removed.
  return (
    <RecipeCardView
      recipeId={recipeId}
      name={recipe ? recipe.name : t('errors.resourceGone')}
      imageUrl={recipe?.imageUrl}
      servings={recipe ? judgedFor ?? recipe.servings : null}
      totalMinutes={recipe ? recipeTotalMinutes(recipe) : null}
      {...(recipe && match !== undefined ? matchCard(match, t) : {})}
      onPress={() => onPress(recipeId)}
      actions={[deleteAction(t('recipes.removeFromSaved'), onRemove)]}
      onSwipeableWillOpen={onSwipeableWillOpen}
    />
  );
};
