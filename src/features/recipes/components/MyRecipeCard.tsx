import React from 'react';
import {
  deleteAction,
  editAction,
} from '#components/organisms/SwipeableItem/commonActions';
import type { SwipeableRef } from '#components/organisms/SwipeableItem/types';
import type { Recipe } from '#entities/recipe/domain/recipe';
import type { MatchVerdict } from '#features/recipes/domain/pantryMatch';
import { matchCard } from '#features/recipes/utils/matchCard';
import { useTranslation } from '#i18n';
import { RecipeCardView } from './RecipeCardView';
import { recipeTotalMinutes } from '#features/recipes/utils/recipeTime';

interface MyRecipeCardProps {
  recipe: Pick<
    Recipe,
    | 'id'
    | 'name'
    | 'imageUrl'
    | 'servings'
    | 'prepTimeMinutes'
    | 'cookTimeMinutes'
    | 'totalTimeMinutes'
  >;
  /** What the pantry covers of it; undefined while that is not answered. */
  match?: MatchVerdict;
  onPress: (id: string) => void;
  onEdit: (id: string) => void;
  onDelete: () => void;
  onSwipeableWillOpen?: (ref: SwipeableRef) => void;
}

export const MyRecipeCard: React.FC<MyRecipeCardProps> = ({
  recipe,
  match,
  onPress,
  onEdit,
  onDelete,
  onSwipeableWillOpen,
}) => {
  const { t } = useTranslation('recipes');

  return (
    <RecipeCardView
      recipeId={recipe.id}
      name={recipe.name}
      imageUrl={recipe.imageUrl}
      servings={recipe.servings}
      totalMinutes={recipeTotalMinutes(recipe)}
      {...(match === undefined ? {} : matchCard(match, t))}
      onPress={() => onPress(recipe.id)}
      actions={[
        editAction(t('labels.edit'), () => onEdit(recipe.id)),
        { ...deleteAction(t('labels.delete'), onDelete), haptic: false },
      ]}
      onSwipeableWillOpen={onSwipeableWillOpen}
    />
  );
};
