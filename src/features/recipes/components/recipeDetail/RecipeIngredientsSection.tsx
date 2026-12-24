import React from 'react';
import { View } from 'react-native';
import { useTranslation } from '#i18n';
import { HorizontalRail } from '#components/molecules/HorizontalRail';
import { SectionHeaderRow } from '#components/molecules/SectionHeaderRow';
import { useBudgetAndPricesEnabled } from '#hooks/settings/useBudgetAndPricesEnabled';
import type { RecipeIngredient } from '#entities/recipe/domain/recipe';
import type { useRecipeDietaryAlerts } from '#features/recipes/hooks/useRecipeDietaryAlerts';
import type { RecipeDetailState } from '#features/recipes/screens/RecipeDetail/useRecipeDetail';
import { recipesTestIDs } from '#features/recipes/testIDs';
import { IngredientTile } from './IngredientTile';

type IngredientShopping = Pick<
  RecipeDetailState,
  | 'addingToList'
  | 'listedIngredients'
  | 'missingIngredients'
  | 'handleAddAll'
  | 'handleAddMissing'
  | 'handleAddSingleIngredient'
> & {
  /** A flagged ingredient opens its sheet instead of going on the list. */
  onOpenFlagged: (ingredient: RecipeIngredient) => void;
};

interface RecipeIngredientsSectionProps {
  ingredients: readonly RecipeIngredient[];
  household: ReturnType<typeof useRecipeDietaryAlerts>;
  /** Left out where the recipe is only shown, as in a preview. */
  shopping?: IngredientShopping;
  /** Row-height tiles, for a page that previews the recipe. */
  compact?: boolean;
}

export const RecipeIngredientsSection: React.FC<
  RecipeIngredientsSectionProps
> = ({ ingredients, household, shopping, compact }) => {
  const { t } = useTranslation('recipes');
  const showPrices = useBudgetAndPricesEnabled();

  const addLabel = (label: string) =>
    shopping?.addingToList ? t('labels.adding') : label;
  const missing = shopping?.missingIngredients;

  return (
    <View>
      <SectionHeaderRow
        title={t('itemPhotos.perspective.ingredient_list')}
        action={
          // Nothing left to buy: what the pantry lacks is on the list.
          !shopping || missing?.size === 0
            ? undefined
            : // The pantry holds some of it: add only the rest.
            missing && missing.size < ingredients.length
            ? {
                label: addLabel(
                  t('recipes.addMissing', { count: missing.size }),
                ),
                onPress: shopping.handleAddMissing,
                disabled: shopping.addingToList,
              }
            : {
                label: addLabel(t('recipes.addAll')),
                onPress: shopping.handleAddAll,
                disabled: shopping.addingToList,
              }
        }
      />
      <HorizontalRail surface="background" bleed="page">
        {ingredients.map((ingredient, index) => {
          const alerts = household.alertsFor(ingredient.id);
          return (
            <IngredientTile
              key={`${ingredient.id}-${index}`}
              ingredient={ingredient}
              isAdded={!!shopping?.listedIngredients.has(ingredient.id)}
              isMissing={!!missing?.has(ingredient.id)}
              alerts={alerts}
              showPrice={showPrices}
              compact={compact}
              onPress={
                shopping
                  ? () =>
                      alerts.length > 0
                        ? shopping.onOpenFlagged(ingredient)
                        : shopping.handleAddSingleIngredient(ingredient)
                  : undefined
              }
              testID={recipesTestIDs.ingredientTile(index)}
            />
          );
        })}
      </HorizontalRail>
    </View>
  );
};
