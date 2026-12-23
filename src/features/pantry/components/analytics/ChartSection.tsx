import React from 'react';
import { View } from 'react-native';
import { useTranslation } from '#i18n';
import { StyleSheet } from 'react-native-unistyles';
import { Loading } from '#components/molecules/Loading';
import { Icon } from '#components/atoms/Icon';
import { Text } from '#components/atoms/Text';

interface ChartSectionProps {
  title: string;
  /** What the chart plots, shown while it loads too so its place is held. */
  subtitle?: string;
  children: React.ReactNode;
  loading?: boolean;
  emptyMessage?: string;
  isEmpty?: boolean;
  /** The chart's height, held while it loads so the page does not move. */
  chartHeight?: number;
}

export const ChartSection: React.FC<ChartSectionProps> = ({
  title,
  subtitle,
  children,
  loading = false,
  emptyMessage,
  isEmpty = false,
  chartHeight,
}) => {
  const { t } = useTranslation('pantry');
  const nothingToPlot = isEmpty && !loading;
  const renderContent = () => {
    // Data outranks a request in flight, so a refetch does not blank a chart
    // that already has something to draw. A failed read is the tab's to say.
    if (loading && isEmpty) {
      return (
        <View style={[styles.stateContainer, { minHeight: chartHeight }]}>
          <Loading layout="inline" />
        </View>
      );
    }

    if (isEmpty) {
      return (
        <View style={styles.stateContainer}>
          <Icon name="bar-chart-outline" size="xl" tone="textSecondary" />
          <Text role="caption" align="center" tone="secondary">
            {emptyMessage ?? t('labels.noDataAvailable')}
          </Text>
        </View>
      );
    }

    return children;
  };

  return (
    <View style={styles.container}>
      <Text role="heading" accessibilityRole="header" style={styles.title}>
        {title}
      </Text>
      {!!subtitle && !nothingToPlot ? (
        <Text role="caption" tone="secondary" style={styles.subtitle}>
          {subtitle}
        </Text>
      ) : null}
      {renderContent()}
    </View>
  );
};

const styles = StyleSheet.create(theme => ({
  container: {
    borderRadius: theme.radii.md,
    borderCurve: 'continuous',
    padding: theme.spacing.md,
    backgroundColor: theme.colors.surface,
  },
  title: {
    marginBottom: theme.spacing.md,
  },
  subtitle: {
    marginBottom: theme.spacing.sm,
    paddingHorizontal: theme.spacing.sm,
  },
  stateContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: theme.spacing.xl,
    gap: theme.spacing.sm,
  },
}));
