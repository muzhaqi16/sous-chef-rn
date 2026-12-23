import React from 'react';
import { useTranslation } from '#i18n';
import { RowCard } from '#components/atoms/RowCard';
import { RowThumbnail } from '#components/atoms/RowThumbnail';
import { ListItem } from '#components/molecules/ListItem';
import { profileTestIDs } from '#features/profile/testIDs';
import type { AvoidableFood } from '#features/profile/domain/avoidableFood';

interface AvoidFoodRowProps {
  food: AvoidableFood;
  /** The picked food, with the name a caller lists it by. */
  onPress: (food: { id: string; name: string }) => void;
}

/** One food an avoid search found: its photo or nothing, name and category. */
export const AvoidFoodRow: React.FC<AvoidFoodRowProps> = ({
  food,
  onPress,
}) => {
  const { t } = useTranslation('profile');

  return (
    <RowCard testID={profileTestIDs.avoidCandidate(food.id)}>
      <ListItem
        title={food.name}
        subtitle={food.category ?? undefined}
        leftElement={<RowThumbnail uri={food.photoUrl} />}
        onPress={() => onPress({ id: food.id, name: food.name })}
        accessibilityLabel={t('dietaryProfile.avoidNamed', { name: food.name })}
      />
    </RowCard>
  );
};
