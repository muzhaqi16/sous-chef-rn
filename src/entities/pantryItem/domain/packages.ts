import { compareExpiry, type ExpiryKind } from '#domain/expiry';
import type { Money } from '#domain/money';
import type { PantryItem, PantryItemBatch } from './pantryItem';
import { packagesStarted, snapStock } from './stockDisplay';

// A stack's packages, one per purchase, by the API's rules: the order a use
// draws them in, and what the stack shows of them all.

/** What says when stock is drawn. */
type Drawn = Pick<
  PantryItemBatch,
  'id' | 'isOpened' | 'expiresOn' | 'createdAt'
>;

const byText = (a: string, b: string): number => (a === b ? 0 : a < b ? -1 : 1);

/** An opened package first, then the soonest to expire (undated last), then the oldest. */
export const byDrawOrder = (a: Drawn, b: Drawn): number =>
  Number(b.isOpened) - Number(a.isOpened) ||
  compareExpiry(a.expiresOn, b.expiresOn) ||
  byText(a.createdAt, b.createdAt) ||
  byText(a.id, b.id);

type Listed = Drawn & Pick<PantryItemBatch, 'status' | 'batchNumber'>;

const isActive = (batch: Pick<Listed, 'status'>) => batch.status === 'ACTIVE';

/**
 * The order a stack's packages are listed in: the ones in use as they are
 * drawn; used-up and thrown-out ones after, oldest first.
 */
export const byUseOrder = (a: Listed, b: Listed): number => {
  if (isActive(a) !== isActive(b)) return isActive(a) ? -1 : 1;
  return isActive(a) ? byDrawOrder(a, b) : a.batchNumber - b.batchNumber;
};

/** The packages still in use, in the order they are used. */
export const activeInUseOrder = <T extends Listed>(
  batches: readonly T[],
): T[] => batches.filter(isActive).sort(byUseOrder);

/** A package in use, its amounts per one of the stack's own unit. */
export interface StockPackage extends Drawn {
  /** What it holds, in the stack's own unit: half a jar is 0.5. */
  readonly held: number;
  readonly expiryKind: ExpiryKind | null;
  /** What one of it weighs, in the stack's package unit; null unweighed. */
  readonly size: number | null;
  /** What one of it divides into; null undivided. */
  readonly portions: number | null;
  /** What one of it cost; null unpriced. */
  readonly unitCost: Money | null;
}

/**
 * What a package holds, in its stack's own unit: half a jar is 0.5. A weighed
 * one holds the part its weight says, any other what the caller counts it as.
 */
export const packageHeld = ({
  size,
  remaining,
  otherwise,
}: {
  size: number | null | undefined;
  remaining: number | null | undefined;
  otherwise: number;
}): number =>
  size && size > 0 && typeof remaining === 'number'
    ? remaining / size
    : otherwise;

/** A stack's figures of what it holds, which a purchase has of its own. */
type StackHolding = Pick<
  PantryItem,
  | 'quantity'
  | 'heldQuantity'
  | 'fullPackages'
  | 'netWeight'
  | 'remainingNetWeight'
  | 'portionsPerTrackingUnit'
  | 'remainingPortions'
  | 'activeBatchCount'
>;

/**
 * The stack narrowed to one of its purchases: what that one holds, by its own
 * package size where it states one, as a use or a waste from it alone reads it.
 */
export function narrowedTo<Stack extends StackHolding>(
  stack: Stack,
  {
    quantity,
    netWeight,
    remainingNetWeight,
  }: Pick<PantryItemBatch, 'quantity' | 'netWeight' | 'remainingNetWeight'>,
): Stack {
  const size = netWeight ?? stack.netWeight;
  const held = snapStock(
    packageHeld({ size, remaining: remainingNetWeight, otherwise: quantity }),
  );
  return {
    ...stack,
    quantity,
    heldQuantity: held,
    fullPackages: Math.floor(held),
    netWeight: size,
    remainingNetWeight,
    activeBatchCount: 1,
    remainingPortions:
      stack.remainingPortions !== null && stack.portionsPerTrackingUnit !== null
        ? snapStock(held * stack.portionsPerTrackingUnit)
        : null,
  };
}

/** What one package holds, and the unit that is in. */
interface Weighed {
  readonly netWeight: number | null;
  readonly netWeightUnit: { readonly id: string } | null;
}

/** A stack's packages, as its purchases say. */
export interface PackagesHeld {
  /** How many there are, a part-used one counted whole. */
  readonly started: number;
  /** What each of them holds; null where they differ, or say nothing. */
  readonly size: number | null;
}

/**
 * The packages a stack holds. Its count alone adds two halves up to one, so its
 * purchases say how many, wherever the device holds them as the stack counts
 * them. Its size is its default: it is each one's only where each says so.
 */
export function packagesIn(
  stack: Pick<PantryItem, 'quantity' | 'activeBatchCount'> & Weighed,
  batches: readonly (Pick<PantryItemBatch, 'quantity' | 'status'> & Weighed)[],
): PackagesHeld {
  const active = batches.filter(isActive);
  const total = active.reduce((sum, { quantity }) => sum + quantity, 0);
  const areOneSize =
    stack.activeBatchCount <= 1 ||
    (active.length === stack.activeBatchCount &&
      active.every(
        ({ netWeight, netWeightUnit }) =>
          netWeight === stack.netWeight &&
          netWeightUnit?.id === stack.netWeightUnit?.id,
      ));
  return {
    started:
      snapStock(total) === snapStock(stack.quantity)
        ? active.reduce(
            (sum, { quantity }) => sum + packagesStarted(quantity),
            0,
          )
        : packagesStarted(stack.quantity),
    size: areOneSize ? stack.netWeight : null,
  };
}

/** What a change leaves a package holding, in the stack's own unit. */
export interface PackageLeft {
  readonly id: string;
  readonly held: number;
}

/**
 * The packages a draw of `amount` changes, in draw order. The amount is in the
 * stack's own unit, or in one `per` says each package holds so much of: 250 g
 * takes half of a 500 g bag and a quarter of a 1 kg one.
 */
export function drawFrom<T extends Drawn & PackageLeft>(
  packages: readonly T[],
  amount: number,
  per: (pack: T) => number = () => 1,
): PackageLeft[] {
  const left: PackageLeft[] = [];
  let wanted = snapStock(amount);
  for (const pack of [...packages].sort(byDrawOrder)) {
    const each = per(pack);
    const holds = snapStock(pack.held * each);
    if (wanted <= 0) break;
    if (holds <= 0) continue;
    const taken = Math.min(wanted, holds);
    wanted = snapStock(wanted - taken);
    // Unrounded, so a third of a package still weighs a third.
    left.push({
      id: pack.id,
      held: taken === holds ? 0 : pack.held - taken / each,
    });
  }
  return left;
}

/** What a recount does: the packages it changes, and the stock it found. */
export interface Recount {
  readonly left: readonly PackageLeft[];
  /** Stock none of them has room for, in the unit counted in. */
  readonly found: number;
}

/**
 * The packages once the stack is counted to hold `counted`, as the API corrects
 * them: less is drawn as a use draws it. Of more, the whole packages are ones
 * nobody held, and the part fills the part-used ones up to whole where the
 * stack counts packages (`refills`). What `per` weighs fills them all.
 */
export function recountTo<T extends Drawn & PackageLeft>(
  packages: readonly T[],
  counted: number,
  { refills, per }: { refills: boolean; per?: (pack: T) => number },
): Recount {
  const each = per ?? (() => 1);
  const held = snapStock(
    packages.reduce((sum, pack) => sum + pack.held * each(pack), 0),
  );
  if (counted < held) {
    return { left: drawFrom(packages, held - counted, each), found: 0 };
  }
  const more = snapStock(counted - held);
  const whole = per ? 0 : Math.floor(more);
  let part = snapStock(more - whole);
  const left: PackageLeft[] = [];
  for (const pack of refills ? [...packages].sort(byDrawOrder) : []) {
    const full = packagesStarted(pack.held);
    const room = snapStock((full - pack.held) * each(pack));
    if (part <= 0) break;
    if (room <= 0) continue;
    const put = Math.min(part, room);
    part = snapStock(part - put);
    left.push({
      id: pack.id,
      held: put === room ? full : pack.held + put / each(pack),
    });
  }
  return { left, found: snapStock(whole + part) };
}

/** What a stack's packages add up to. */
export interface PackagedStock {
  /** In the stack's own unit, a part-used package as its part. */
  readonly held: number;
  /** As the stack counts: a part-used weighed package is one, unless portioned. */
  readonly quantity: number;
  readonly fullPackages: number;
  /** What they weigh together; null when one of them is unweighed. */
  readonly remaining: number | null;
  readonly remainingPortions: number | null;
  readonly expiresOn: string | null;
  readonly expiryKind: ExpiryKind | null;
  /** What the priced ones are worth; null when none is, or they mix currencies. */
  readonly value: Money | null;
}

/** A package as its stack counts it: a weighed one whole, portions exactly. */
export const countOf = ({
  held,
  size,
  portions,
}: Pick<StockPackage, 'held' | 'size' | 'portions'>): number =>
  size !== null && portions === null ? packagesStarted(held) : snapStock(held);

/** The surest kind among packages of one date: a label before a guess. */
const KIND_ORDER = {
  LABEL: 0,
  PERISHABLE_ESTIMATE: 1,
  LONG_LIFE_ESTIMATE: 2,
} satisfies Record<ExpiryKind, number>;

const kindRank = (kind: ExpiryKind | null): number =>
  kind ? KIND_ORDER[kind] : KIND_ORDER.LONG_LIFE_ESTIMATE;

/**
 * The package a stack takes its date from: the soonest, of the surest kind
 * where some share a date. Undefined when none is dated.
 */
export const soonestDated = <
  T extends Pick<StockPackage, 'expiresOn' | 'expiryKind'>,
>(
  packages: readonly T[],
): T | undefined =>
  packages
    .filter(pack => pack.expiresOn !== null)
    .sort(
      (a, b) =>
        compareExpiry(a.expiresOn, b.expiresOn) ||
        kindRank(a.expiryKind) - kindRank(b.expiryKind),
    )[0];

/** Their sum, or null when one of them has no figure. */
const sumOf = (figures: readonly (number | null)[]): number | null => {
  let sum = 0;
  for (const figure of figures) {
    if (figure === null) return null;
    sum += figure;
  }
  return snapStock(sum);
};

function valueOf(packages: readonly StockPackage[]): Money | null {
  const priced = packages.flatMap(({ held, unitCost }) =>
    unitCost ? [{ held, unitCost }] : [],
  );
  const currencyCode = priced[0]?.unitCost.currencyCode;
  if (
    currencyCode === undefined ||
    priced.some(({ unitCost }) => unitCost.currencyCode !== currencyCode)
  ) {
    return null;
  }
  return {
    amount: priced.reduce(
      (sum, { held, unitCost }) => sum + held * unitCost.amount,
      0,
    ),
    currencyCode,
  };
}

/** The stack its packages make: what it holds, its earliest date and its worth. */
export function stackOf(packages: readonly StockPackage[]): PackagedStock {
  const earliest = soonestDated(packages);
  const total = (figure: (pack: StockPackage) => number) =>
    snapStock(packages.reduce((sum, pack) => sum + figure(pack), 0));
  return {
    held: total(({ held }) => held),
    quantity: total(countOf),
    fullPackages: total(({ held }) => Math.floor(snapStock(held))),
    remaining: sumOf(
      packages.map(({ held, size }) => (size === null ? null : held * size)),
    ),
    remainingPortions: sumOf(
      packages.map(({ held, portions }) =>
        portions === null ? null : held * portions,
      ),
    ),
    expiresOn: earliest?.expiresOn ?? null,
    expiryKind: earliest?.expiryKind ?? null,
    value: valueOf(packages),
  };
}
