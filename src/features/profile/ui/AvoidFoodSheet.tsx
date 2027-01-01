import React, { useState } from 'react';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { useTranslation } from '#i18n';
import { INTOLERANCE_OPTIONS } from '#domain/dietary';
import type { RestrictionSeverity } from '#entities/account/domain/dietaryRestriction';
import { Text } from '#components/atoms/Text';
import { Sheet } from '#components/templates/Sheet';
import { useSheetUnsavedInput } from '#components/templates/SheetCloseGuard';
import { SheetHeader } from '#components/templates/SheetHeader';
import { SheetHeaderSlot } from '#components/templates/SheetHeaderSlot';
import {
  answersDiffering,
  lessenedIn,
  type Avoided,
} from '#features/profile/domain/dietaryAnswers';
import { profileTestIDs } from '#features/profile/testIDs';
import { avoidedLabels } from '#features/profile/utils/avoidedLabel';
import { useLocalSearch } from '#hooks/search/useLocalSearch';
import { useOpening } from '#hooks/ui/useOpening';
import { alertService } from '#services/alertService';
import { destructiveConfirm } from '#services/destructiveConfirm';
import { commonStyles } from '#styles/commonStyles';
import { AllergenPicker } from './AllergenPicker';
import { AvoidReason } from './AvoidReason';
import { FoodPicker } from './FoodPicker';

/** Mildest first: avoiding a food is the common case, so it leads. */
const SEVERITIES: readonly RestrictionSeverity[] = [
  'PREFERENCE',
  'INTOLERANCE',
  'ALLERGY',
];

interface AvoidFoodSheetProps {
  visible: boolean;
  onDismiss: () => void;
  /** What is avoided already, each with its reason: each opening starts from it. */
  avoided: Avoided;
  /** Offers the allergens too, over the foods; onboarding asks for them itself. */
  withAllergens?: boolean;
  /** What is avoided as Done is pressed, and as the sheet opened; it has closed. */
  onDone: (given: Avoided, shown: Avoided) => void;
}

type AvoidFoodContentProps = Omit<
  AvoidFoodSheetProps,
  'visible' | 'avoided'
> & {
  shown: Avoided;
};

/** One opening: the picks stay the sheet's until Done, the search starts empty. */
const AvoidFoodContent: React.FC<AvoidFoodContentProps> = ({
  onDismiss,
  shown,
  withAllergens = false,
  onDone,
}) => {
  const { t } = useTranslation('profile');
  const [given, setGiven] = useState(shown);
  const [done, setDone] = useState(false);
  useSheetUnsavedInput(answersDiffering(shown, given).size > 0);

  const finish = () => {
    if (done) return;
    setDone(true);
    onDismiss();
    onDone(given, shown);
  };

  /** An allergy is never made less of without being asked about by name. */
  const handleDone = () => {
    const lessened = avoidedLabels(t, lessenedIn(shown, given));
    if (lessened.length === 0) {
      finish();
      return;
    }
    alertService.alert(
      lessened.join(', '),
      t('dietaryProfile.milderReasonConfirm'),
      destructiveConfirm(t('labels.save'), finish),
    );
  };

  /** Puts the food first, by the search, keeping the reason it has already. */
  const pickFood = (food: { id: string; name: string }) =>
    setGiven(current => {
      const held = current.foods.find(({ id }) => id === food.id);
      return {
        ...current,
        foods: [
          held ?? { id: food.id, name: food.name, severity: 'PREFERENCE' },
          ...current.foods.filter(({ id }) => id !== food.id),
        ],
      };
    });

  const pickedFoods =
    given.foods.length > 0 ? (
      <View style={styles.picked}>
        {given.foods.map(({ id, name, severity }) => (
          <AvoidReason
            key={id}
            name={name}
            id={id}
            severity={severity}
            severities={SEVERITIES}
            onChange={next =>
              setGiven(current => ({
                ...current,
                foods: current.foods.map(food =>
                  food.id === id ? { ...food, severity: next } : food,
                ),
              }))
            }
            onRemove={() =>
              setGiven(current => ({
                ...current,
                foods: current.foods.filter(food => food.id !== id),
              }))
            }
          />
        ))}
      </View>
    ) : withAllergens ? (
      <Text role="caption" tone="secondary">
        {t('dietaryProfile.avoidFoodsEmpty')}
      </Text>
    ) : null;

  return (
    <View testID={profileTestIDs.avoidSheet} style={styles.content}>
      <SheetHeaderSlot>
        <SheetHeader
          title={t(
            withAllergens
              ? 'dietaryProfile.avoidListTitle'
              : 'dietaryProfile.avoidSheetTitle',
          )}
          onClose={onDismiss}
          confirm={{
            onPress: handleDone,
            accessibilityLabel: t('labels.done'),
          }}
        />
      </SheetHeaderSlot>
      <Text role="body" tone="secondary">
        {t('dietaryProfile.avoidHint')}
      </Text>
      <FoodPicker
        rowLabel={name => t('dietaryProfile.avoidNamed', { name })}
        onPick={pickFood}
        picked={pickedFoods}
        suggestedWithout={
          withAllergens ? undefined : new Set(given.foods.map(({ id }) => id))
        }
        alsoFinds={
          withAllergens
            ? {
                placeholder: t('dietaryProfile.avoidSearchPlaceholder'),
                render: searchTerm => (
                  <AllergensFound
                    searchTerm={searchTerm}
                    picked={given.allergens}
                    onChange={allergens =>
                      setGiven(current => ({ ...current, allergens }))
                    }
                  />
                ),
              }
            : undefined
        }
      />
    </View>
  );
};

/** The allergens a search names, or all of them before one; none, nothing. */
const AllergensFound: React.FC<{
  searchTerm: string;
  picked: Avoided['allergens'];
  onChange: (picked: Avoided['allergens']) => void;
}> = ({ searchTerm, picked, onChange }) => {
  const { t } = useTranslation('profile');
  const found = useLocalSearch(INTOLERANCE_OPTIONS, searchTerm, [
    ({ labelKey }) => t(labelKey),
  ]);
  if (found.length === 0) return null;
  return (
    <View style={styles.allergens}>
      <Text role="label" tone="secondary">
        {t('dietaryProfile.allergensTitle')}
      </Text>
      <AllergenPicker
        picked={picked}
        onChange={onChange}
        severities={SEVERITIES}
        startsAs="ALLERGY"
        offered={found.map(({ value }) => value)}
      />
    </View>
  );
};

/**
 * Picks what to avoid, each for its own reason: catalog foods, and with
 * `withAllergens` the allergens. The server stores a food as its root, so
 * avoiding bacon avoids every kind of bacon. The profile and onboarding share it.
 */
export const AvoidFoodSheet: React.FC<AvoidFoodSheetProps> = ({
  visible,
  avoided,
  ...content
}) => {
  const opening = useOpening(visible, avoided);

  return (
    <Sheet
      mode="form"
      visible={visible}
      onDismiss={content.onDismiss}
      headerFromContent
      contentContainerStyle={commonStyles.bottomSheetContent}
    >
      {opening ? (
        <AvoidFoodContent
          key={opening.id}
          {...content}
          shown={opening.payload ?? avoided}
        />
      ) : null}
    </Sheet>
  );
};

const styles = StyleSheet.create(theme => ({
  content: {
    gap: theme.layout.stackGap,
  },
  allergens: {
    gap: theme.spacing.sm,
  },
  picked: {
    gap: theme.layout.stackGap,
  },
}));
