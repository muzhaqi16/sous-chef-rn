import React from 'react';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { ThemedIcon } from '#components/atoms/themedComponents';
import type { IconName } from '#components/atoms/Icon';
import { Text } from '#components/atoms/Text';
import { Card } from '#components/atoms/Card';
import { UNKNOWN_AMOUNT } from '#utils/formatters/number';

interface AnalyticsSummaryCardProps {
  title: string;
  /** The figure; none reads as unknown, never zero: not answered, or withheld. */
  value: string | number | null | undefined;
  subtitle?: string;
  icon?: IconName;
  color?: string;
}

export const AnalyticsSummaryCard: React.FC<AnalyticsSummaryCardProps> = ({
  title,
  value,
  subtitle,
  icon,
  color,
}) => {
  return (
    <Card radius="md" style={styles.card}>
      <View style={styles.header}>
        {!!icon && (
          <View
            style={[
              styles.iconContainer,
              !!color && { backgroundColor: color + '20' },
            ]}
          >
            <ThemedIcon
              name={icon}
              size="sm"
              uniProps={t => ({ color: color ?? t.colors.onPrimaryLight })}
            />
          </View>
        )}
        <Text
          role="label"
          tone="secondary"
          style={styles.title}
          numberOfLines={1}
        >
          {title}
        </Text>
      </View>
      <Text role="title">{value ?? UNKNOWN_AMOUNT}</Text>
      {!!subtitle && (
        <Text role="caption" tone="secondary" style={styles.subtitle}>
          {subtitle}
        </Text>
      )}
    </Card>
  );
};

const styles = StyleSheet.create(theme => ({
  card: {
    flex: 1,
    minWidth: 100,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: theme.spacing.sm,
  },
  iconContainer: {
    width: 32,
    height: 32,
    borderRadius: theme.radii.full,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: theme.spacing.sm,
    backgroundColor: theme.colors.primaryLight,
  },
  title: {
    flex: 1,
  },
  subtitle: {
    marginTop: theme.spacing.xs,
  },
}));
