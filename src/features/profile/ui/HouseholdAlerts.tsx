import React, { useState } from 'react';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { AppPressable } from '#components/atoms/AppPressable';
import { Icon } from '#components/atoms/Icon';
import { textTargetSlack } from '#components/atoms/TextLink';
import { householdAlertSummary, type HouseholdAlert } from '#domain/dietary';
import { useTranslation } from '#i18n';
import { HouseholdAlertBadge } from './HouseholdAlertBadge';
import { HouseholdAlertsSheet } from './HouseholdAlertsSheet';

interface HouseholdAlertsProps {
  /** The food they are about. */
  name: string;
  alerts: readonly HouseholdAlert[];
  /** The answer is from earlier: offline, it may be out of date. */
  isStale: boolean;
  /** What the screen offers in the pop-up, under the alerts. */
  children?: (close: () => void) => React.ReactNode;
  testID?: string;
}

/**
 * What the household avoids in a food, on its page or in its sheet: one mark,
 * and the pop-up the mark opens. Nothing avoided draws nothing, which never says
 * the food is safe.
 */
export const HouseholdAlerts: React.FC<HouseholdAlertsProps> = ({
  name,
  alerts,
  isStale,
  children,
  testID,
}) => {
  const { t } = useTranslation('profile');
  const [isOpen, setIsOpen] = useState(false);
  const summary = householdAlertSummary(alerts, t);
  if (!summary) return null;
  const close = () => setIsOpen(false);
  return (
    <>
      <View style={styles.row}>
        <AppPressable
          onPress={() => setIsOpen(true)}
          accessibilityLabel={summary}
          accessibilityHint={t('dietaryAlerts.hint')}
          style={styles.target}
          testID={testID}
        >
          <HouseholdAlertBadge alerts={alerts} />
          <Icon name="chevron-forward" size="xs" tone="textSecondary" />
        </AppPressable>
      </View>
      <HouseholdAlertsSheet
        visible={isOpen}
        name={name}
        alerts={alerts}
        isStale={isStale}
        onDismiss={close}
      >
        {children?.(close)}
      </HouseholdAlertsSheet>
    </>
  );
};

const styles = StyleSheet.create((theme, rt) => ({
  // Its own row: inside a parent that wraps, Yoga drops the target's negative
  // margin and draws the mark over the next line.
  row: {
    flexDirection: 'row',
  },
  // The whole touch target, pulled by its slack so only the mark takes room.
  target: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.xs,
    minHeight: theme.sizes.touchTarget.min,
    marginVertical: -textTargetSlack(
      theme,
      rt.fontScale,
      theme.type.footnoteStrong.lineHeight,
      theme.spacing['2xs'] * 2,
    ),
  },
}));
