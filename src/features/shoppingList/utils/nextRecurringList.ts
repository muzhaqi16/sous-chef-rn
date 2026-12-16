import { toDateKey } from '#domain/dateKey';
import type { RepeatPattern } from '#entities/shoppingList/domain/shoppingList';
import {
  listFromTemplate,
  type CopyableList,
  type DerivedList,
} from './listFromTemplate';

/** How one interval of a pattern carries a date forward. */
type RecurrenceAdvance = (from: Date, interval: number) => Date;

const byDays =
  (daysPerPeriod: number): RecurrenceAdvance =>
  (from, interval) => {
    const next = new Date(from);
    next.setDate(from.getDate() + interval * daysPerPeriod);
    return next;
  };

/**
 * Where one interval lands, per pattern — the client half of the server's
 * `RECURRENCE_ADVANCE`. `CUSTOM` counts days, which is what an interval means
 * when the pattern names no larger period.
 */
const RECURRENCE_ADVANCE = {
  DAILY: byDays(1),
  WEEKLY: byDays(7),
  BIWEEKLY: byDays(14),
  CUSTOM: byDays(1),
  MONTHLY: (from: Date, interval: number) => {
    const next = new Date(from);
    next.setMonth(from.getMonth() + interval);
    return next;
  },
} satisfies Record<RepeatPattern, RecurrenceAdvance>;

/** A list with no pattern advances by days, as the server's null arm does. */
export function advanceRecurringDate(
  pattern: RepeatPattern | null | undefined,
  interval: number,
  from: Date,
): Date {
  return (pattern ? RECURRENCE_ADVANCE[pattern] : byDays(1))(from, interval);
}

export interface DerivedRecurringList extends DerivedList {
  /** The day the source list next repeats on, as `YYYY-MM-DD`. */
  nextRecurrenceOn: string;
}

interface RollOptions {
  pattern: RepeatPattern | null | undefined;
  /** Absent counts as zero, matching the server's `?? 0`. */
  interval: number | null | undefined;
  /** Already resolved and localized by the caller. */
  name: string;
  /** The new list's currency: its creator's preferred. */
  currency: string;
  now?: Date;
  mintId?: () => string;
}

/**
 * The next occurrence of a recurring list: a copy of it, plus where the
 * recurrence pointer moves to. Mirrors
 * `ShoppingListService.generateNextRecurringList`, except that the server also
 * stamps `lastRecurredAt`, which no client input reaches.
 */
export function nextRecurringList(
  source: CopyableList,
  options: RollOptions,
): DerivedRecurringList {
  const from = options.now ?? new Date();
  return {
    ...listFromTemplate(source, {
      name: options.name,
      currency: options.currency,
      ...(options.mintId && { mintId: options.mintId }),
    }),
    nextRecurrenceOn: toDateKey(
      advanceRecurringDate(options.pattern, options.interval ?? 0, from),
    ),
  };
}
