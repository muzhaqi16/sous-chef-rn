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
import { avoidedLabel } from '#features/profile/ui/avoidedLabel';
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
  /** Resolves whether the food was added; the sheet closes only when it was. */
  onPick: (
    food: { id: string; name: string },
    severity: RestrictionSeverity,
  ) => Promise<boolean>;
}

type AvoidFoodContentProps = Omit<AvoidFoodSheetProps, 'visible'> & {
  active: boolean;
};

/** One opening: the severity starts at the mildest. */
const AvoidFoodContent: React.FC<AvoidFoodContentProps> = ({
  active,
  onDismiss,
  avoided,
  onPick,
}) => {
  const { t } = useTranslation('profile');
  const [severity, setSeverity] = useState<RestrictionSeverity>('PREFERENCE');
  const [saving, setSaving] = useState(false);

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
    if (saving) return;
    const held = avoided.get(food.id);
    if (held && isMilderSeverity(severity, held)) {
      if (!(await confirmsMilder(food.name, held))) return;
    }
    setSaving(true);
    const added = await onPick(food, severity);
    setSaving(false);
    if (added) onDismiss();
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
        active={active}
        rowLabel={name => t('dietaryProfile.avoidNamed', { name })}
        suggestedWithout={new Set(avoided.keys())}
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
      {opening ? (
        <AvoidFoodContent key={opening.id} active={visible} {...content} />
      ) : null}
    </Sheet>
  );
};

const styles = StyleSheet.create(theme => ({
  content: {
    gap: theme.layout.stackGap,
  },
}));
