import React from 'react';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { Badge } from '#components/atoms/Badge';
import { Icon } from '#components/atoms/Icon';
import { Text } from '#components/atoms/Text';
import {
  alertSeverityLabelKey,
  groupHouseholdAlerts,
  householdAlertReasonKey,
  isStrictSeverity,
  type HouseholdAlert,
} from '#domain/dietary';
import { useTranslation } from '#i18n';

/**
 * What a food holds that the household avoids, and under each reason whom it
 * concerns and how seriously (the word their profile picked). An allergy or
 * intolerance is red; an avoided food or a diet, amber.
 */
export const HouseholdAlertList: React.FC<{
  alerts: readonly HouseholdAlert[];
}> = ({ alerts }) => {
  const { t } = useTranslation('profile');
  return groupHouseholdAlerts(alerts).map(({ key, alerts: members }) => {
    const [lead] = members;
    const isStrict = isStrictSeverity(lead.severity);
    return (
      <View key={key} style={styles.reason}>
        <Icon
          name={isStrict ? 'alert-circle' : 'warning'}
          size="sm"
          tone={isStrict ? 'danger' : 'warning'}
        />
        <View style={styles.text}>
          <Text role="bodyStrong">
            {t(householdAlertReasonKey(lead), { what: lead.what })}
          </Text>
          <View style={styles.members}>
            {members.map(alert => {
              const severityKey = alertSeverityLabelKey(alert);
              return (
                <View key={alert.id} style={styles.member}>
                  <Text role="body" tone="secondary" style={styles.name}>
                    {alert.memberName}
                  </Text>
                  {severityKey ? (
                    <Badge
                      variant={
                        isStrictSeverity(alert.severity) ? 'danger' : 'warning'
                      }
                    >
                      {t(severityKey)}
                    </Badge>
                  ) : null}
                </View>
              );
            })}
          </View>
        </View>
      </View>
    );
  });
};

const styles = StyleSheet.create(theme => ({
  reason: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: theme.spacing.sm,
  },
  text: {
    flex: 1,
    gap: theme.spacing.xs,
  },
  members: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    columnGap: theme.spacing.md,
    rowGap: theme.spacing.xs,
  },
  member: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.xs,
    maxWidth: '100%',
  },
  name: {
    flexShrink: 1,
  },
}));
