import { addDaysToKey } from '#domain/dateKey';
import {
  daysUntilExpiry,
  estimateKindOf,
  isPastDate,
  type StillGoodMove,
} from '#domain/expiry';
import { ItemCondition } from '#graphql/generated/schemaTypes';
import { absentFieldsOf } from '#replica/rowTables';
import type { RowEdit } from '#replica/rowWrites';
import { soonestDated } from './domain/packages';
import { isInFreezer } from './domain/pantryItem';
import {
  PANTRY_ITEM_BATCH_TABLE,
  PANTRY_ITEM_TABLE,
  type PantryItemBatchFields,
  type PantryItemBatchRow,
  type PantryItemFields,
  type PantryItemRow,
} from './pantryRows.generated';
import { storageOf } from './stockRows';

// The dates food takes as it goes into or out of the freezer, as the API states
// them ahead, until its own rows replace them.

export type DateFields =
  | 'expiresOn'
  | 'expiryKind'
  | 'ifFrozenExpiresOn'
  | 'ifFrozenExpiryKind'
  | 'ifThawedDaysLeft'
  | 'ifThawedExpiryKind'
  | 'wasPastDateWhenFrozen'
  | 'willLoseDateIfFrozen'
  | 'willLoseDateIfThawed';

type RowDates = Pick<PantryItemRow, DateFields>;

/** Nothing left to say about the freezer: the date holds wherever it is kept. */
const NO_FREEZER_DATE = {
  ifFrozenExpiresOn: null,
  ifFrozenExpiryKind: null,
  willLoseDateIfFrozen: false,
};
export const NO_THAWED_DATE = {
  ifThawedDaysLeft: null,
  ifThawedExpiryKind: null,
  willLoseDateIfThawed: false,
  wasPastDateWhenFrozen: false,
};
/** Out of the freezer, only the API says how far a Still good may go. */
export const NO_STILL_GOOD = { stillGoodStepDays: null, stillGoodKind: null };

/** No stock past its date: what had expired is good again, as the server re-reads it. */
export const goodAgain = (
  stack: Pick<PantryItemFields, 'condition'>,
): Partial<PantryItemFields> =>
  stack.condition === ItemCondition.Expired
    ? { condition: ItemCondition.Good }
    : {};

/**
 * What freezing would still do to a row whose date a person set: nothing in the
 * freezer already, with the date cleared, or where the freezer's is no later.
 */
export const freezerDateBeside = (
  { ifFrozenExpiresOn }: Pick<RowDates, 'ifFrozenExpiresOn'>,
  expiresOn: string | null,
  isFrozen: boolean,
): Partial<RowDates> =>
  isFrozen ||
  !expiresOn ||
  (ifFrozenExpiresOn !== null && ifFrozenExpiresOn <= expiresOn)
    ? NO_FREEZER_DATE
    : {};

/**
 * A row's dates in the freezer, as the API states them ahead; null where the
 * move leaves its date alone. What it had left is kept for when it thaws.
 */
function datesOnceFrozen(
  row: RowDates,
  today: string | undefined,
): Partial<RowDates> | null {
  const { expiresOn, ifFrozenExpiresOn, ifFrozenExpiryKind } = row;
  if (today && isPastDate(row, today)) {
    return { wasPastDateWhenFrozen: true };
  }
  if (!ifFrozenExpiresOn && !row.willLoseDateIfFrozen) return null;
  const left = expiresOn && today ? daysUntilExpiry(expiresOn, today) : null;
  return {
    expiresOn: ifFrozenExpiresOn,
    expiryKind: ifFrozenExpiryKind,
    ...NO_FREEZER_DATE,
    ifThawedDaysLeft: left,
    ifThawedExpiryKind: left === null ? null : estimateKindOf(left),
    willLoseDateIfThawed: !expiresOn && !!ifFrozenExpiresOn,
  };
}

/** A row's dates out of the freezer, counted from the day it leaves. */
function datesOnceThawed(
  row: RowDates,
  today: string,
): Partial<RowDates> | null {
  const { ifThawedDaysLeft, ifThawedExpiryKind, willLoseDateIfThawed } = row;
  if (ifThawedDaysLeft !== null) {
    return {
      expiresOn: addDaysToKey(today, ifThawedDaysLeft),
      expiryKind: ifThawedExpiryKind,
    };
  }
  return willLoseDateIfThawed ? { expiresOn: null, expiryKind: null } : null;
}

/** What a move into or out of the freezer changes on a package. */
export function packageOnceMoved(
  batch: PantryItemBatchRow,
  isFrozen: boolean,
  today: string | undefined,
): Partial<PantryItemBatchFields> {
  if (isFrozen) {
    const dates = datesOnceFrozen(batch, today);
    return {
      ...dates,
      ...(dates && 'expiresOn' in dates && { isExpiryManual: false }),
    };
  }
  if (!today) return {};
  const dates = datesOnceThawed(batch, today);
  return {
    ...dates,
    ...(dates && { isExpiryManual: false }),
    ...NO_THAWED_DATE,
  };
}

/** What a move into or out of the freezer changes on a stack and its packages. */
interface MovedDates {
  readonly stack: Partial<PantryItemFields>;
  readonly packages: readonly {
    readonly id: string;
    readonly dates: Partial<PantryItemBatchFields>;
  }[];
}

/** Where a Still good moves the dates that have come by `today`. */
export type VouchedMove = Pick<StillGoodMove, 'expiresOn' | 'expiryKind'> & {
  readonly today: string;
};

/**
 * The dates `stack` and its `active` packages take once vouched for: each due
 * package's moves on, and the stack keeps the soonest.
 */
export function datesOnceVouched(
  stack: Pick<PantryItemFields, 'condition'>,
  active: readonly PantryItemBatchFields[],
  { today, expiresOn, expiryKind }: VouchedMove,
): MovedDates {
  const dates = {
    expiresOn,
    expiryKind,
    isExpiryManual: false,
    wasPastDateWhenFrozen: false,
  };
  const isDue = (batch: PantryItemBatchFields) =>
    !!batch.expiresOn && batch.expiresOn <= today;
  const soonest =
    soonestDated(
      active.map(batch => (isDue(batch) ? { ...batch, ...dates } : batch)),
    ) ?? dates;
  return {
    packages: active.filter(isDue).map(({ id }) => ({ id, dates })),
    stack: {
      expiresOn: soonest.expiresOn,
      expiryKind: soonest.expiryKind,
      earliestBatchExpiresOn: soonest.expiresOn,
      wasPastDateWhenFrozen: false,
      ...goodAgain(stack),
    },
  };
}

function stackOnceFrozen(
  stack: PantryItemFields,
  today: string | undefined,
): Partial<PantryItemFields> {
  const dates = datesOnceFrozen(stack, today);
  if (!dates) return {};
  return {
    ...dates,
    ...('expiresOn' in dates && {
      ...(stack.earliestBatchExpiresOn !== null && {
        earliestBatchExpiresOn: dates.expiresOn,
      }),
      ...goodAgain(stack),
    }),
  };
}

function stackOnceThawed(
  stack: PantryItemFields,
  thawed: readonly PantryItemBatchRow[],
  today: string,
): Partial<PantryItemFields> {
  const soonest = soonestDated(thawed);
  // The stack's own null says to read its packages.
  const dates =
    thawed.length > 0
      ? {
          expiresOn: soonest?.expiresOn ?? null,
          expiryKind: soonest?.expiryKind ?? null,
          earliestBatchExpiresOn: soonest?.expiresOn ?? null,
        }
      : datesOnceThawed(stack, today);
  return {
    ...dates,
    ...NO_THAWED_DATE,
    ...NO_STILL_GOOD,
    ...(dates &&
      (!dates.expiresOn || dates.expiresOn >= today) &&
      goodAgain(stack)),
  };
}

/**
 * The dates `stack` and its `active` packages take once kept as `now` says;
 * null where that moves it neither into nor out of the freezer, or where the
 * device lacks the item that says how it is kept.
 */
export function datesOnceMoved(
  stack: PantryItemFields,
  now: Parameters<typeof storageOf>[0],
  active: readonly PantryItemBatchRow[],
  today: string | undefined,
): MovedDates | null {
  if (absentFieldsOf(stack).has('item')) return null;
  const isFrozen = isInFreezer(storageOf(now));
  if (isInFreezer(storageOf(stack)) === isFrozen) return null;
  if (!isFrozen && !today) return null;
  const packages = active.map(batch => ({
    id: batch.id,
    dates: packageOnceMoved(batch, isFrozen, today),
  }));
  return {
    packages,
    stack:
      isFrozen || !today
        ? stackOnceFrozen(stack, today)
        : stackOnceThawed(
            stack,
            active.map((batch, at) => ({ ...batch, ...packages[at]?.dates })),
            today,
          ),
  };
}

/** Shows a move's dates on the rows of stack `id`. */
export function showMovedDates(
  edit: Pick<RowEdit, 'patch'>,
  id: string,
  { stack, packages }: MovedDates,
): void {
  edit.patch(PANTRY_ITEM_TABLE, id, stack);
  for (const { id: packageId, dates } of packages) {
    edit.patch(PANTRY_ITEM_BATCH_TABLE, packageId, dates);
  }
}
