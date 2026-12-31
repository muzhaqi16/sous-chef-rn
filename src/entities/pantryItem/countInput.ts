import { eq } from 'drizzle-orm';
import { UnitType } from '#graphql/generated/schemaTypes';
import type {
  AdjustPantryItemQuantityInput,
  FoundStockInput,
  QuantityInput,
  UnitRefInput,
} from '#graphql/generated/schemaTypes';
import { currencyAmountInputOf } from '#entities/currency/moneyInput';
import { quantityIn } from '#entities/unit/domain/conversion';
import { type UnitIndex, unitIndexIn } from '#entities/unit/unitData';
import { unitRefInputOf } from '#entities/unit/unitRefInput';
import { heldReplica } from '#replica/heldReplica';
import { rowDb } from '#replica/rowDb';
import type { RowStore } from '#replica/rowStore';
import { serverRowOf } from '#replica/serverState';
import { heldRow } from '#replica/useRow';
import { todayKey } from '#utils/dateUtils';
import { isRecord } from '#utils/isRecord';
import { startedAmong, startedIn } from './domain/packages';
import {
  type CountOfPackages,
  type FoundStock,
  type StockCount,
  WITH_THE_REST,
} from './domain/stockCount';
import { snapStock } from './domain/stockDisplay';
import {
  type CountedStock,
  packagesDividing,
  packagesWeighing,
} from './packageRows';
import {
  PANTRY_ITEM_BATCH_TABLE,
  PANTRY_ITEM_TABLE,
  pantryItemBatchRows,
  type PantryItemBatchRow,
  type PantryItemRow,
} from './pantryRows.generated';
import { inTrackingUnit } from './stock';

// A count as its write states it. What is beyond the record is judged by the
// stack the write lands on, never by what was read before.

/** What a count sends of a stack, and what its rows show until it is answered. */
export interface StatedCount {
  readonly input: Pick<
    AdjustPantryItemQuantityInput,
    'packages' | 'quantity' | 'remaining' | 'found'
  >;
  readonly rows: CountedStock;
}

const batchRowsOf = (store: RowStore, stackId: string): PantryItemBatchRow[] =>
  rowDb(store)
    .select()
    .from(pantryItemBatchRows)
    .where(eq(pantryItemBatchRows.pantryItemId, stackId))
    .all();

/** How many packages a stack holds, by its batches. */
const startedOf = (
  stack: PantryItemRow,
  batches: readonly PantryItemBatchRow[],
): number =>
  startedAmong(
    stack.quantity.value,
    batches.map(({ quantity, status }) => ({
      quantity: quantity.value,
      status,
    })),
  );

/** Where stock beyond the record goes: a stack that holds none has no rest to join. */
const foundInputOf = (
  stack: PantryItemRow,
  found: FoundStock,
): FoundStockInput => {
  if (found.from === 'bought') {
    const totalPrice = found.paid && currencyAmountInputOf(found.paid);
    return {
      newStock: { today: todayKey(), ...(totalPrice && { totalPrice }) },
    };
  }
  const { expiresOn } = found;
  if (expiresOn) return { separate: { expiresOn } };
  return stack.heldQuantity.value > 0 ? { isCombined: true } : { separate: {} };
};

/** The unit an open package is stated in; null where the device can't name it. */
function openUnitOf(
  stack: PantryItemRow,
  { of }: CountOfPackages['open'],
): UnitRefInput | null {
  if (of === 'portions') {
    return stack.portionUnit && { id: stack.portionUnit.id };
  }
  return unitRefInputOf(
    (of === 'contents' ? stack.packageSize?.unit : null) ?? stack.trackingUnit,
  );
}

/** One amount of a stack, as its write states it and in the stack's own unit. */
function amountStated(
  stack: PantryItemRow,
  batches: readonly PantryItemBatchRow[],
  {
    of,
    amount: { quantity: value, unitId },
  }: Exclude<StockCount, { packages: CountOfPackages }>,
  units: UnitIndex,
): {
  input: { quantity: QuantityInput; remaining?: QuantityInput };
  held: number;
  remainingNetWeight?: number;
} | null {
  const own = unitRefInputOf(stack.trackingUnit);
  if (!own) return null;
  const active = batches.filter(({ status }) => status === 'ACTIVE');
  if (of === 'contents') {
    const size = stack.packageSize;
    const weight =
      size && quantityIn({ quantity: value, unitId }, size.unit.id, units);
    if (weight === null) return null;
    const held = packagesWeighing(stack, active, weight, units);
    return {
      input: {
        quantity: { value: held, unit: own },
        remaining: { value, unit: { id: unitId } },
      },
      held,
      remainingNetWeight: weight,
    };
  }
  if (of === 'portions') {
    const held = packagesDividing(stack, active, value, units);
    return { input: { quantity: { value: held, unit: own } }, held };
  }
  const held = inTrackingUnit(stack.id, value, unitId);
  if (held === null) return null;
  const unit = unitId === stack.trackingUnit.id ? own : { id: unitId };
  return { input: { quantity: { value, unit } }, held };
}

const isMeasuredStack = (stack: PantryItemRow, units: UnitIndex): boolean => {
  const type = units.get(stack.trackingUnit.id)?.type;
  return type === UnitType.Weight || type === UnitType.Volume;
};

/**
 * A count of a held stack, stock beyond the record going where `place` says.
 * Null where the device can't state it.
 */
export function statedCountOf(
  pantryItemId: string,
  count: StockCount,
  place: FoundStock,
): StatedCount | null {
  const store = heldReplica();
  const stack = heldRow(PANTRY_ITEM_TABLE, pantryItemId);
  if (!store || !stack) return null;
  const batches = batchRowsOf(store, pantryItemId);
  const units = unitIndexIn(store);
  const found = (isBeyond: boolean) =>
    isBeyond
      ? {
          input: { found: foundInputOf(stack, place) },
          rows: { found: place },
        }
      : null;
  if (count.packages) {
    const { full, part, open } = count.packages;
    const unit = openUnitOf(stack, open);
    if (!unit) return null;
    const beyond = found(startedIn(count.packages) > startedOf(stack, batches));
    return {
      input: {
        packages: {
          fullPackages: full,
          openPackage: { value: open.value, unit },
        },
        ...beyond?.input,
      },
      rows: { packages: { full, part }, ...beyond?.rows },
    };
  }
  const stated = amountStated(stack, batches, count, units);
  if (!stated) return null;
  const { input, ...rows } = stated;
  // The server takes no answer for one amount of a stack it counts in packages.
  const beyond = found(count.of === 'measure' && isMore(rows.held, stack));
  return {
    input: { ...input, ...beyond?.input },
    rows: { ...rows, ...beyond?.rows },
  };
}

const isMore = (held: number, stack: PantryItemRow): boolean =>
  snapStock(held - stack.heldQuantity.value) > 0;

/** The server's copies of a stack and its batches, no pending write in them. */
function statedStackOf(pantryItemId: string) {
  const store = heldReplica();
  const stack = store && serverRowOf(store, PANTRY_ITEM_TABLE, pantryItemId);
  return (
    stack && {
      stack,
      units: unitIndexIn(store),
      batches: batchRowsOf(store, pantryItemId).flatMap(
        ({ id }) => serverRowOf(store, PANTRY_ITEM_BATCH_TABLE, id) ?? [],
      ),
    }
  );
}

const figureOf = (quantity: unknown): number =>
  isRecord(quantity) && typeof quantity.value === 'number' ? quantity.value : 0;

/** Whether a count already stated is above what the server holds. */
function isBeyondServer(
  { packages, quantity }: Record<string, unknown>,
  { stack, batches, units }: NonNullable<ReturnType<typeof statedStackOf>>,
): boolean {
  if (isRecord(packages)) {
    const { fullPackages, openPackage } = packages;
    const counted = {
      full: typeof fullPackages === 'number' ? fullPackages : 0,
      part: figureOf(openPackage),
    };
    return startedIn(counted) > startedOf(stack, batches);
  }
  if (!isRecord(quantity) || !isMeasuredStack(stack, units)) return false;
  const unitId = isRecord(quantity.unit) ? quantity.unit.id : null;
  const held = inTrackingUnit(
    stack.id,
    figureOf(quantity),
    typeof unitId === 'string' ? unitId : null,
  );
  return held !== null && isMore(held, stack);
}

/**
 * A count sent again, of the stack as the server now holds it: stock beyond
 * the record is placed anew. Left out where nothing is beyond; with the rest
 * where something is and no answer was given.
 */
export function restatedCount(
  count: Record<string, unknown>,
  pantryItemId: unknown,
): Record<string, unknown> {
  const held =
    typeof pantryItemId === 'string' ? statedStackOf(pantryItemId) : null;
  if (!held) return count;
  const { found, ...rest } = count;
  if (!isBeyondServer(rest, held)) return rest;
  const isItsOwn =
    isRecord(found) && (isRecord(found.separate) || isRecord(found.newStock));
  return {
    ...rest,
    found: isItsOwn ? found : foundInputOf(held.stack, WITH_THE_REST),
  };
}
