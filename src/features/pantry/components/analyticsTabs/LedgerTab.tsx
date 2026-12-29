import React from 'react';
import { View, ScrollView } from 'react-native';
import { moneyByCurrency } from '#domain/money';
import { useFormatCurrency } from '#hooks/settings/useMoney';
import { useTranslation } from '#i18n';
import { useBudgetAndPricesEnabled } from '#hooks/settings/useBudgetAndPricesEnabled';
import { PlainScrollRefreshControl } from '#components/atoms/themedComponents';
import { pantryTestIDs } from '#features/pantry/testIDs';
import { Text } from '#components/atoms/Text';
import { DataStateView } from '#components/organisms/DataStateView';
import { ChartSection } from '#features/pantry/components/analytics/ChartSection';
import type { PeriodGranularity } from '#features/pantry/domain/analytics';
import { safeParseDate } from '#utils/dateUtils';
import { formatMonthDay, formatMonthYear } from '#utils/formatters/date';
import {
  formatQuantityDisplay,
  formatQuantityForDisplay,
  unitLabel,
  type ShownUnit,
  type UnitLabelSource,
} from '#utils/formatQuantity';
import {
  AnalyticsSummaryCard,
  GranularityButton,
  OfflineTabState,
  TopItemsBarChart,
  styles,
  totalsByItem,
} from './shared';
import type { AnalyticsResult, SharedTabProps } from './shared';

/**
 * `periodLabel` is the period's first day or month on the household's calendar
 * (`2026-09-14`, `2026-09`), read as a date and written in the app's language.
 */
const formatPeriod = (
  label: string,
  granularity: PeriodGranularity,
): string => {
  const date = safeParseDate(label);
  if (!date) return '';
  return granularity === 'MONTHLY'
    ? formatMonthYear(date)
    : formatMonthDay(date);
};

/** The periods the tab lists, the latest last. */
const LISTED_PERIODS = 7;

/** A total as shown: none until the server answers, nor over mixed units. */
const totalIn = (
  total: number | null | undefined,
  unit: ShownUnit | null | undefined,
): string | null => (total == null ? null : formatQuantityDisplay(total, unit));

/** What a cost is per ("lata"): its unit, else the symbol it was tallied by. */
const costUnitOf = (cost: {
  unit: UnitLabelSource | null;
  unitSymbol: string | null;
}): string => unitLabel(cost.unit ?? { symbol: cost.unitSymbol });

/** The pantry analytics tab for every movement, as a running log. */
export const LedgerTab: React.FC<
  SharedTabProps & {
    ledgerData: AnalyticsResult['ledgerData'];
    ledgerLoading: AnalyticsResult['ledgerLoading'];
    ledgerFailed: AnalyticsResult['ledgerFailed'];
    ledgerOffline: AnalyticsResult['ledgerOffline'];
    ledgerGranularity: AnalyticsResult['ledgerGranularity'];
    setLedgerGranularity: AnalyticsResult['setLedgerGranularity'];
  }
> = ({
  ledgerData,
  ledgerLoading,
  ledgerFailed,
  ledgerOffline,
  ledgerGranularity,
  setLedgerGranularity,
  refreshing,
  onRefresh,
}) => {
  const { t } = useTranslation('pantry');
  const money = useFormatCurrency();
  const showsCost = useBudgetAndPricesEnabled();
  const costAnalytics = showsCost ? ledgerData?.costAnalytics : null;
  // One average per currency AND unit: a kilogram and a piece do not average.
  const unitCosts = costAnalytics?.averageCostPerUnit ?? [];
  const summary = ledgerData?.summary;
  const net = summary?.netQuantity ?? null;
  const [onlyUnitCost] = unitCosts.length === 1 ? unitCosts : [];

  const ledgerPeriodData =
    ledgerData?.periodData.slice(-LISTED_PERIODS).map(period => ({
      date: formatPeriod(period.periodLabel, ledgerGranularity),
      // Counts of each movement: amounts in different units do not add.
      additions: period.additionCount,
      consumptions: period.consumptionCount,
      wastes: period.wasteCount,
    })) ?? [];
  const topRestockedItemsData = totalsByItem(
    ledgerData?.topRestockedItems ?? [],
  ).map(item => ({ label: item.itemName, value: item.count }));

  const granularityOptions: { value: PeriodGranularity; label: string }[] = [
    {
      value: 'DAILY',
      label: t('pantryAnalytics.granularityDaily'),
    },
    {
      value: 'WEEKLY',
      label: t('labels.weekly'),
    },
    {
      value: 'MONTHLY',
      label: t('labels.monthly'),
    },
  ];

  if (ledgerOffline) {
    return <OfflineTabState refreshing={refreshing} onRefresh={onRefresh} />;
  }

  return (
    <ScrollView
      testID={pantryTestIDs.analyticsTab}
      style={styles.tabContent}
      contentContainerStyle={styles.tabScrollContent}
      refreshControl={
        <PlainScrollRefreshControl
          refreshing={refreshing}
          onRefresh={onRefresh}
        />
      }
    >
      {/* Granularity Selector */}
      <View style={styles.granularityRow}>
        <Text role="label" tone="secondary">
          {t('pantryAnalytics.period')}
        </Text>
        <View style={styles.granularityButtons}>
          {granularityOptions.map(option => (
            <GranularityButton
              key={option.value}
              label={option.label}
              isActive={ledgerGranularity === option.value}
              onPress={() => setLedgerGranularity(option.value)}
            />
          ))}
        </View>
      </View>

      {/* Amounts in different units don't add, so there is a total only in one. */}
      {summary && net !== null ? (
        <>
          <View style={styles.summaryRow}>
            <AnalyticsSummaryCard
              title={t('pantryAnalytics.added')}
              value={totalIn(summary.totalAdded, summary.unit)}
              icon="add-circle-outline"
              uniProps={theme => ({ color: theme.colors.success })}
              subtitle={t('pantryAnalytics.totalQuantity')}
            />
            <AnalyticsSummaryCard
              title={t('pantryAnalytics.consumed')}
              value={totalIn(summary.totalConsumed, summary.unit)}
              icon="restaurant"
              uniProps={theme => ({ color: theme.colors.primaryText })}
              subtitle={t('pantryAnalytics.totalQuantity')}
            />
          </View>

          <View style={styles.summaryRow}>
            <AnalyticsSummaryCard
              title={t('pantryAnalytics.wasted')}
              value={totalIn(summary.totalWasted, summary.unit)}
              icon="trash-outline"
              uniProps={theme => ({ color: theme.colors.error })}
              subtitle={t('pantryAnalytics.totalQuantity')}
            />
            <AnalyticsSummaryCard
              title={t('pantryAnalytics.netChange')}
              value={totalIn(net, summary.unit)}
              icon="trending-up"
              uniProps={theme => ({
                color: net >= 0 ? theme.colors.success : theme.colors.error,
              })}
              subtitle={t('pantryAnalytics.netChangeFormula')}
            />
          </View>
        </>
      ) : null}

      {/* Transaction Counts */}
      <View style={styles.summaryRow}>
        <AnalyticsSummaryCard
          title={t('pantryAnalytics.additions')}
          value={summary?.additionCount}
          icon="add-circle-outline"
          subtitle={t('pantryAnalytics.transactions')}
        />
        <AnalyticsSummaryCard
          title={t('pantryAnalytics.consumptions')}
          value={summary?.consumptionCount}
          icon="remove-circle-outline"
          subtitle={t('pantryAnalytics.transactions')}
        />
      </View>

      {ledgerFailed ? (
        <DataStateView state="error" onRetry={onRefresh} />
      ) : (
        <>
          {/* Cost Analytics */}
          {!!costAnalytics && (
            <View style={styles.summaryRow}>
              <AnalyticsSummaryCard
                title={t('labels.totalSpent')}
                // No costed restock in the period is an unknown spend, never zero.
                value={moneyByCurrency(
                  costAnalytics.totalSpentByCurrency,
                  money,
                )}
                icon="cash-outline"
                uniProps={theme => ({ color: theme.colors.warning })}
              />
              {!!onlyUnitCost && (
                <AnalyticsSummaryCard
                  title={t('labels.avgCostPerUnit')}
                  value={money(
                    onlyUnitCost.cost.amount,
                    onlyUnitCost.cost.currencyCode,
                  )}
                  icon="calculator-outline"
                  uniProps={theme => ({ color: theme.colors.warning })}
                  subtitle={
                    costUnitOf(onlyUnitCost)
                      ? t('pantryAnalytics.perUnit', {
                          unit: costUnitOf(onlyUnitCost),
                        })
                      : undefined
                  }
                />
              )}
            </View>
          )}

          {unitCosts.length > 1 && (
            <ChartSection
              title={t('labels.avgCostPerUnit')}
              loading={ledgerLoading}
              isEmpty={false}
            >
              <View style={styles.unitBreakdownList}>
                {unitCosts.map(cost => (
                  <View
                    key={`${cost.cost.currencyCode}:${cost.unitSymbol ?? ''}`}
                    style={styles.unitBreakdownItem}
                  >
                    <Text role="bodyStrong">
                      {money(cost.cost.amount, cost.cost.currencyCode)}
                    </Text>
                    {!!costUnitOf(cost) && (
                      <Text role="caption" tone="secondary">
                        {t('pantryAnalytics.perUnit', {
                          unit: costUnitOf(cost),
                        })}
                      </Text>
                    )}
                  </View>
                ))}
              </View>
            </ChartSection>
          )}

          {/* Period Breakdown Chart */}
          <ChartSection
            title={t('pantryAnalytics.activityOverTime')}
            loading={ledgerLoading}
            isEmpty={!ledgerPeriodData.length}
          >
            <View style={styles.periodLegend}>
              <View style={styles.legendItem}>
                <View style={styles.legendDotSuccess} />
                <Text role="caption" tone="secondary">
                  {t('pantryAnalytics.added')}
                </Text>
              </View>
              <View style={styles.legendItem}>
                <View style={styles.legendDotPrimary} />
                <Text role="caption" tone="secondary">
                  {t('pantryAnalytics.consumed')}
                </Text>
              </View>
              <View style={styles.legendItem}>
                <View style={styles.legendDotError} />
                <Text role="caption" tone="secondary">
                  {t('pantryAnalytics.wasted')}
                </Text>
              </View>
            </View>
            {ledgerPeriodData.length > 0 && (
              <View style={styles.periodDataList}>
                {ledgerPeriodData.map((period, index) => (
                  <View key={index} style={styles.periodRow}>
                    <Text role="caption" style={styles.periodLabel}>
                      {period.date}
                    </Text>
                    <View style={styles.periodValues}>
                      <Text
                        role="label"
                        tone="success"
                        align="right"
                        style={styles.periodValue}
                      >
                        +{formatQuantityForDisplay(period.additions)}
                      </Text>
                      <Text
                        role="label"
                        tone="accent"
                        align="right"
                        style={styles.periodValue}
                      >
                        -{formatQuantityForDisplay(period.consumptions)}
                      </Text>
                      <Text
                        role="label"
                        tone="danger"
                        align="right"
                        style={styles.periodValue}
                      >
                        -{formatQuantityForDisplay(period.wastes)}
                      </Text>
                    </View>
                  </View>
                ))}
              </View>
            )}
          </ChartSection>

          {/* Unit Breakdown - Additions */}
          {!!ledgerData && ledgerData.summary.additionsByUnit.length > 0 && (
            <ChartSection
              title={t('pantryAnalytics.additionsByUnit')}
              loading={ledgerLoading}
              isEmpty={false}
            >
              <View style={styles.unitBreakdownList}>
                {ledgerData.summary.additionsByUnit.map((unit, index) => (
                  <View
                    key={unit.unitId || index}
                    style={styles.unitBreakdownItem}
                  >
                    <Text role="bodyStrong">
                      {formatQuantityDisplay(
                        unit.totalQuantity,
                        unit.unit ?? {
                          symbol: unit.unitSymbol,
                          name: unit.unitName,
                        },
                      )}
                    </Text>
                    <Text role="caption" tone="secondary">
                      {t('pantryAnalytics.transactionCount', {
                        count: unit.count,
                      })}
                    </Text>
                  </View>
                ))}
              </View>
            </ChartSection>
          )}

          {/* Unit Breakdown - Consumption */}
          {!!ledgerData && ledgerData.summary.consumptionByUnit.length > 0 && (
            <ChartSection
              title={t('pantryAnalytics.consumptionByUnit')}
              loading={ledgerLoading}
              isEmpty={false}
            >
              <View style={styles.unitBreakdownList}>
                {ledgerData.summary.consumptionByUnit.map((unit, index) => (
                  <View
                    key={unit.unitId || index}
                    style={styles.unitBreakdownItem}
                  >
                    <Text role="bodyStrong">
                      {formatQuantityDisplay(
                        unit.totalQuantity,
                        unit.unit ?? {
                          symbol: unit.unitSymbol,
                          name: unit.unitName,
                        },
                      )}
                    </Text>
                    <Text role="caption" tone="secondary">
                      {t('pantryAnalytics.transactionCount', {
                        count: unit.count,
                      })}
                    </Text>
                  </View>
                ))}
              </View>
            </ChartSection>
          )}

          {/* Top Restocked Items */}
          <ChartSection
            title={t('pantryAnalytics.topRestockedItems')}
            loading={ledgerLoading}
            isEmpty={!topRestockedItemsData.length}
          >
            <TopItemsBarChart
              data={topRestockedItemsData}
              uniProps={theme => ({ color: theme.colors.success })}
            />
          </ChartSection>
        </>
      )}
    </ScrollView>
  );
};
