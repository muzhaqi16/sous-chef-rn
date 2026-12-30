import {
  currentReading,
  type Amount,
  type MeasureReadingShape,
  type ReadingSystem,
} from '#domain/measure';
import { SAME_QUANTITY_TOLERANCE } from '#domain/quantityText';
import type { PantryItemBatch, StackWithUnit } from './pantryItem';
import { isPackaged } from './openPackage';
import {
  boughtBeyond,
  countOfOnes,
  countOfPortions,
  packagesBeyond,
  stockRecordOf,
  type AmountOf,
  type CountedBy,
  type CountOfPackages,
  type FoundStock,
  type StockCount,
  type StockRecord,
} from './stockCount';
import {
  countFactorOver,
  inCountedUnit,
  leftAsRead,
  shownStock,
  snapStock,
} from './stockDisplay';

// A count as a person gives it: what it opens on, in the units the stack reads
// in, and what the parts they changed say.

/** The unit a figure of a count is in, as it reads. */
export interface CountUnit {
  readonly id: string;
  readonly name?: string;
  readonly symbol: string;
  readonly isDisplayedAsFraction?: boolean | null;
}

/** What a count of a stack opens on. */
export interface CountOpening extends StockRecord {
  /** What is recorded, in `unit`: its packages, its pieces or the one amount. */
  readonly recorded: number;
  readonly unit: CountUnit;
  /** How many of the stack's own unit one of `unit` is: 12 for a dozen. */
  readonly factor: number;
  /** What the open package holds is stated in; null where it has no size. */
  readonly insideUnit: CountUnit | null;
  /** The stack's own unit, which what is beyond the record reads in. */
  readonly ownUnit: CountUnit;
  /** It is held in packages, which empty; false for pieces and loose stock. */
  readonly isPackaged: boolean;
  /**
   * How much of `unit` one is, of a food only counted whole, or 1 for the
   * pieces of an open package of it. Null where a part of one is an amount.
   */
  readonly wholeOne: number | null;
}

/** What a person changed of a count; each null while it is as recorded. */
export interface CountEntry {
  /** How many, or the one amount, in the opening's unit. */
  readonly amount: number | null;
  /** The pieces left in the open package. */
  readonly left: number | null;
}

/** Which way a count moves the stock. */
export type CountWent = 'up' | 'down' | 'nowhere';

/** What a count says of a stack. */
export interface CountEntered {
  readonly count: StockCount;
  readonly went: CountWent;
  /** Nothing is left. */
  readonly isNone: boolean;
  /** What is beyond the record; null where nothing is. */
  readonly beyond: {
    readonly quantity: number;
    readonly unit: CountUnit;
  } | null;
  /** Whether where that came from can be said: one amount of packages can't. */
  readonly takesSource: boolean;
}

type Figure = Pick<CountOpening, 'recorded' | 'unit'>;

const inReading = (
  reading: (MeasureReadingShape & { unitId: string }) | null,
): Figure | null =>
  reading && {
    recorded: reading.value,
    unit: { ...reading, id: reading.unitId },
  };

/** The one amount a stack is recorded at, as its row reads it. */
function recordedAmount(
  stack: StackWithUnit,
  of: AmountOf,
  system: ReadingSystem,
): Figure {
  const own = { recorded: stack.heldQuantity, unit: stack.unit };
  switch (of) {
    case 'measure': {
      const { quantity: value, unitId } = stack.displayAmount;
      const read = currentReading(stack.amountLeft, { value, unitId }, system);
      return inReading(read) ?? own;
    }
    case 'contents': {
      const { remainingNetWeight: value, netWeightUnit: unit } = stack;
      if (value === null || !unit) return own;
      const stored = { value, unitId: unit.id };
      return (
        inReading(currentReading(stack.remaining, stored, system)) ?? {
          recorded: value,
          unit,
        }
      );
    }
    case 'portions': {
      const { portionUnit, remainingPortions } = stack;
      return portionUnit && remainingPortions !== null
        ? { recorded: remainingPortions, unit: portionUnit }
        : own;
    }
    case 'packages':
      return own;
  }
}

function recordedIn(
  stack: StackWithUnit,
  counted: CountedBy,
  system: ReadingSystem,
): Figure & Pick<CountOpening, 'factor' | 'insideUnit'> {
  const { unit } = stack;
  switch (counted.by) {
    case 'ones': {
      const shown = shownStock(counted.held, unit, stack.displayUnit);
      const factor =
        stack.displayUnit && shown.unit === stack.displayUnit
          ? countFactorOver(stack.displayUnit, unit.id)
          : null;
      return {
        recorded: factor ? shown.quantity : leftAsRead(counted.held, 'COUNT'),
        unit: shown.unit,
        factor: factor ?? 1,
        insideUnit: counted.open.size && stack.netWeightUnit,
      };
    }
    case 'portions':
      return {
        recorded: counted.packages,
        unit,
        factor: 1,
        insideUnit: stack.portionUnit,
      };
    case 'amount':
      return {
        ...recordedAmount(stack, counted.of, system),
        factor: 1,
        insideUnit: null,
      };
  }
}

/** {@link CountOpening.wholeOne}; how many a weight comes to is the server's to judge. */
function wholeOneOf(
  { wholeOnlyUnitId }: StackWithUnit,
  counted: CountedBy,
  factor: number,
): number | null {
  const isWeighed =
    counted.by === 'amount' &&
    (counted.of === 'measure' || counted.of === 'contents');
  return wholeOnlyUnitId === null || isWeighed ? null : 1 / factor;
}

/** What a count of a stack opens on, in `system`. */
export function countOpeningOf(
  stack: StackWithUnit,
  batches: readonly PantryItemBatch[],
  system: ReadingSystem,
): CountOpening {
  const record = stockRecordOf(stack, batches);
  const recorded = recordedIn(stack, record.counted, system);
  return {
    ...record,
    ...recorded,
    ownUnit: stack.unit,
    isPackaged: isPackaged(stack),
    wholeOne: wholeOneOf(stack, record.counted, recorded.factor),
  };
}

const wentBy = (change: number, slack = 0): CountWent => {
  if (Math.abs(change) <= slack) return 'nowhere';
  return change > 0 ? 'up' : 'down';
};

function packagesEntered(
  counted: Exclude<CountedBy, { by: 'amount' }>,
  amount: number,
  left: number | null,
): CountOfPackages {
  return counted.by === 'ones'
    ? countOfOnes(counted.open, amount)
    : countOfPortions(amount, left ?? counted.left, counted.each);
}

const heldIn = ({ full, part }: CountOfPackages): number => full + part;

/** What a count says once what was changed of it is read over its opening. */
export function countEntered(
  { counted, recorded, unit, factor, ownUnit }: CountOpening,
  entry: CountEntry,
): CountEntered {
  const amount = entry.amount ?? recorded;
  if (counted.by === 'amount') {
    const change = snapStock(amount - recorded);
    const went = wentBy(change, SAME_QUANTITY_TOLERANCE);
    return {
      count: {
        of: counted.of,
        amount: { quantity: amount, unitId: unit.id },
      },
      went,
      isNone: amount <= 0,
      beyond: went === 'up' ? { quantity: change, unit } : null,
      takesSource: counted.of === 'measure',
    };
  }
  const own = inCountedUnit(amount, factor);
  const packages = packagesEntered(counted, own, entry.left);
  const asRecorded = packagesEntered(
    counted,
    inCountedUnit(recorded, factor),
    null,
  );
  const beyond = packagesBeyond(counted, packages);
  return {
    count: { packages },
    went: wentBy(snapStock(heldIn(packages) - heldIn(asRecorded))),
    isNone: heldIn(packages) <= 0,
    beyond: beyond > 0 ? { quantity: beyond, unit: ownUnit } : null,
    takesSource: true,
  };
}

/** What a count comes to, in the unit the stack reads it in. */
export function countedAmount(
  { counted, unit, factor, insideUnit, ownUnit }: CountOpening,
  { count }: Pick<CountEntered, 'count'>,
): { readonly quantity: number; readonly unit: CountUnit } {
  if (!count.packages) return { quantity: count.amount.quantity, unit };
  const { full, part, open } = count.packages;
  if (factor !== 1) {
    return { quantity: snapStock((full + part) / factor), unit };
  }
  const each =
    open.of === 'portions' && counted.by === 'portions'
      ? counted.each
      : open.of === 'contents' && counted.by === 'ones'
      ? counted.open.size?.value
      : undefined;
  return part > 0 && each !== undefined && insideUnit
    ? { quantity: snapStock(full * each + open.value), unit: insideUnit }
    : { quantity: snapStock(full + part), unit: ownUnit };
}

/** What is recorded of a count, in this order. */
export interface CountRecorded {
  /** The count, extra stock in it dated; null where the record stands. */
  readonly counted: {
    readonly count: StockCount;
    readonly expiresOn: string | null;
  } | null;
  /** Extra stock that was bought, and the count its open package needs after. */
  readonly bought: {
    readonly amount: Amount;
    readonly after: StockCount | null;
  } | null;
}

/** What a count records, extra stock in it going where `found` says. */
export function recordedAs(
  { counted }: Pick<CountOpening, 'counted'>,
  { count, went, beyond, takesSource }: CountEntered,
  found: FoundStock,
): CountRecorded {
  if (went === 'nowhere') return { counted: null, bought: null };
  if (!beyond || !takesSource) {
    return { counted: { count, expiresOn: null }, bought: null };
  }
  if (found.from === 'here') {
    return { counted: { count, expiresOn: found.expiresOn }, bought: null };
  }
  const amount = { quantity: beyond.quantity, unitId: beyond.unit.id };
  if (!count.packages) {
    return { counted: null, bought: { amount, after: null } };
  }
  const { before, after } = boughtBeyond(counted, count.packages);
  return {
    counted: before && { count: { packages: before }, expiresOn: null },
    bought: { amount, after: after && { packages: after } },
  };
}
