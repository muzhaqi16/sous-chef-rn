import type { Amount, UnitType } from '#domain/measure';
import type { ExpiryKind } from '#domain/expiry';
import { firstNonBlank } from '#domain/firstNonBlank';
import { FULL_LEVEL } from '#domain/partLevels';
import {
  contentsAtLevel,
  isJudgedByEye,
  leftAtLevel,
  openPackageOf,
  type OpenPackage,
} from './openPackage';
import {
  activeInUseOrder,
  type CountedPackages,
  currentStockOf,
  openPackagePieces,
  packagesIn,
  startedIn,
} from './packages';
import type { PantryItem, PantryItemBatch, StackUnit } from './pantryItem';
import { snapStock } from './stockDisplay';

// How a stack is counted, from what it is recorded to hold, and what a count
// says. A count is absolute, by the API's `packages` and `quantity`.

/** What one amount of a stack is of, where its packages can't be counted. */
export type AmountOf = 'measure' | 'packages' | 'contents' | 'portions';

/** What a stack is counted by, and its record in that. */
export type CountedBy =
  /** Packages, the open one judged by eye. */
  | {
      readonly by: 'level';
      readonly packages: number;
      readonly open: OpenPackage;
    }
  /** Packages of so many pieces `each`, the open one's counted. */
  | {
      readonly by: 'portions';
      readonly packages: number;
      readonly left: number;
      readonly each: number;
    }
  /** Pieces, in the stack's own unit. */
  | { readonly by: 'pieces'; readonly pieces: number }
  /** One amount: a weight, or packages more than one of which is part used. */
  | { readonly by: 'amount'; readonly of: AmountOf };

/** The date of the stock that more of the same joins; null where it has none. */
interface JoinedStock {
  readonly expiresOn: string | null;
  readonly expiryKind: ExpiryKind | null;
}

/** What a count of a stack opens on. */
export interface StockRecord {
  readonly counted: CountedBy;
  /** Null where the stack holds nothing to join. */
  readonly joins: JoinedStock | null;
}

type CountedStack = Pick<
  PantryItem,
  | 'quantity'
  | 'heldQuantity'
  | 'fullPackages'
  | 'activeBatchCount'
  | 'displayUnit'
  | 'netWeight'
  | 'netWeightUnit'
  | 'remaining'
  | 'portionUnitId'
  | 'portionsPerTrackingUnit'
  | 'remainingPortions'
  | 'remainingNetWeight'
  | 'expiresOn'
  | 'expiryKind'
> & { readonly unit: Pick<StackUnit, 'type' | 'isContainer'> };

/** The reason the server is given for a count, which asks a person for none. */
export const COUNT_REASON = 'Count';

/** Reasons nobody wrote: a count's own, and the one the server gives a check. */
const FIXED_REASONS: readonly string[] = [COUNT_REASON, 'Stock check'];

/** A note as someone wrote it; null for none, and for a reason nobody wrote. */
export const writtenNote = (note: string | null | undefined): string | null => {
  const written = firstNonBlank(note) ?? null;
  return written && FIXED_REASONS.includes(written) ? null : written;
};

export const isMeasured = (type: UnitType): boolean =>
  type === 'WEIGHT' || type === 'VOLUME';

/** A package nobody opened, as the one a count of an empty stack is judged by. */
const SEALED = { left: 1, level: FULL_LEVEL, others: 0 };

function countedBy(
  stack: CountedStack,
  batches: readonly PantryItemBatch[],
): CountedBy {
  const { heldQuantity: held, fullPackages, unit } = stack;
  if (isMeasured(unit.type)) return { by: 'amount', of: 'measure' };
  const { started, size } = packagesIn(stack, batches);
  const part = snapStock(held - fullPackages);
  const holdsPortions =
    stack.portionUnitId !== null && !!stack.portionsPerTrackingUnit;
  const each = holdsPortions ? openPackagePieces(stack, batches) : null;
  const opened = started - fullPackages;
  // The API fills every package but one, so more part-used ones are one amount,
  // as is an open one that nothing says the size of.
  if (part < 0 || part >= 1 || opened !== (part > 0 ? 1 : 0)) {
    if (holdsPortions) return { by: 'amount', of: 'portions' };
    return { by: 'amount', of: stack.remaining ? 'contents' : 'packages' };
  }
  if (holdsPortions) {
    if (!each) return { by: 'amount', of: 'portions' };
    const left = part > 0 ? snapStock(part * each) : each;
    return { by: 'portions', packages: started, left, each };
  }
  if (!isJudgedByEye(stack)) return { by: 'pieces', pieces: held };
  const sized =
    size !== null && size > 0 && stack.netWeightUnit
      ? { value: size, step: stack.netWeightUnit.step }
      : null;
  return {
    by: 'level',
    packages: started,
    open: openPackageOf({
      holdsPortions: false,
      held,
      fullPackages,
      started,
      size: sized,
    }) ?? { ...SEALED, size: sized },
  };
}

/** The stock that more of a stack joins; null where it holds none. */
export function joinedStockOf(
  stack: Pick<PantryItem, 'heldQuantity' | 'expiresOn' | 'expiryKind'>,
  batches: readonly PantryItemBatch[],
): JoinedStock | null {
  if (stack.heldQuantity <= 0) return null;
  // A stack whose purchases the device lacks is dated by its own row.
  const { expiresOn, expiryKind } =
    currentStockOf(activeInUseOrder(batches)) ?? stack;
  return { expiresOn, expiryKind };
}

/** How a stack is counted, and the stock more of it joins. */
export const stockRecordOf = (
  stack: CountedStack,
  batches: readonly PantryItemBatch[],
): StockRecord => ({
  counted: countedBy(stack, batches),
  joins: joinedStockOf(stack, batches),
});

/** What the open package holds, as a count states it. */
interface OpenStated {
  readonly value: number;
  /** A part of a whole one, its pieces, or its contents in its size's unit. */
  readonly of: 'package' | 'portions' | 'contents';
}

/** A count package by package, the open one as it was stated. */
export interface CountOfPackages extends CountedPackages {
  readonly open: OpenStated;
}

/** What a person counted: packages, or one amount. */
export type StockCount =
  | { readonly packages: CountOfPackages }
  | {
      readonly packages?: never;
      readonly of: AmountOf;
      readonly amount: Amount;
    };

const NONE_OPEN: OpenStated = { value: 0, of: 'package' };

/** `started` packages, one of them holding `part` of a whole one. */
function openAt(
  started: number,
  part: number,
  open: OpenStated,
): CountOfPackages {
  if (started <= 0) return { full: 0, part: 0, open: NONE_OPEN };
  if (part >= 1) return { full: started, part: 0, open: NONE_OPEN };
  if (part <= 0) return { full: started - 1, part: 0, open: NONE_OPEN };
  return { full: started - 1, part, open };
}

/** `started` packages, the open one at `level`. */
export function countAtLevel(
  open: OpenPackage,
  started: number,
  level: number,
): CountOfPackages {
  const contents = contentsAtLevel(open, level);
  if (contents === null || !open.size) {
    const part = leftAtLevel(open, level);
    return openAt(started, part, { value: part, of: 'package' });
  }
  return openAt(started, contents / open.size.value, {
    value: contents,
    of: 'contents',
  });
}

/** `started` packages of `each` pieces, `left` of them in the open one. */
export const countOfPortions = (
  started: number,
  left: number,
  each: number,
): CountOfPackages =>
  openAt(started, left / each, { value: left, of: 'portions' });

/** So many pieces, a part of one stated as the part it is. */
export function countOfPieces(pieces: number): CountOfPackages {
  const full = Math.floor(snapStock(pieces));
  const part = snapStock(pieces - full);
  return { full, part, open: { value: part, of: 'package' } };
}

/** The packages a stack is recorded to hold; null where it is one amount. */
function recordedPackages(counted: CountedBy): CountOfPackages | null {
  switch (counted.by) {
    case 'level':
      return countAtLevel(counted.open, counted.packages, counted.open.level);
    case 'portions':
      return countOfPortions(counted.packages, counted.left, counted.each);
    case 'pieces':
      return countOfPieces(counted.pieces);
    case 'amount':
      return null;
  }
}

/** Whether a package count says what is recorded, so nothing is to be saved. */
export const isAsRecorded = (
  counted: CountedBy,
  { full, part }: CountedPackages,
): boolean => {
  const recorded = recordedPackages(counted);
  return (
    recorded !== null &&
    full === recorded.full &&
    snapStock(part - recorded.part) === 0
  );
};

/** The packages counted beyond the record, an open one among them whole. */
export function packagesBeyond(
  counted: CountedBy,
  count: CountedPackages,
): number {
  const recorded = recordedPackages(counted);
  return recorded === null
    ? 0
    : Math.max(0, startedIn(count) - startedIn(recorded));
}

/**
 * Where stock counted beyond the record came from: it was here, dated as given
 * or with the rest where no date is, or it was just bought.
 */
export type FoundStock =
  | { readonly from: 'here'; readonly expiresOn: string | null }
  | { readonly from: 'bought' };

/** Extra packages that were bought: what was there is counted, they are restocked. */
export interface BoughtBeyond {
  /** Whole packages, or pieces, to restock. */
  readonly bought: number;
  /** What is counted before them; null where the record was right. */
  readonly before: CountOfPackages | null;
  /** What is counted after them: the open one of a stack that held none. */
  readonly after: CountOfPackages | null;
}

/**
 * A count whose extra packages were just bought. A purchase arrives whole, so
 * an open one is of what was there; where nothing was, it is one of those bought.
 */
export function boughtBeyond(
  counted: CountedBy,
  count: CountOfPackages,
): BoughtBeyond {
  const bought = packagesBeyond(counted, count);
  if (startedIn(count) === bought) {
    return { bought, before: null, after: count.part > 0 ? count : null };
  }
  const before = { ...count, full: count.full - bought };
  return {
    bought,
    before: isAsRecorded(counted, before) ? null : before,
    after: null,
  };
}
