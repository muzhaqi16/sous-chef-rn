import React, { useState } from 'react';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { useTranslation } from '#i18n';
import { isMilderSeverity, SEVERITY_LABEL_KEYS } from '#domain/dietary';
import type { RestrictionSeverity } from '#entities/account/domain/dietaryRestriction';
import { Text } from '#components/atoms/Text';
import { SegmentedControl } from '#components/molecules/SegmentedControl';
import { Sheet } from '#components/templates/Sheet';
import { profileTestIDs } from '#features/profile/testIDs';
import { commonStyles } from '#styles/commonStyles';
import { alertService } from '#services/alertService';
import { avoidedLabel } from '#features/profile/utils/avoidedLabel';
import { FoodPicker } from '#features/profile/ui/FoodPicker';
import { useOpening } from '#hooks/ui/useOpening';

/** Mildest first: avoiding a food is the common case, so it leads. */
const SEVERITIES: RestrictionSeverity[] = [
  'PREFERENCE',
  'INTOLERANCE',
  'ALLERGY',
];

interface AvoidFoodSheetProps {
  visible: boolean;
  onDismiss: () => void;
  /** Item ids already avoided, each with its reason; the suggestions leave them out. */
  avoided: ReadonlyMap<string, RestrictionSeverity>;
  /** Adds the food, telling a refusal itself: the sheet closes on the pick. */
  onPick: (
    food: { id: string; name: string },
    severity: RestrictionSeverity,
  ) => void;
}

type AvoidFoodContentProps = Omit<AvoidFoodSheetProps, 'visible'>;

/** One opening: the severity starts at the mildest, the search empty. */
const AvoidFoodContent: React.FC<AvoidFoodContentProps> = ({
  onDismiss,
  avoided,
  onPick,
}) => {
  const { t } = useTranslation('profile');
  const [severity, setSeverity] = useState<RestrictionSeverity>('PREFERENCE');
  const [picked, setPicked] = useState(false);
  // As on opening: the picked food leaving them would resize a closing sheet.
  const [suggestedWithout] = useState(() => new Set(avoided.keys()));

  /** An allergy is never made a preference by a pick alone: the control starts there. */
  const confirmsMilder = (name: string, held: RestrictionSeverity) =>
    new Promise<boolean>(resolve => {
      alertService.alert(
        avoidedLabel(t, name, held),
        t('dietaryProfile.milderReasonConfirm'),
        [
          {
            text: t('dietaryProfile.changeReason'),
            style: 'destructive',
            onPress: () => resolve(true),
          },
          {
            text: t('labels.cancel'),
            style: 'cancel',
            onPress: () => resolve(false),
          },
        ],
      );
    });

  const handlePick = async (food: { id: string; name: string }) => {
    if (picked) return;
    const held = avoided.get(food.id);
    if (held && isMilderSeverity(severity, held)) {
      if (!(await confirmsMilder(food.name, held))) return;
    }
    setPicked(true);
    onDismiss();
    onPick(food, severity);
  };

  return (
    <View testID={profileTestIDs.avoidSheet} style={styles.content}>
      <Text role="body" tone="secondary">
        {t('dietaryProfile.avoidHint')}
      </Text>
      <SegmentedControl
        accessibilityLabel={t('dietaryProfile.avoidSeverityLabel')}
        options={SEVERITIES}
        value={severity}
        onChange={setSeverity}
        formatLabel={option => {
          const key = SEVERITY_LABEL_KEYS[option];
          return key ? t(key) : t('labels.unknown');
        }}
        testID={profileTestIDs.avoidSeverity}
      />
      <FoodPicker
        rowLabel={name => t('dietaryProfile.avoidNamed', { name })}
        suggestedWithout={suggestedWithout}
        onPick={food => {
          void handlePick(food);
        }}
      />
    </View>
  );
};

/**
 * Picks a catalog food to avoid, with the search in a sheet so its results
 * stay above the keyboard. The server stores the pick as its root, so avoiding
 * bacon avoids every kind of bacon. The profile and onboarding share it.
 */
export const AvoidFoodSheet: React.FC<AvoidFoodSheetProps> = ({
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
      title={t('dietaryProfile.avoidSheetTitle')}
      contentContainerStyle={commonStyles.bottomSheetContent}
    >
      {opening ? <AvoidFoodContent key={opening.id} {...content} /> : null}
    </Sheet>
  );
};

const styles = StyleSheet.create(theme => ({
  content: {
    gap: theme.layout.stackGap,
  },
}));
