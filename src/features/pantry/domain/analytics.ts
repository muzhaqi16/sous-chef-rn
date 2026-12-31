import type { DaySpan } from '#domain/dateKey';
import { addByCurrency, type Money } from '#domain/money';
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

const DAY_MS = 24 * 60 * 60 * 1000;
/** Past the hour a clock change moves a midnight by, as a share of a day. */
const CLOCK_CHANGE = 0.05;

/**
 * How many rows each day of a period holds, its first day first. The API lists
 * the days that have some, by the household's midnight, earliest first.
 */
export function dailyCounts(
  days: readonly { periodStartsAt: string; count: number }[],
  period: { periodStartsAt: string; periodEndsAt: string },
): number[] {
  const [first] = days;
  if (!first) return [];
  const daysFromFirst = (instant: string) =>
    (Date.parse(instant) - Date.parse(first.periodStartsAt)) / DAY_MS;
  const before = Math.max(
    0,
    Math.ceil(-daysFromFirst(period.periodStartsAt) - CLOCK_CHANGE),
  );
  const after = Math.max(
    0,
    Math.floor(daysFromFirst(period.periodEndsAt) - CLOCK_CHANGE),
  );
  const counts = new Array<number>(before + 1 + after).fill(0);
  for (const { periodStartsAt, count } of days) {
    counts[before + Math.round(daysFromFirst(periodStartsAt))] = count;
  }
  return counts;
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

/**
 * One row per food, most first. A food moved in two units comes back as one
 * entry per unit, and `count` is a number of events, so they add.
 */
export function totalsByItem<
  T extends Pick<RankedFood, 'itemId' | 'count'> & {
    readonly valueByCurrency?: readonly Money[];
  },
>(entries: readonly T[]): T[] {
  const merged = new Map<string, T>();
  for (const entry of entries) {
    const held = merged.get(entry.itemId);
    if (!held) {
      merged.set(entry.itemId, entry);
      continue;
    }
    merged.set(entry.itemId, {
      ...held,
      count: held.count + entry.count,
      ...(held.valueByCurrency || entry.valueByCurrency
        ? {
            valueByCurrency: addByCurrency([
              ...(held.valueByCurrency ?? []),
              ...(entry.valueByCurrency ?? []),
            ]),
          }
        : {}),
    });
  }
  return [...merged.values()].sort((a, b) => b.count - a.count);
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
  /** The uses of each day of the period, its first day first. */
  readonly usageTrend: readonly number[];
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
  /** The wastes of each day of the period, its first day first. */
  readonly wasteTrend: readonly number[];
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
    /** The unit the four totals share. */
    readonly unit: LabelledUnit | null;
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
