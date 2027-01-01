import React, { useState } from 'react';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { useTranslation } from '#i18n';
import { Text } from '#components/atoms/Text';
import { Sheet } from '#components/templates/Sheet';
import { useOpening } from '#hooks/ui/useOpening';
import { commonStyles } from '#styles/commonStyles';
import { FoodPicker } from './FoodPicker';

interface DislikeFoodSheetProps {
  visible: boolean;
  onDismiss: () => void;
  /** Adds the food, telling a refusal itself: the sheet closes on the pick. */
  onPick: (food: { id: string; name: string }) => void;
}

const DislikeFoodContent: React.FC<Omit<DislikeFoodSheetProps, 'visible'>> = ({
  onDismiss,
  onPick,
}) => {
  const { t } = useTranslation('profile');
  const [picked, setPicked] = useState(false);

  const handlePick = (food: { id: string; name: string }) => {
    if (picked) return;
    setPicked(true);
    onDismiss();
    onPick(food);
  };

  return (
    <View style={styles.content}>
      <Text role="body" tone="secondary">
        {t('dislikedFoods.hint', { list: t('dietaryProfile.avoidTitle') })}
      </Text>
      {/* Nothing before a search: the foods people avoid are mostly allergens. */}
      <FoodPicker
        rowLabel={name =>
          t('dislikedFoods.pickNamed', {
            name,
            list: t('dislikedFoods.title'),
          })
        }
        onPick={handlePick}
      />
    </View>
  );
};

/** Picks a catalog food the person doesn't like, every kind of it included. */
export const DislikeFoodSheet: React.FC<DislikeFoodSheetProps> = ({
  visible,
  ...content
}) => {
  const { t } = useTranslation('profile');
  const opening = useOpening(visible);

  return (
    <Sheet
      mode="form"
      visible={visible}
      onDismiss={content.onDismiss}
      title={t('dislikedFoods.sheetTitle')}
      contentContainerStyle={commonStyles.bottomSheetContent}
    >
      {opening ? <DislikeFoodContent key={opening.id} {...content} /> : null}
    </Sheet>
  );
};

const styles = StyleSheet.create(theme => ({
  content: {
    gap: theme.layout.stackGap,
  },
}));
