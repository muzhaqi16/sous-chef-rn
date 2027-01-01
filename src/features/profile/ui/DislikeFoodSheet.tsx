import React, { useState } from 'react';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { useTranslation } from '#i18n';
import { Text } from '#components/atoms/Text';
import { Chip } from '#components/molecules/Chip';
import { Sheet } from '#components/templates/Sheet';
import { useSheetUnsavedInput } from '#components/templates/SheetCloseGuard';
import { SheetHeader } from '#components/templates/SheetHeader';
import { SheetHeaderSlot } from '#components/templates/SheetHeaderSlot';
import { MAX_DISLIKED_FOODS } from '#entities/dislikedFood/domain/dislikedFood';
import { useOpening } from '#hooks/ui/useOpening';
import { alertService } from '#services/alertService';
import { commonStyles } from '#styles/commonStyles';
import { FoodPicker } from './FoodPicker';

interface PickedFood {
  readonly id: string;
  readonly name: string;
}

interface DislikeFoodSheetProps {
  visible: boolean;
  onDismiss: () => void;
  /** How many more foods the list holds. */
  room: number;
  /** The foods picked as Done is pressed; the sheet has closed. */
  onDone: (foods: readonly PickedFood[]) => void;
}

/** One opening: the picks stay the sheet's until Done, the search starts empty. */
const DislikeFoodContent: React.FC<Omit<DislikeFoodSheetProps, 'visible'>> = ({
  onDismiss,
  room,
  onDone,
}) => {
  const { t } = useTranslation('profile');
  const [picked, setPicked] = useState<readonly PickedFood[]>([]);
  useSheetUnsavedInput(picked.length > 0);

  const handlePick = (food: PickedFood) => {
    if (picked.some(({ id }) => id === food.id)) return;
    if (picked.length >= room) {
      alertService.alert(
        t('dislikedFoods.title'),
        t('dislikedFoods.full', { max: MAX_DISLIKED_FOODS }),
      );
      return;
    }
    setPicked([food, ...picked]);
  };

  const handleDone = () => {
    onDismiss();
    onDone(picked);
  };

  return (
    <View style={styles.content}>
      <SheetHeaderSlot>
        <SheetHeader
          title={t('dislikedFoods.title')}
          onClose={onDismiss}
          confirm={{
            onPress: handleDone,
            accessibilityLabel: t('labels.done'),
          }}
        />
      </SheetHeaderSlot>
      <Text role="body" tone="secondary">
        {t('dislikedFoods.hint', { list: t('dietaryProfile.avoidListTitle') })}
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
        picked={
          picked.length > 0 ? (
            <View style={styles.chips}>
              {picked.map(({ id, name }) => (
                <Chip
                  key={id}
                  label={name}
                  removable
                  onPress={() =>
                    setPicked(picked.filter(food => food.id !== id))
                  }
                  accessibilityLabel={t('a11y.removeNamed', { name })}
                />
              ))}
            </View>
          ) : null
        }
      />
    </View>
  );
};

/** Picks catalog foods the person doesn't like, every kind of each included. */
export const DislikeFoodSheet: React.FC<DislikeFoodSheetProps> = ({
  visible,
  ...content
}) => {
  const opening = useOpening(visible);

  return (
    <Sheet
      mode="form"
      visible={visible}
      onDismiss={content.onDismiss}
      headerFromContent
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
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: theme.spacing.sm,
  },
}));
