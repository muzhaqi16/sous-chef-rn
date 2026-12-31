import React from 'react';
import { useTranslation } from '#i18n';
import { RowThumbnail } from '#components/atoms/RowThumbnail';
import { ItemCard } from '#components/organisms/ItemCard';
import type {
  SwipeAction,
  SwipeableRef,
} from '#components/organisms/SwipeableItem/types';
import { recipeRowText } from '#features/recipes/ui/RecipeRowText';
import type {
  CardCounts,
  CardStatus,
} from '#features/recipes/utils/recipeCardText';

interface RecipeCardViewProps {
  recipeId: string;
  name: string;
  imageUrl?: string | null;
  /** Servings, or null to omit them. */
  servings: number | null;
  /** Total minutes, or null to omit the time entirely. */
  totalMinutes: number | null;
  /** Where it stands for the pantry, when that was asked. */
  status?: CardStatus;
  counts?: CardCounts;
  onPress: () => void;
  /** Revealed by pulling the row left, as on a pantry or shopping list row. */
  actions: SwipeAction[];
  onSwipeableWillOpen?: (ref: SwipeableRef) => void;
}

/**
 * The recipe row, with no knowledge of where its data came from. `MyRecipeCard`
 * and `SavedRecipeCard` are thin readers over it.
 */
export const RecipeCardView: React.FC<RecipeCardViewProps> = ({
  recipeId,
  name,
  imageUrl,
  servings,
  totalMinutes,
  status,
  counts,
  onPress,
  actions,
  onSwipeableWillOpen,
}) => {
  const { t } = useTranslation('recipes');
  const meta = [
    totalMinutes != null ? t('labels.min', { count: totalMinutes }) : null,
    servings != null ? t('labels.servingsCount', { count: servings }) : null,
  ]
    .filter(part => part !== null)
    .join(' • ');

  const {
    subtitle,
    badge,
    accessibilityLabel = name,
  } = recipeRowText({
    title: name,
    subtitle: meta,
    status,
    counts,
  });

  return (
    <ItemCard
      id={recipeId}
      title={name}
      subtitle={subtitle === '' ? undefined : subtitle}
      badge={badge}
      leftElement={<RowThumbnail uri={imageUrl} />}
      accessibilityLabel={accessibilityLabel}
      onPress={onPress}
      rightActions={actions}
      onSwipeableWillOpen={onSwipeableWillOpen}
    />
  );
};
