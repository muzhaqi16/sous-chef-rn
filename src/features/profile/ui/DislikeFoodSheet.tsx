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
  /** Resolves whether the food was added; the sheet closes only when it was. */
  onPick: (food: { id: string; name: string }) => Promise<boolean>;
}

const DislikeFoodContent: React.FC<
  Omit<DislikeFoodSheetProps, 'visible'> & { active: boolean }
> = ({ active, onDismiss, onPick }) => {
  const { t } = useTranslation('profile');
  const [saving, setSaving] = useState(false);

  const handlePick = async (food: { id: string; name: string }) => {
    if (saving) return;
    setSaving(true);
    const added = await onPick(food);
    setSaving(false);
    if (added) onDismiss();
  };

  return (
    <View style={styles.content}>
      <Text role="body" tone="secondary">
        {t('dislikedFoods.hint', { list: t('dietaryProfile.avoidTitle') })}
      </Text>
      {/* Nothing before a search: the foods people avoid are mostly allergens. */}
      <FoodPicker
        active={active}
        rowLabel={name =>
          t('dislikedFoods.pickNamed', {
            name,
            list: t('dislikedFoods.title'),
          })
        }
        onPick={food => {
          void handlePick(food);
        }}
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
      {opening ? (
        <DislikeFoodContent key={opening.id} active={visible} {...content} />
      ) : null}
    </Sheet>
  );
};

const styles = StyleSheet.create(theme => ({
  content: {
    gap: theme.layout.stackGap,
  },
}));
