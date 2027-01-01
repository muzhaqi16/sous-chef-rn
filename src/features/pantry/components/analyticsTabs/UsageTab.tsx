import React from 'react';
import { formatDecimal } from '#utils/formatters/number';
import { View, ScrollView } from 'react-native';
import { totalsByItem } from '#features/pantry/domain/analytics';
import { usageSourceLabel } from '#features/pantry/utils/analyticsText';
import { usagePurposeLabel } from '#features/pantry/utils/usagePurposes';
import { useTranslation } from '#i18n';
import { PlainScrollRefreshControl } from '#components/atoms/themedComponents';
import { pantryTestIDs } from '#features/pantry/testIDs';
import { DataStateView } from '#components/organisms/DataStateView';
import { ChartSection } from '#features/pantry/components/analytics/ChartSection';
import { commonStyles } from '#styles/commonStyles';
import { BreakdownPieChart } from '#features/pantry/components/charts/BreakdownPieChart';
import {
  AnalyticsSummaryCard,
  OfflineTabState,
  TopItemsBarChart,
  TrendLineChart,
  styles,
} from './shared';
import type { AnalyticsResult, SharedTabProps } from './shared';

/** The pantry analytics tab for consumption over time. */
export const UsageTab: React.FC<
  SharedTabProps & {
    usageData: AnalyticsResult['usageData'];
    usageLoading: AnalyticsResult['usageLoading'];
    usageFailed: AnalyticsResult['usageFailed'];
    usageOffline: AnalyticsResult['usageOffline'];
  }
> = ({
  usageData,
  usageLoading,
  usageFailed,
  usageOffline,
  refreshing,
  onRefresh,
}) => {
  const { t } = useTranslation('pantry');

  const usagePurposeData =
    usageData?.usageByPurpose.map(item => ({
      label: usagePurposeLabel(item.purpose, t),
      value: item.count,
      percentage: item.percentage,
    })) ?? [];
  const usageSourceData =
    usageData?.usageBySource.map(item => ({
      label: usageSourceLabel(item.source, t),
      value: item.count,
      percentage: item.percentage,
    })) ?? [];
  const topUsedItemsData = totalsByItem(usageData?.topUsedItems ?? []).map(
    item => ({
      label: item.itemName,
      value: item.count,
    }),
  );

  if (usageOffline) {
    return <OfflineTabState refreshing={refreshing} onRefresh={onRefresh} />;
  }

  return (
    <ScrollView
      testID={pantryTestIDs.analyticsTab}
      style={styles.tabContent}
      contentContainerStyle={[commonStyles.pageColumn, styles.tabScrollContent]}
      refreshControl={
        <PlainScrollRefreshControl
          refreshing={refreshing}
          onRefresh={onRefresh}
        />
      }
    >
      {/* Summary Cards */}
      <View style={styles.summaryRow}>
        <AnalyticsSummaryCard
          title={t('pantryAnalytics.totalUsage')}
          value={usageData?.totalUsageCount}
          icon="restaurant"
          subtitle={t('pantryAnalytics.itemsUsed')}
        />
        <AnalyticsSummaryCard
          title={t('pantryAnalytics.avgPerDay')}
          value={
            usageData
              ? formatDecimal(usageData.averageUsageCountPerDay, {
                  maximumFractionDigits: 1,
                })
              : undefined
          }
          icon="time-outline"
          subtitle={t('pantryAnalytics.itemsPerDay')}
        />
      </View>

      {usageFailed ? (
        <DataStateView state="error" onRetry={onRefresh} />
      ) : (
        <>
          {/* Usage Trend */}
          <ChartSection
            title={t('pantryAnalytics.usageTrend')}
            subtitle={t('pantryAnalytics.usageTrendSubtitle')}
            loading={usageLoading}
            isEmpty={!usageData?.usageTrend.length}
            chartHeight={200}
          >
            <TrendLineChart
              data={usageData?.usageTrend ?? []}
              height={200}
              uniProps={theme => ({ color: theme.colors.primaryText })}
            />
          </ChartSection>

          {/* Usage by Purpose */}
          <ChartSection
            title={t('pantryAnalytics.usageByPurpose')}
            loading={usageLoading}
            isEmpty={!usagePurposeData.length}
            chartHeight={150}
          >
            <BreakdownPieChart data={usagePurposeData} height={150} />
          </ChartSection>

          {/* Usage by Source */}
          <ChartSection
            title={t('pantryAnalytics.usageBySource')}
            loading={usageLoading}
            isEmpty={!usageSourceData.length}
            chartHeight={150}
          >
            <BreakdownPieChart data={usageSourceData} height={150} />
          </ChartSection>

          {/* Top Used Items */}
          <ChartSection
            title={t('pantryAnalytics.topUsedItems')}
            loading={usageLoading}
            isEmpty={!topUsedItemsData.length}
          >
            <TopItemsBarChart
              data={topUsedItemsData}
              uniProps={theme => ({ color: theme.colors.primaryText })}
            />
          </ChartSection>
        </>
      )}
    </ScrollView>
  );
};
