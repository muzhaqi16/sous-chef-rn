import { useState } from 'react';
import { endOfDay } from 'date-fns';
import { skipToken, useQuery } from '@apollo/client/react';
import { fromDateKey } from '#domain/dateKey';
import type {
  AnalyticsRange,
  LedgerAnalytics,
  PeriodGranularity,
  RankedFood,
  TrendPoint,
  UnitCost,
  UnitTotal,
  UsageAnalytics,
  WasteAnalytics,
} from '#features/pantry/domain/analytics';
import {
  GetPantryUsageAnalyticsDocument,
  GetPantryWasteAnalyticsDocument,
  GetPantryLedgerAnalyticsDocument,
  type GetPantryLedgerAnalyticsQuery,
  type GetPantryUsageAnalyticsQuery,
  type GetPantryWasteAnalyticsQuery,
} from '#features/pantry/graphql/pantry.generated';
import type { AnalyticsFilters } from '#graphql/generated/schemaTypes';
import { useApolloErrorLogger } from '#hooks/apollo/useApolloErrorLogger';
import { useOfflineAwareError } from '#hooks/app/useOfflineAwareError';
import { useTranslation } from '#i18n';
import { errorCopy } from '#services/errorService';
import { type UnitIndex, useUnitIndex } from '#entities/unit/unitData';
import { heldEntry } from '#utils/heldEntry';
import { moneyOf } from '#entities/currency/moneyData';

type UsageAnswer = NonNullable<
  GetPantryUsageAnalyticsQuery['pantry']
>['usageAnalytics'];
type WasteAnswer = NonNullable<
  GetPantryWasteAnalyticsQuery['pantry']
>['wasteAnalytics'];
type LedgerAnswer = NonNullable<
  GetPantryLedgerAnalyticsQuery['pantry']
>['ledgerAnalytics'];
type UnitTotalAnswer = LedgerAnswer['summary']['additionsByUnit'][number];
type UnitCostAnswer = NonNullable<
  LedgerAnswer['costAnalytics']
>['averageUnitCosts'][number];

const trendOf = (
  points: readonly { periodStartsAt: string; count: number }[],
): TrendPoint[] =>
  points.map(({ periodStartsAt, count }) => ({ date: periodStartsAt, count }));

// Each figure's unit is the one the reference data holds; none until it lands.
const rankedFoodOf =
  (units: UnitIndex) =>
  (entry: {
    itemId: string;
    itemName: string;
    imageUrl: string | null;
    count: number;
    unit: { id: string } | null;
  }): RankedFood => ({
    itemId: entry.itemId,
    itemName: entry.itemName,
    imageUrl: entry.imageUrl,
    count: entry.count,
    unitName: heldEntry(units, entry.unit)?.name ?? null,
  });

const unitTotalOf =
  (units: UnitIndex) =>
  (entry: UnitTotalAnswer): UnitTotal => {
    const unit = heldEntry(units, entry.totalQuantity.unit);
    return {
      unitId: entry.totalQuantity.unitId,
      unitName: unit?.name ?? null,
      unitSymbol: unit?.symbol ?? null,
      totalQuantity: entry.totalQuantity.value,
      count: entry.count,
      unit,
    };
  };

const unitCostOf =
  (units: UnitIndex) =>
  (entry: UnitCostAnswer): UnitCost => {
    const unit = heldEntry(units, entry.per.unit);
    return {
      cost: moneyOf(entry.money),
      unitSymbol: unit?.symbol ?? null,
      unit,
    };
  };

const usageOf = (answer: UsageAnswer, units: UnitIndex): UsageAnalytics => ({
  totalUsageCount: answer.totalUsageCount,
  averageUsageCountPerDay: answer.averageUsageCountPerDay,
  periodStartsAt: answer.periodStartsAt,
  periodEndsAt: answer.periodEndsAt,
  usageByPurpose: answer.usageByPurpose.map(({ purpose, count, percent }) => ({
    purpose,
    count,
    percentage: percent,
  })),
  usageBySource: answer.usageBySource.map(({ source, count, percent }) => ({
    source,
    count,
    percentage: percent,
  })),
  topUsedItems: answer.topUsedItems.map(rankedFoodOf(units)),
  usageTrend: trendOf(answer.usageTrend),
});

const wasteOf = (answer: WasteAnswer, units: UnitIndex): WasteAnalytics => ({
  totalWasteCount: answer.totalWasteCount,
  wasteRate: answer.wasteRate,
  composted: answer.compostedCount,
  recycled: answer.recycledCount,
  periodStartsAt: answer.periodStartsAt,
  periodEndsAt: answer.periodEndsAt,
  valueByCurrency: answer.valueByCurrency.map(moneyOf),
  wasteByReason: answer.wasteByReason.map(
    ({ wasteReason, count, percent }) => ({
      wasteReason,
      count,
      percentage: percent,
    }),
  ),
  topWastedItems: answer.topWastedItems.map(entry => ({
    ...rankedFoodOf(units)(entry),
    valueByCurrency: entry.valueByCurrency.map(moneyOf),
  })),
  wasteTrend: trendOf(answer.wasteTrend),
});

const ledgerOf = (answer: LedgerAnswer, units: UnitIndex): LedgerAnalytics => {
  const { summary, costAnalytics } = answer;
  // The totals share one tracking unit, or are all null.
  const totalsUnitId = (
    summary.totalAdded ??
    summary.totalConsumed ??
    summary.totalWasted ??
    summary.netQuantity
  )?.unitId;
  return {
    granularity: answer.granularity,
    periodStartsAt: answer.periodStartsAt,
    periodEndsAt: answer.periodEndsAt,
    summary: {
      totalAdded: summary.totalAdded?.value ?? null,
      totalConsumed: summary.totalConsumed?.value ?? null,
      totalWasted: summary.totalWasted?.value ?? null,
      netQuantity: summary.netQuantity?.value ?? null,
      additionCount: summary.additionCount,
      consumptionCount: summary.consumptionCount,
      wasteCount: summary.wasteCount,
      unitName: (totalsUnitId && units.get(totalsUnitId)?.name) ?? null,
      additionsByUnit: summary.additionsByUnit.map(unitTotalOf(units)),
      consumptionByUnit: summary.consumptionByUnit.map(unitTotalOf(units)),
    },
    periodData: answer.periodData.map(period => ({
      periodStartsAt: period.periodStartsAt,
      periodEndsAt: period.periodEndsAt,
      periodLabel: period.periodLabel,
      additionCount: period.additionCount,
      consumptionCount: period.consumptionCount,
      wasteCount: period.wasteCount,
      additionCost: period.additionCost.map(moneyOf),
    })),
    costAnalytics: costAnalytics && {
      totalSpentByCurrency: costAnalytics.totalSpentByCurrency.map(moneyOf),
      averageCostPerUnit: costAnalytics.averageUnitCosts.map(unitCostOf(units)),
      costByStore: costAnalytics.costByStore.map(store => ({
        storeId: store.storeId,
        storeName: store.storeName,
        itemCount: store.itemCount,
        totalSpentByCurrency: store.totalSpentByCurrency.map(moneyOf),
        averageCostPerUnit: store.averageUnitCosts.map(unitCostOf(units)),
      })),
    },
    topRestockedItems: answer.topRestockedItems.map(rankedFoodOf(units)),
  };
};

const filterOf = (range: AnalyticsRange): AnalyticsFilters => ({
  ...(typeof range === 'string'
    ? { dateRangePreset: range }
    : {
        customRange: {
          startsAt: fromDateKey(range.startsOn).toISOString(),
          endsAt: endOfDay(fromDateKey(range.endsOn)).toISOString(),
        },
      }),
  topItemsLimit: 10,
});

interface UsePantryAnalyticsOptions {
  pantryId: string | undefined;
  initialDateRange?: AnalyticsRange;
  ledgerGranularity?: PeriodGranularity;
}

interface UsePantryAnalyticsReturn {
  usageData: UsageAnalytics | null;
  usageLoading: boolean;
  /** Localized copy for the failed read; never the server's message. */
  usageError: string | undefined;
  /** No network was attempted and nothing was cached for these filters. */
  usageOffline: boolean;
  wasteData: WasteAnalytics | null;
  wasteLoading: boolean;
  wasteError: string | undefined;
  wasteOffline: boolean;
  ledgerData: LedgerAnalytics | null;
  ledgerLoading: boolean;
  ledgerError: string | undefined;
  ledgerOffline: boolean;
  dateRange: AnalyticsRange;
  setDateRange: (range: AnalyticsRange) => void;
  ledgerGranularity: PeriodGranularity;
  setLedgerGranularity: (granularity: PeriodGranularity) => void;
  refetch: () => Promise<void>;
}

export function usePantryAnalytics({
  pantryId,
  initialDateRange = 'LAST_MONTH',
  ledgerGranularity: initialLedgerGranularity = 'WEEKLY',
}: UsePantryAnalyticsOptions): UsePantryAnalyticsReturn {
  const { t } = useTranslation();
  const units = useUnitIndex();
  const [dateRange, setDateRange] = useState<AnalyticsRange>(initialDateRange);
  const [ledgerGranularity, setLedgerGranularity] = useState<PeriodGranularity>(
    initialLedgerGranularity,
  );

  const validPantryId = pantryId?.trim() ? pantryId : null;

  const filter = filterOf(dateRange);

  const {
    data: usageQueryData,
    loading: usageLoading,
    error: usageError,
    refetch: refetchUsage,
  } = useQuery(
    GetPantryUsageAnalyticsDocument,
    validPantryId
      ? { variables: { pantryId: validPantryId, filter }, refetchOn: false }
      : skipToken,
  );

  const {
    data: wasteQueryData,
    loading: wasteLoading,
    error: wasteError,
    refetch: refetchWaste,
  } = useQuery(
    GetPantryWasteAnalyticsDocument,
    validPantryId
      ? { variables: { pantryId: validPantryId, filter }, refetchOn: false }
      : skipToken,
  );

  const {
    data: ledgerQueryData,
    loading: ledgerLoading,
    error: ledgerError,
    refetch: refetchLedger,
  } = useQuery(
    GetPantryLedgerAnalyticsDocument,
    validPantryId
      ? {
          variables: {
            pantryId: validPantryId,
            filter,
            granularity: ledgerGranularity,
          },
          refetchOn: false,
        }
      : skipToken,
  );

  useApolloErrorLogger(GetPantryUsageAnalyticsDocument, usageError);
  useApolloErrorLogger(GetPantryWasteAnalyticsDocument, wasteError);
  useApolloErrorLogger(GetPantryLedgerAnalyticsDocument, ledgerError);

  /**
   * `allSettled`, not `all`, so a refresh always resolves whatever the global
   * `errorPolicy` default happens to be; each query reports its own error state.
   */
  const refetch = async () => {
    if (!validPantryId) return;
    await Promise.allSettled([refetchUsage(), refetchWaste(), refetchLedger()]);
  };

  const usageAnswer = usageQueryData?.pantry?.usageAnalytics;
  const usageAnalytics = usageAnswer ? usageOf(usageAnswer, units) : null;
  const wasteAnswer = wasteQueryData?.pantry?.wasteAnalytics;
  const wasteAnalytics = wasteAnswer ? wasteOf(wasteAnswer, units) : null;
  const ledgerAnswer = ledgerQueryData?.pantry?.ledgerAnalytics;
  const ledgerAnalytics = ledgerAnswer ? ledgerOf(ledgerAnswer, units) : null;

  const toCopy = (error: unknown) =>
    error ? errorCopy(error, t, t('errors.codes.genericRetry')) : undefined;

  // Filtered by `dateRange` / `granularity`, so each combination is its own
  // cache entry — offline, changing a filter is a guaranteed miss even when the
  // screen was populated a second ago. See `useOfflineAwareError`.
  const usage = useOfflineAwareError(usageError, usageAnalytics !== null);
  const waste = useOfflineAwareError(wasteError, wasteAnalytics !== null);
  const ledger = useOfflineAwareError(ledgerError, ledgerAnalytics !== null);

  // `loading && !data`, never `loading`, which is true on EVERY mount and would
  // spin over drawn charts. A filter change still spins: each
  // dateRange/granularity is its own cache entry.
  const usageIsBlank = usageLoading && usageAnalytics === null;
  const wasteIsBlank = wasteLoading && wasteAnalytics === null;
  const ledgerIsBlank = ledgerLoading && ledgerAnalytics === null;

  return {
    usageData: usageAnalytics,
    usageLoading: usageIsBlank,
    usageError: toCopy(usage.error),
    usageOffline: usage.offline,
    wasteData: wasteAnalytics,
    wasteLoading: wasteIsBlank,
    wasteError: toCopy(waste.error),
    wasteOffline: waste.offline,
    ledgerData: ledgerAnalytics,
    ledgerLoading: ledgerIsBlank,
    ledgerError: toCopy(ledger.error),
    ledgerOffline: ledger.offline,
    dateRange,
    setDateRange,
    ledgerGranularity,
    setLedgerGranularity,
    refetch,
  };
}
