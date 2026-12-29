import type { Amount, UnitType } from '#domain/measure';
import type { ExpiryKind } from '#domain/expiry';
import { firstNonBlank } from '#domain/firstNonBlank';
import { lastOneOf, PART_LEVELS } from '#domain/partLevels';
import { isSameQuantity } from '#domain/quantityText';
import {
  contentsAtLevel,
  leftAtLevel,
  openOneOf,
  sealed,
  sizeIn,
  type OpenPackage,
} from './openPackage';
import {
  activeInUseOrder,
  type CountedPackages,
  currentStockOf,
  holdsOpenedAlone,
  narrowedTo,
  openPackagePieces,
  packagesIn,
  packagingOf,
  startedIn,
} from './packages';
import type {
  PantryItem,
  PantryItemBatch,
  StackStorage,
  StackUnit,
} from './pantryItem';
import { dateWhileSealed } from './stackExpiry';
import { snapStock } from './stockDisplay';

// How a stack is counted, from what it is recorded to hold, and what a count
// says. A count is absolute, by the API's `packages` and `quantity`.

/** What one amount of a stack is of, where its packages can't be counted. */
export type AmountOf = 'measure' | 'packages' | 'contents' | 'portions';

/** What a stack is counted by, and its record in that. */
export type CountedBy =
  /** Packages or pieces, a part-used one as its part. */
  | {
      readonly by: 'ones';
      readonly held: number;
      readonly open: OpenPackage;
    }
  /** Packages of so many pieces `each`, the open one's counted. */
  | {
      readonly by: 'portions';
      readonly packages: number;
      readonly left: number;
      readonly each: number;
    }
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

type CountedFigures = Pick<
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
  | 'shelfLifeDays'
> &
  StackStorage;

type CountedUnit = Pick<StackUnit, 'type' | 'isContainer'>;

type CountedStack = CountedFigures & { readonly unit: CountedUnit };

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
  return {
    by: 'ones',
    held,
    open: openOneOf(stack, { started, size }) ?? sealed(sizeIn(stack, size)),
  };
}

/** The stock that more of a stack joins; null where it holds none. */
export function joinedStockOf(
  stack: CountedFigures & { readonly unit: CountedUnit | null },
  batches: readonly PantryItemBatch[],
): JoinedStock | null {
  if (stack.heldQuantity <= 0) return null;
  const current = currentStockOf(activeInUseOrder(batches));
  // A stack whose purchases the device lacks is dated by its own row.
  const { expiresOn, expiryKind } = current ?? stack;
  const isOpenedAlone =
    !!current &&
    holdsOpenedAlone(
      {
        openedAt: current.openedAt,
        held: narrowedTo(stack, current).heldQuantity,
      },
      packagingOf(stack.unit),
    );
  // More of an opened can is sealed, so it takes the date that can had.
  return isOpenedAlone
    ? dateWhileSealed(stack, current)
    : { expiresOn, expiryKind };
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
function countAtLevel(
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

/**
 * So many, the last of them a part. One left where it is recorded is as
 * recorded, though what it holds only reads as that part.
 */
export function countOfOnes(
  open: OpenPackage,
  amount: number,
): CountOfPackages {
  const { others, level } = lastOneOf(amount);
  const part = amount - others;
  const isAtLevel =
    isSameQuantity(part, PART_LEVELS[level] ?? 0) ||
    isSameQuantity(part, open.left);
  return isAtLevel
    ? countAtLevel(open, others + 1, level)
    : countOfPieces(amount);
}

/** The packages a stack is recorded to hold; null where it is one amount. */
function recordedPackages(counted: CountedBy): CountOfPackages | null {
  switch (counted.by) {
    case 'ones':
      return countOfOnes(counted.open, counted.held);
    case 'portions':
      return countOfPortions(counted.packages, counted.left, counted.each);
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
