import React from 'react';
import { useTranslation } from '#i18n';
import { RowThumbnail } from '#components/atoms/RowThumbnail';
import { ItemCard } from '#components/organisms/ItemCard';
import { useAppNavigation } from '#hooks/navigation/useAppNavigation';
import { recipeCardBasics } from '#features/recipes/utils/recipeCardText';
import { formatPercent } from '#utils/formatters/number';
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
  return (
    <ItemCard
      id={recipeId}
      title={title}
      subtitle={subtitle}
      // It was sent with a share and no count, and the pantry has moved on since.
      badge={{
        text: t('recipes.coverageWhenSuggested', { percent: matchPercentage }),
        lines: [
          {
            icon: 'checkmark-circle',
            text: formatPercent(matchPercentage / 100),
            variant: 'success',
          },
        ],
      }}
      leftElement={<RowThumbnail uri={imageUrl} />}
      onPress={() => toRecipeDetail({ recipeId })}
    />
  );
};
