import React from 'react';
import { useTranslation } from '#i18n';
import { RowThumbnail } from '#components/atoms/RowThumbnail';
import { ItemCard } from '#components/organisms/ItemCard';
import { useAppNavigation } from '#hooks/navigation/useAppNavigation';
import { recipeCardBasics } from '#features/recipes/utils/recipeCardText';
import { matchStatus } from './matchStatus';
import { recipeRowText } from './RecipeRowText';
import type { RecipeSummary } from '#entities/recipe/domain/recipe';

interface RecommendedRecipeCardProps {
  recipeId: string;
  /** The recipe as it is now; until it is read, the recommendation's name. */
  recipe: RecipeSummary | undefined;
  /** What the recommendation named it. */
  name: string;
  /** Its coverage when it was recommended, 0–100. */
  matchPercentage: number;
}

/** A recipe a notification recommends, as the recipes tab lists it. */
export const RecommendedRecipeCard: React.FC<RecommendedRecipeCardProps> = ({
  recipeId,
  recipe,
  name,
  matchPercentage,
}) => {
  const { t } = useTranslation('recipes');
  const { toRecipeDetail } = useAppNavigation();
  const { title, subtitle, imageUrl } = recipe
    ? recipeCardBasics(recipe, t)
    : { title: name, subtitle: '', imageUrl: undefined };
  // It was sent with a share and no count, and the pantry has moved on since.
  const match = matchStatus(
    { usesHeld: matchPercentage > 0, missingIngredientCount: null },
    t,
    t('recipes.coverageWhenSuggested', { percent: matchPercentage }),
  );

  return (
    <ItemCard
      id={recipeId}
      title={title}
      {...recipeRowText({ title, subtitle, match })}
      leftElement={<RowThumbnail uri={imageUrl} />}
      onPress={() => toRecipeDetail({ recipeId })}
    />
  );
};
