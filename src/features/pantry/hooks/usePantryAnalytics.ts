import { useState } from 'react';
import { skipToken, useQuery } from '@apollo/client/react';
import type {
  DateRange,
  LedgerAnalytics,
  PeriodGranularity,
  UsageAnalytics,
  WasteAnalytics,
} from '#features/pantry/domain/analytics';
import {
  GetPantryUsageAnalyticsDocument,
  GetPantryWasteAnalyticsDocument,
  GetPantryLedgerAnalyticsDocument,
  type GetPantryLedgerAnalyticsQuery,
} from '#features/pantry/graphql/pantry.generated';
import type { AnalyticsFilters } from '#graphql/generated/schemaTypes';
import { useApolloErrorLogger } from '#hooks/apollo/useApolloErrorLogger';
import { useOfflineAwareError } from '#hooks/app/useOfflineAwareError';
import { useTranslation } from '#i18n';
import { errorCopy } from '#services/errorService';
import { type UnitIndex, useUnitIndex } from '#entities/unit/unitData';
import { heldEntry } from '#utils/heldEntry';

type LedgerAnswer = NonNullable<
  NonNullable<GetPantryLedgerAnalyticsQuery['pantry']>['ledgerAnalytics']
>;

/** Each figure's unit as the reference data holds it. */
const withUnit = <T extends { unit: { id: string } | null }>(
  entries: readonly T[],
  units: UnitIndex,
) => entries.map(entry => ({ ...entry, unit: heldEntry(units, entry.unit) }));

const ledgerWithUnits = (
  answer: LedgerAnswer,
  units: UnitIndex,
): LedgerAnalytics => ({
  ...answer,
  summary: {
    ...answer.summary,
    additionsByUnit: withUnit(answer.summary.additionsByUnit, units),
    consumptionByUnit: withUnit(answer.summary.consumptionByUnit, units),
  },
  costAnalytics: answer.costAnalytics && {
    ...answer.costAnalytics,
    averageCostPerUnit: withUnit(
      answer.costAnalytics.averageCostPerUnit,
      units,
    ),
    costByStore: answer.costAnalytics.costByStore.map(store => ({
      ...store,
      averageCostPerUnit: withUnit(store.averageCostPerUnit, units),
    })),
  },
});

interface UsePantryAnalyticsOptions {
  pantryId: string | undefined;
  initialDateRange?: DateRange;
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
  dateRange: DateRange;
  setDateRange: (range: DateRange) => void;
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
  const [dateRange, setDateRange] = useState<DateRange>(initialDateRange);
  const [ledgerGranularity, setLedgerGranularity] = useState<PeriodGranularity>(
    initialLedgerGranularity,
  );

  const validPantryId = pantryId?.trim() ? pantryId : null;

  const filter: AnalyticsFilters = {
    dateRange,
    topItemsLimit: 10,
  };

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

  const usageAnalytics: UsageAnalytics | null =
    usageQueryData?.pantry?.usageAnalytics ?? null;
  const wasteAnalytics: WasteAnalytics | null =
    wasteQueryData?.pantry?.wasteAnalytics ?? null;
  const ledgerAnswer = ledgerQueryData?.pantry?.ledgerAnalytics;
  const ledgerAnalytics: LedgerAnalytics | null = ledgerAnswer
    ? ledgerWithUnits(ledgerAnswer, units)
    : null;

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
