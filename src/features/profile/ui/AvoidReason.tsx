import React from 'react';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { useTranslation } from '#i18n';
import { SEVERITY_LABEL_KEYS } from '#domain/dietary';
import type { RestrictionSeverity } from '#entities/account/domain/dietaryRestriction';
import { IconButton } from '#components/atoms/IconButton';
import { Label } from '#components/atoms/Label';
import { SegmentedControl } from '#components/molecules/SegmentedControl';
import { profileTestIDs } from '#features/profile/testIDs';

interface AvoidReasonProps<Severity extends RestrictionSeverity> {
  /** What is avoided, which names the choice. */
  name: string;
  /** Tells its control from the others: an allergen's value or a food's id. */
  id: string;
  severity: Severity;
  severities: readonly Severity[];
  onChange: (severity: Severity) => void;
  /** Left out for what its own chip takes off. */
  onRemove?: () => void;
}

/** One thing avoided, and the choice of why. */
export const AvoidReason = <Severity extends RestrictionSeverity>({
  name,
  id,
  severity,
  severities,
  onChange,
  onRemove,
}: AvoidReasonProps<Severity>) => {
  const { t } = useTranslation('profile');
  return (
    <View style={styles.reason}>
      <View style={styles.heading}>
        <Label style={styles.name}>{name}</Label>
        {onRemove ? (
          <IconButton
            name="close"
            size="sm"
            tone="textSecondary"
            onPress={onRemove}
            accessibilityLabel={t('a11y.removeNamed', { name })}
            pulled
          />
        ) : null}
      </View>
      <SegmentedControl
        accessibilityLabel={name}
        options={severities}
        value={severity}
        onChange={onChange}
        formatLabel={option => {
          const key = SEVERITY_LABEL_KEYS[option];
          return key ? t(key) : t('labels.unknown');
        }}
        size="compact"
        testID={profileTestIDs.avoidReason(id)}
      />
    </View>
  );
};

const styles = StyleSheet.create(theme => ({
  reason: {
    gap: theme.spacing.sm,
  },
  heading: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: theme.spacing.sm,
  },
  name: {
    flexShrink: 1,
  },
}));
