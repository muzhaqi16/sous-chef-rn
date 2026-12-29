import React from 'react';
import { RowCard } from '#components/atoms/RowCard';
import { useTranslation } from '#i18n';
import { RowThumbnail } from '#components/atoms/RowThumbnail';
import { ListItem } from '#components/molecules/ListItem';
import { SwipeableItem } from '#components/organisms/SwipeableItem/SwipeableItem';
import type {
  SwipeAction,
  SwipeableRef,
} from '#components/organisms/SwipeableItem/types';
import type { BadgeContent } from '#components/atoms/Badge';
import {
  recipeRowText,
  type RowStatus,
} from '#features/recipes/ui/RecipeRowText';

interface RecipeCardViewProps {
  recipeId: string;
  name: string;
  imageUrl?: string | null;
  /** Servings, or null to omit them. */
  servings: number | null;
  /** Total minutes, or null to omit the time entirely. */
  totalMinutes: number | null;
  /** Where it stands for the pantry, when that was asked. */
  status?: RowStatus;
  badge?: BadgeContent;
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
  badge,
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

  const { subtitle, accessibilityLabel = name } = recipeRowText({
    title: name,
    subtitle: meta,
    status,
    badge,
  });

  return (
    <RowCard>
      <SwipeableItem
        itemId={recipeId}
        accessibilityLabel={accessibilityLabel}
        rightActions={actions}
        onPress={onPress}
        onSwipeableWillOpen={onSwipeableWillOpen}
      >
        {press => (
          <ListItem
            swipe={press}
            leftElement={<RowThumbnail uri={imageUrl} />}
            title={name}
            subtitle={subtitle === '' ? undefined : subtitle}
            badge={badge}
          />
        )}
      </SwipeableItem>
    </RowCard>
  );
};
