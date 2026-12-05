import React from 'react';
import { useTranslation } from '#i18n';
import { RowThumbnail } from '#components/atoms/RowThumbnail';
import { ItemCard } from '#components/organisms/ItemCard';
import { useAppNavigation } from '#hooks/navigation/useAppNavigation';
import { recipeCardBasics } from '#features/recipes/utils/recipeCardText';
import { coverageBadge } from './coverageBadge';
import type { RecommendedRecipe } from './useRecommendedRecipes';

interface RecommendedRecipeCardProps {
  recipeId: string;
  /** The recipe as it is now; until it is read, the recommendation's name. */
  recipe: RecommendedRecipe | undefined;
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
  const { t } = useTranslation();
  const { toRecipeDetail } = useAppNavigation();
  const { title, subtitle, imageUrl } = recipe
    ? recipeCardBasics(recipe, t)
    : { title: name, subtitle: '', imageUrl: undefined };

  return (
    <ItemCard
      id={recipeId}
      title={title}
      subtitle={subtitle}
      badge={coverageBadge(matchPercentage, t)}
      leftElement={<RowThumbnail uri={imageUrl} />}
      onPress={() => toRecipeDetail({ recipeId })}
    />
  );
};
