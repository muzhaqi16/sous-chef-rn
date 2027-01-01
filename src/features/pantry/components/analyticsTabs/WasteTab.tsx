import React from 'react';
import { View, ScrollView } from 'react-native';
import { moneyByCurrency } from '#domain/money';
import { useFormatCurrency } from '#hooks/settings/useMoney';
import { formatPercent } from '#utils/formatters/number';
import { totalsByItem } from '#features/pantry/domain/analytics';
import { wasteReasonLabel } from '#features/pantry/utils/wasteReasons';
import { useTranslation } from '#i18n';
import { useBudgetAndPricesEnabled } from '#hooks/settings/useBudgetAndPricesEnabled';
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

/** The pantry analytics tab for what was thrown away. */
export const WasteTab: React.FC<
  SharedTabProps & {
    wasteData: AnalyticsResult['wasteData'];
    wasteLoading: AnalyticsResult['wasteLoading'];
    wasteFailed: AnalyticsResult['wasteFailed'];
    wasteOffline: AnalyticsResult['wasteOffline'];
  }
> = ({
  wasteData,
  wasteLoading,
  wasteFailed,
  wasteOffline,
  refreshing,
  onRefresh,
}) => {
  const { t } = useTranslation('pantry');
  const money = useFormatCurrency();
  const showsCost = useBudgetAndPricesEnabled();

  const wasteReasonData =
    wasteData?.wasteByReason.map(item => ({
      label: wasteReasonLabel(item.wasteReason, t),
      value: item.count,
      percentage: item.percentage,
    })) ?? [];
  const topWastedItemsData = totalsByItem(wasteData?.topWastedItems ?? []).map(
    item => ({
      label: item.itemName,
      value: item.count,
      secondaryLabel: showsCost
        ? moneyByCurrency(item.valueByCurrency, money)
        : undefined,
    }),
  );

  if (wasteOffline) {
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
          title={t('pantryAnalytics.totalWaste')}
          value={wasteData?.totalWasteCount}
          icon="trash-outline"
          uniProps={theme => ({ color: theme.colors.error })}
          subtitle={t('pantryAnalytics.itemsWasted')}
        />
        <AnalyticsSummaryCard
          title={t('pantryAnalytics.wasted')}
          value={wasteData ? formatPercent(wasteData.wasteRate) : null}
          icon="pie-chart"
          uniProps={theme => ({ color: theme.colors.warning })}
          subtitle={t('pantryAnalytics.ofWhatLeft')}
        />
      </View>

      {showsCost ? (
        <View style={styles.summaryRow}>
          <AnalyticsSummaryCard
            title={t('pantryAnalytics.estValueLost')}
            // No costed batch among the waste is an unknown value, never zero.
            value={moneyByCurrency(wasteData?.valueByCurrency ?? [], money)}
            icon="cash-outline"
            uniProps={theme => ({ color: theme.colors.error })}
          />
        </View>
      ) : null}

      <View style={styles.summaryRow}>
        <AnalyticsSummaryCard
          title={t('pantryAnalytics.composted')}
          value={wasteData?.composted}
          icon="leaf-outline"
          uniProps={theme => ({ color: theme.colors.success })}
          subtitle={t('pantryAnalytics.itemsWasted')}
        />
        <AnalyticsSummaryCard
          title={t('pantryAnalytics.recycled')}
          value={wasteData?.recycled}
          icon="refresh-outline"
          uniProps={theme => ({ color: theme.colors.info })}
          subtitle={t('pantryAnalytics.itemsWasted')}
        />
      </View>

      {wasteFailed ? (
        <DataStateView state="error" onRetry={onRefresh} />
      ) : (
        <>
          {/* Waste Trend */}
          <ChartSection
            title={t('pantryAnalytics.wasteTrend')}
            subtitle={t('pantryAnalytics.wasteTrendSubtitle')}
            loading={wasteLoading}
            isEmpty={!wasteData?.wasteTrend.length}
            chartHeight={200}
          >
            <TrendLineChart
              data={wasteData?.wasteTrend ?? []}
              height={200}
              uniProps={theme => ({ color: theme.colors.error })}
            />
          </ChartSection>

          {/* Waste by Reason */}
          <ChartSection
            title={t('pantryAnalytics.wasteByReason')}
            loading={wasteLoading}
            isEmpty={!wasteReasonData.length}
            chartHeight={150}
          >
            <BreakdownPieChart data={wasteReasonData} height={150} />
          </ChartSection>

          {/* Top Wasted Items */}
          <ChartSection
            title={t('pantryAnalytics.topWastedItems')}
            loading={wasteLoading}
            isEmpty={!topWastedItemsData.length}
          >
            <TopItemsBarChart
              data={topWastedItemsData}
              uniProps={theme => ({ color: theme.colors.error })}
            />
          </ChartSection>
        </>
      )}
    </ScrollView>
  );
};
