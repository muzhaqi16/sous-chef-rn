import type { DaySpan } from '#domain/dateKey';
import type { Money } from '#domain/money';
import type {
  UsagePurpose,
  UsageSource,
  WasteReason,
} from '#entities/pantryItem/domain/usage';

/** The window a pantry's analytics cover, counted back from today. */
export type DateRange =
  | 'LAST_MONTH'
  | 'LAST_QUARTER'
  | 'LAST_WEEK'
  | 'LAST_YEAR';

/** What the analytics cover: a range back from today, or the days stated. */
export type AnalyticsRange = DateRange | DaySpan;

/** How the ledger groups its periods. */
export type PeriodGranularity = 'DAILY' | 'MONTHLY' | 'WEEKLY';

/** One day's count on a trend line. */
export interface TrendPoint {
  readonly date: string;
  readonly count: number;
}

/** A share of a total, by what it counts. */
interface Share {
  readonly count: number;
  readonly percentage: number;
}

/** A food that ranks among the most used, wasted or restocked. */
export interface RankedFood {
  readonly itemId: string;
  readonly itemName: string;
  readonly imageUrl: string | null;
  readonly count: number;
  readonly unitName: string | null;
}

/** A unit a total is stated in, with what its label reads. */
interface LabelledUnit {
  readonly id: string;
  readonly symbol: string;
}

export interface UsageAnalytics {
  readonly totalUsageCount: number;
  readonly averageUsageCountPerDay: number;
  readonly periodStartsAt: string;
  readonly periodEndsAt: string;
  readonly usageByPurpose: readonly (Share & { purpose: UsagePurpose })[];
  readonly usageBySource: readonly (Share & { source: UsageSource })[];
  readonly topUsedItems: readonly RankedFood[];
  readonly usageTrend: readonly TrendPoint[];
}

export interface WasteAnalytics {
  readonly totalWasteCount: number;
  readonly wasteRate: number;
  readonly composted: number;
  readonly recycled: number;
  readonly periodStartsAt: string;
  readonly periodEndsAt: string;
  readonly valueByCurrency: readonly Money[];
  readonly wasteByReason: readonly (Share & { wasteReason: WasteReason })[];
  readonly topWastedItems: readonly (RankedFood & {
    valueByCurrency: readonly Money[];
  })[];
  readonly wasteTrend: readonly TrendPoint[];
}

/** What a period's additions or uses came to in one unit. */
export interface UnitTotal {
  readonly unitId: string;
  /** Null when the answer names no unit. */
  readonly unitName: string | null;
  readonly unitSymbol: string | null;
  readonly totalQuantity: number;
  readonly count: number;
  readonly unit: LabelledUnit | null;
}

/** What one unit of a food cost on average. */
export interface UnitCost {
  readonly unitSymbol: string | null;
  readonly cost: Money;
  readonly unit: LabelledUnit | null;
}

export interface LedgerAnalytics {
  readonly granularity: PeriodGranularity;
  readonly periodStartsAt: string;
  readonly periodEndsAt: string;
  readonly summary: {
    readonly totalAdded: number | null;
    readonly totalConsumed: number | null;
    readonly totalWasted: number | null;
    readonly netQuantity: number | null;
    readonly additionCount: number;
    readonly consumptionCount: number;
    readonly wasteCount: number;
    readonly unitName: string | null;
    readonly additionsByUnit: readonly UnitTotal[];
    readonly consumptionByUnit: readonly UnitTotal[];
  };
  readonly periodData: readonly {
    readonly periodStartsAt: string;
    readonly periodEndsAt: string;
    readonly periodLabel: string;
    readonly additionCount: number;
    readonly consumptionCount: number;
    readonly wasteCount: number;
    readonly additionCost: readonly Money[];
  }[];
  readonly costAnalytics: {
    readonly totalSpentByCurrency: readonly Money[];
    readonly averageCostPerUnit: readonly UnitCost[];
    readonly costByStore: readonly {
      readonly storeId: string | null;
      readonly storeName: string | null;
      readonly itemCount: number;
      readonly totalSpentByCurrency: readonly Money[];
      readonly averageCostPerUnit: readonly UnitCost[];
    }[];
  } | null;
  readonly topRestockedItems: readonly RankedFood[];
}
