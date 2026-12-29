import React from 'react';
import { StyleSheet } from 'react-native-unistyles';
import { Badge } from '#components/atoms/Badge';
import { Icon } from '#components/atoms/Icon';
import { textTargetSlack } from '#components/atoms/TextLink';
import { Pressable } from '#components/atoms/themedComponents';
import {
  householdAlertSummary,
  isStrictSeverity,
  strictestFirst,
  type HouseholdAlert,
} from '#domain/dietary';
import { useTranslation } from '#i18n';

interface HouseholdAlertBadgeProps {
  alerts: readonly HouseholdAlert[];
  /** Opens `HouseholdAlertsSheet`. Left out where the card around it does. */
  onPress?: () => void;
  testID?: string;
}

/**
 * The one mark a food takes anywhere in a list when the household avoids it:
 * how serious, and how many more. Who and what are in the sheet it opens.
 * Nothing avoided draws nothing, which never says the food is safe.
 */
export const HouseholdAlertBadge: React.FC<HouseholdAlertBadgeProps> = ({
  alerts,
  onPress,
  testID,
}) => {
  const { t } = useTranslation('profile');
  const [lead] = strictestFirst(alerts);
  const summary = householdAlertSummary(alerts, t);
  if (!lead || !summary) return null;
  const tone = isStrictSeverity(lead.severity) ? 'danger' : 'warning';
  const badge = (
    <Badge variant={tone} icon={tone === 'danger' ? 'alert-circle' : 'warning'}>
      {summary}
    </Badge>
  );
  if (!onPress) return badge;
  return (
    <Pressable
      onPress={onPress}
      accessibilityLabel={summary}
      accessibilityHint={t('dietaryAlerts.hint')}
      style={({ pressed }) => [styles.press, pressed && styles.pressed]}
      testID={testID}
    >
      {badge}
      <Icon name="chevron-forward" size="xs" tone={tone} />
    </Pressable>
  );
};

const styles = StyleSheet.create((theme, rt) => ({
  press: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: theme.spacing.xs,
    // The whole target, pulled by its slack so only the badge takes room.
    minHeight: theme.sizes.touchTarget.min,
    marginVertical: -textTargetSlack(
      theme,
      rt.fontScale,
      theme.type.footnoteStrong.lineHeight,
      theme.spacing['2xs'] * 2,
    ),
  },
  pressed: {
    opacity: theme.opacity.pressed,
  },
}));
