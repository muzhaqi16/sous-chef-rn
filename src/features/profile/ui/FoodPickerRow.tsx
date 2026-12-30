import React from 'react';
import { RowCard } from '#components/atoms/RowCard';
import { RowThumbnail } from '#components/atoms/RowThumbnail';
import { ListItem } from '#components/molecules/ListItem';
import { profileTestIDs } from '#features/profile/testIDs';
import type { CatalogFood } from '#features/profile/domain/catalogFood';

interface FoodPickerRowProps {
  food: CatalogFood;
  /** The picked food, with the name a caller lists it by. */
  onPress: (food: { id: string; name: string }) => void;
  accessibilityLabel: string;
}

/** One food a search found: its photo or nothing, name and category. */
export const FoodPickerRow: React.FC<FoodPickerRowProps> = ({
  food,
  onPress,
  accessibilityLabel,
}) => (
  <RowCard testID={profileTestIDs.foodCandidate(food.id)}>
    <ListItem
      title={food.name}
      subtitle={food.category ?? undefined}
      leftElement={<RowThumbnail uri={food.photoUrl} />}
      onPress={() => onPress({ id: food.id, name: food.name })}
      accessibilityLabel={accessibilityLabel}
      accessibilityHint=""
    />
  </RowCard>
);
