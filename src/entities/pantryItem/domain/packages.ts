import { compareExpiry, type ExpiryKind } from '#domain/expiry';
import type { UnitType } from '#domain/measure';
import type { Money } from '#domain/money';
import { isSameQuantity } from '#domain/quantityText';
import type { PantryItem, PantryItemBatch } from './pantryItem';
import { packagesStarted, settledStock, snapStock } from './stockDisplay';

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

/** Whether what is held of a purchase counted in packages is part of one. */
export const isPartUsed = (held: number): boolean =>
  !Number.isInteger(snapStock(held));

/** What says how a stack's packages open: its unit counts them, and holds food in one. */
export interface Packaging {
  readonly isCounted: boolean;
  /** A can or a bag, where a piece may be a pack or a slice of one. */
  readonly isContainer: boolean;
}

export const packagingOf = (
  unit:
    | { readonly type: UnitType; readonly isContainer: boolean }
    | null
    | undefined,
): Packaging => ({
  isCounted: unit?.type === 'COUNT',
  isContainer: unit?.isContainer ?? false,
});

/** Who opens a package: a use that leaves one part-used, or a person saying so. */
export type Opening =
  | { readonly by: 'use' }
  /** `opened` is how much, where the person says. */
  | { readonly by: 'hand'; readonly opened: number | null };

/**
 * How many of the `held` packages an opening leaves sealed; null when it opens
 * none. Food in a measuring unit opens whole, as nothing says where a package
 * ends; a person who says no amount opened one container, the part-used first.
 */
export function leftSealedBy(
  opening: Opening,
  held: number,
  { isCounted, isContainer }: Packaging,
): number | null {
  if (opening.by === 'use') {
    if (!isCounted) return 0;
    return isPartUsed(held) ? Math.floor(held) : null;
  }
  if (opening.opened !== null) {
    return Math.max(0, snapStock(held - opening.opened));
  }
  return isContainer ? Math.max(0, packagesStarted(held) - 1) : 0;
}

/**
 * Whether a purchase's count and weight name as many packages. Where they
 * don't, nobody can say which are sealed, so it opens whole.
 */
export const isCountedAsWeighed = ({
  quantity,
  held,
  remainingNetWeight,
}: {
  quantity: number;
  held: number;
  remainingNetWeight: number | null;
}): boolean =>
  remainingNetWeight === null || packagesStarted(held) === snapStock(quantity);

/** Whether a count finds the one part-used package a use opened to be full. */
export const isFoundFull = (was: number, held: number): boolean =>
  isPartUsed(was) && snapStock(was) < 1 && snapStock(held) === 1;

/**
 * Whether a purchase holds only what was opened of it, so no sealed package has
 * a place in it. Pieces a person opened are one pack, and take more of it.
 */
export const holdsOpenedAlone = (
  { openedAt, held }: { openedAt: string | null; held: number },
  { isCounted, isContainer }: Packaging,
): boolean =>
  openedAt !== null && isCounted && (isContainer || isPartUsed(held));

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

/** The one package the stock is in; null when it is in none or several. */
export const solePackage = <T extends Listed>(
  batches: readonly T[],
): T | null => {
  const [first = null, ...others] = activeInUseOrder(batches);
  return others.length === 0 ? first : null;
};

/** Whether a package's size can be stated: it has one, or is counted. */
export const takesASize = (
  { netWeight }: { netWeight: number | null },
  unitType: UnitType | undefined,
): boolean => netWeight !== null || unitType === 'COUNT';

/** A package in use, its amounts per one of the stack's own unit. */
export interface StockPackage extends Drawn {
  /** What it holds, in the stack's own unit: half a jar is 0.5. */
  readonly held: number;
  /** When it was opened; null while sealed, or part used with no day known. */
  readonly openedAt: string | null;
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
    portionsPerTrackingUnit,
  }: Pick<
    PantryItemBatch,
    'quantity' | 'netWeight' | 'remainingNetWeight' | 'portionsPerTrackingUnit'
  >,
): Stack {
  const size = netWeight ?? stack.netWeight;
  const portions = portionsPerTrackingUnit ?? stack.portionsPerTrackingUnit;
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
    portionsPerTrackingUnit: portions,
    remainingPortions:
      stack.remainingPortions !== null && portions !== null
        ? snapStock(held * portions)
        : null,
  };
}

/**
 * How many pieces of a purchase may have been opened, where only the person
 * knows: several of them, with nothing around each. Null where none is asked.
 */
export function piecesToOpen(
  stack: StackHolding & Pick<PantryItem, 'unit'>,
  batch: Parameters<typeof narrowedTo>[1],
): number | null {
  const { isCounted, isContainer } = packagingOf(stack.unit);
  const { heldQuantity: held } = narrowedTo(stack, batch);
  const started = packagesStarted(held);
  const isAsked =
    isCounted &&
    !isContainer &&
    started > 1 &&
    isCountedAsWeighed({ ...batch, held });
  return isAsked ? started : null;
}

/** What is open of `held` once `pieces` of it are, the part-used one among them. */
export const openedAmount = (held: number, pieces: number): number =>
  snapStock(held - packagesStarted(held) + pieces);

type HeldPurchase = Drawn &
  Pick<
    PantryItemBatch,
    | 'status'
    | 'openedAt'
    | 'expiryKind'
    | 'quantity'
    | 'netWeight'
    | 'remainingNetWeight'
    | 'portionsPerTrackingUnit'
  >;

const agree = (one: number | null, other: number | null): boolean =>
  one === null || other === null || isSameQuantity(one, other);

/**
 * A stack as its purchases, each in packages of its own size. Null where they
 * do not add up to what it holds, as after a change the server has yet to place.
 */
export function purchasesOf(
  stack: StackHolding,
  batches: readonly HeldPurchase[],
): StockPackage[] | null {
  const packages = batches.filter(isActive).flatMap(batch => {
    const part = narrowedTo(stack, batch);
    return part.heldQuantity > 0
      ? {
          id: batch.id,
          isOpened: batch.isOpened,
          openedAt: batch.openedAt,
          expiresOn: batch.expiresOn,
          expiryKind: batch.expiryKind,
          createdAt: batch.createdAt,
          held: part.heldQuantity,
          size: part.netWeight,
          portions: part.portionsPerTrackingUnit,
          unitCost: null,
        }
      : [];
  });
  const { held, remaining, remainingPortions } = stackOf(packages);
  return agree(held, stack.heldQuantity) &&
    agree(remaining, stack.remainingNetWeight) &&
    agree(remainingPortions, stack.remainingPortions)
    ? packages
    : null;
}

type Divided = Pick<
  StackHolding,
  'heldQuantity' | 'portionsPerTrackingUnit' | 'remainingPortions'
>;

/** Whether every package of a stack holds as many pieces as its default says. */
export const holdsAlike = ({
  heldQuantity,
  portionsPerTrackingUnit: each,
  remainingPortions,
}: Divided): boolean =>
  each === null || agree(heldQuantity * each, remainingPortions);

/**
 * How many pieces the open package holds when full, else the one a use opens
 * next. Null where the packages differ and nothing says which that is.
 */
export function openPackagePieces(
  stack: StackHolding,
  batches: readonly HeldPurchase[],
): number | null {
  const own = stack.portionsPerTrackingUnit;
  const purchases = purchasesOf(stack, batches);
  if (!purchases) return holdsAlike(stack) ? own : null;
  const inOrder = [...purchases].sort(byDrawOrder);
  const open =
    inOrder.find(({ held }) => !Number.isInteger(held)) ?? inOrder[0];
  return open?.portions ?? own;
}

/** What a stack holds: how many packages, and what is inside them all. */
export interface StockInside {
  readonly held: number;
  readonly pieces: number | null;
  readonly weight: number | null;
}

/** What one package that arrives holds, where not what the stack's own do. */
export interface PackageInside {
  readonly pieces: number | null;
  readonly weight: number | null;
}

/** `share` of all a stack holds, as if its packages were alike. */
const evenShare = (
  { heldQuantity, remainingPortions, remainingNetWeight }: StackHolding,
  share: number,
): StockInside => ({
  held: snapStock(heldQuantity * share),
  pieces:
    remainingPortions === null ? null : snapStock(remainingPortions * share),
  weight:
    remainingNetWeight === null ? null : snapStock(remainingNetWeight * share),
});

/** What the purchases hold between them, once `left` says what a draw left. */
function insideOnceDrawn(
  purchases: readonly StockPackage[],
  left: readonly PackageLeft[],
  otherwise: StockInside,
): StockInside {
  const changed = new Map(left.map(pack => [pack.id, pack.held]));
  const { held, remainingPortions, remaining } = stackOf(
    purchases.map(pack => ({
      ...pack,
      held: changed.get(pack.id) ?? pack.held,
    })),
  );
  return {
    held,
    pieces: remainingPortions ?? otherwise.pieces,
    weight: remaining ?? otherwise.weight,
  };
}

/** How much one of a purchase's packages holds, in what all of them state. */
function insideEach(
  purchases: readonly StockPackage[],
): (pack: StockPackage) => number {
  if (purchases.every(({ size }) => size !== null)) {
    return ({ size }) => size ?? 0;
  }
  return purchases.every(({ portions }) => portions !== null)
    ? ({ portions }) => portions ?? 0
    : () => 1;
}

/**
 * What a stack holds once only `share` of what is inside it is left, the rest
 * drawn from each purchase in turn at its own size.
 */
export function insideAtShare(
  stack: StackHolding,
  share: number,
  purchases: readonly StockPackage[] | null,
): StockInside {
  const evenly = evenShare(stack, share);
  if (!purchases || share < 0) return evenly;
  const each = insideEach(purchases);
  const inside = purchases.reduce(
    (sum, pack) => sum + pack.held * each(pack),
    0,
  );
  return insideOnceDrawn(
    purchases,
    drawFrom(purchases, inside * (1 - share), each),
    evenly,
  );
}

/** Whether every purchase's packages hold what the stack's default says. */
export function areOneSize(
  stack: StackHolding,
  purchases: readonly StockPackage[] | null,
): boolean {
  const { heldQuantity, netWeight, remainingNetWeight } = stack;
  return purchases
    ? purchases.every(
        ({ size, portions }) =>
          size === netWeight && portions === stack.portionsPerTrackingUnit,
      )
    : holdsAlike(stack) &&
        (netWeight === null ||
          agree(heldQuantity * netWeight, remainingNetWeight));
}

/**
 * What a stack holds once `drawn` of its unit go, each purchase drawn in turn
 * at its own size; a negative draw arrives in packages of `each`.
 */
export function insideAfter(
  stack: StackHolding,
  drawn: number,
  purchases: readonly StockPackage[] | null,
  each?: PackageInside | null,
): StockInside {
  const { heldQuantity, remainingPortions, remainingNetWeight } = stack;
  const held = settledStock(heldQuantity - drawn);
  if (drawn <= 0) {
    const withMore = (inside: number | null, one: number | null) =>
      inside === null || !one ? null : inside - drawn * one;
    return {
      held,
      pieces: withMore(
        remainingPortions,
        each?.pieces ?? stack.portionsPerTrackingUnit,
      ),
      weight: withMore(remainingNetWeight, each?.weight ?? stack.netWeight),
    };
  }
  const evenly = {
    ...evenShare(stack, heldQuantity > 0 ? held / heldQuantity : 0),
    held,
  };
  return purchases && held >= 0
    ? insideOnceDrawn(purchases, drawFrom(purchases, drawn), evenly)
    : evenly;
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
 * How many packages a stack holds, a part-used one counted whole. Its count
 * alone adds two halves up to one, so its purchases say how many, wherever the
 * device holds them as the stack counts them.
 */
export function startedAmong(
  quantity: number,
  batches: readonly Pick<PantryItemBatch, 'quantity' | 'status'>[],
): number {
  const counts = batches.filter(isActive).map(batch => batch.quantity);
  const total = counts.reduce((sum, count) => sum + count, 0);
  return snapStock(total) === snapStock(quantity)
    ? counts.reduce((sum, count) => sum + packagesStarted(count), 0)
    : packagesStarted(quantity);
}

/**
 * The packages a stack holds. What each holds is its purchase's to say: the
 * stack's own size is the default of the next one bought.
 */
export function packagesIn(
  stack: Pick<PantryItem, 'quantity' | 'activeBatchCount'> & Weighed,
  batches: readonly (Pick<PantryItemBatch, 'quantity' | 'status'> & Weighed)[],
): PackagesHeld {
  const active = batches.filter(isActive);
  const [first, ...others] = active;
  const statedBy = ({ netWeight, netWeightUnit }: Weighed): number | null =>
    netWeightUnit?.id === stack.netWeightUnit?.id ? netWeight : null;
  const sizeOf = (): number | null => {
    if (active.length < stack.activeBatchCount && stack.activeBatchCount > 1) {
      return null;
    }
    if (!first || (first.netWeight === null && others.length === 0)) {
      return stack.netWeight;
    }
    const size = statedBy(first);
    return others.every(other => statedBy(other) === size) ? size : null;
  };
  return { started: startedAmong(stack.quantity, active), size: sizeOf() };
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
    left.push({
      id: pack.id,
      held: taken === holds ? 0 : settledStock(pack.held - taken / each),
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
 * nobody held (`whole`: what one of them holds of what is counted), and the part
 * fills the part-used ones up to whole where the stack counts packages
 * (`refills`). What `per` weighs fills them all.
 */
export function recountTo<T extends Drawn & PackageLeft>(
  packages: readonly T[],
  counted: number,
  {
    refills,
    per,
    whole = per ? null : 1,
  }: {
    refills: boolean;
    per?: (pack: T) => number;
    whole?: number | null;
  },
): Recount {
  const each = per ?? (() => 1);
  const held = snapStock(
    packages.reduce((sum, pack) => sum + pack.held * each(pack), 0),
  );
  if (counted < held) {
    return { left: drawFrom(packages, held - counted, each), found: 0 };
  }
  const more = snapStock(counted - held);
  const arrived = whole ? Math.floor(snapStock(more / whole)) * whole : 0;
  let part = snapStock(more - arrived);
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
      held: put === room ? full : settledStock(pack.held + put / each(pack)),
    });
  }
  return { left, found: snapStock(arrived + part) };
}

/** A stack counted package by package. */
export interface CountedPackages {
  /** The ones still full. */
  readonly full: number;
  /** What the open one holds of a whole one; 0 where none is open. */
  readonly part: number;
}

/** How many packages a count is of, the open one included. */
export const startedIn = ({ full, part }: CountedPackages): number =>
  full + (part > 0 ? 1 : 0);

/**
 * The packages once they are counted, as the API corrects them: ones gone leave
 * from the front of the order they are used in; the part-used one kept, else
 * the first kept, holds what the open one does, and every other is full. Of
 * more than were held and none part-used, the open one is among those found.
 */
export function recountEach<T extends Drawn & PackageLeft>(
  packages: readonly T[],
  { full, part }: CountedPackages,
): Recount {
  const rows = [...packages].sort(byDrawOrder).map(pack => ({
    pack,
    started: packagesStarted(pack.held),
    hasPart: !Number.isInteger(snapStock(pack.held)),
  }));
  const change =
    startedIn({ full, part }) -
    rows.reduce((sum, { started }) => sum + started, 0);
  let gone = Math.max(0, -change);
  const kept = rows.map(({ pack, started, hasPart }) => {
    const leaving = Math.min(gone, started);
    gone -= leaving;
    return {
      pack,
      started: started - leaving,
      hasPart: hasPart && leaving === 0,
    };
  });
  const extra = Math.max(0, change);
  const opened =
    part > 0
      ? kept.find(({ hasPart }) => hasPart) ??
        (extra > 0 ? undefined : kept.find(({ started }) => started > 0))
      : undefined;
  return {
    left: kept.flatMap(row => {
      const held = row === opened ? row.started - 1 + part : row.started;
      return snapStock(held - row.pack.held) === 0
        ? []
        : [{ id: row.pack.id, held }];
    }),
    found: part > 0 && !opened ? extra - 1 + part : extra,
  };
}

/**
 * The package more of the same is counted with: the sealed one dated soonest,
 * else the soonest of all. Undefined where nothing is held.
 */
export function currentStockOf<T extends Drawn>(
  packages: readonly T[],
): T | undefined {
  const sealed = packages.filter(({ isOpened }) => !isOpened);
  return [...(sealed.length > 0 ? sealed : packages)].sort(
    (a, b) => compareExpiry(a.expiresOn, b.expiresOn) || byDrawOrder(a, b),
  )[0];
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
