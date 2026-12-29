import React from 'react';
import type { Recipe } from '#entities/recipe/domain/recipe';
import type { MatchVerdict } from '#features/recipes/domain/pantryMatch';
import { matchCard } from '#features/recipes/ui/matchCard';
import { useTranslation } from '#i18n';
import { RecipeCardView, type RecipeCardAction } from './RecipeCardView';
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
  onEdit?: (id: string) => void;
  onDelete?: (id: string) => void;
}

export const MyRecipeCard: React.FC<MyRecipeCardProps> = ({
  recipe,
  match,
  onPress,
  onEdit,
  onDelete,
}) => {
  const { t } = useTranslation('recipes');
  const actions: RecipeCardAction[] = [];
  if (onEdit) {
    actions.push({
      key: 'edit',
      icon: 'create-outline',
      tone: 'textSecondary',
      labelKey: 'recipes.editRecipeA11y',
      onPress: () => onEdit(recipe.id),
    });
  }
  if (onDelete) {
    actions.push({
      key: 'delete',
      icon: 'trash-outline',
      tone: 'error',
      labelKey: 'recipes.deleteRecipeA11y',
      onPress: () => onDelete(recipe.id),
    });
  }

  return (
    <RecipeCardView
      name={recipe.name}
      imageUrl={recipe.imageUrl}
      servings={recipe.servings}
      totalMinutes={recipeTotalMinutes(recipe)}
      {...(match === undefined ? {} : matchCard(match, t))}
      onPress={() => onPress(recipe.id)}
      actions={actions}
    />
  );
};
