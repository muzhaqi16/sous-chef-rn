import React from 'react';
import type { RecipeRow } from '#entities/recipe/recipeRows.generated';
import { RecipeCardView, type RecipeCardAction } from './RecipeCardView';
import { recipeTotalMinutes } from '#features/recipes/utils/recipeTime';

interface MyRecipeCardProps {
  recipe: Pick<
    RecipeRow,
    | 'id'
    | 'name'
    | 'imageUrl'
    | 'servings'
    | 'prepTimeMinutes'
    | 'cookTimeMinutes'
    | 'totalTimeMinutes'
  >;
  onPress: (id: string) => void;
  onEdit?: (id: string) => void;
  onDelete?: (id: string) => void;
}

export const MyRecipeCard: React.FC<MyRecipeCardProps> = ({
  recipe,
  onPress,
  onEdit,
  onDelete,
}) => {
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
      onPress={() => onPress(recipe.id)}
      actions={actions}
    />
  );
};
