import type { Money } from '#domain/money';
import {
  flexibleQuantityValue,
  type HeldUnit,
  type StockAmount,
} from '#domain/stockAmount';

/** What a restock states of its cost: for one of what it adds, or for it all. */
export interface StatedCost {
  readonly costPerUnit?: Money | undefined;
  readonly totalCost?: Money | undefined;
}

/** What a restock paid for `amount`, whose price is for one of what it states. */
export function paidFor(
  { costPerUnit, totalCost }: StatedCost,
  { measured, packages }: StockAmount,
): Money | null {
  if (totalCost) return totalCost;
  const count = measured
    ? flexibleQuantityValue(measured.quantity)
    : packages.count;
  return costPerUnit && count !== null
    ? { ...costPerUnit, amount: costPerUnit.amount * count }
    : null;
}

/**
 * What `amount` adds to a stack held in `heldUnit`, in that unit; null where
 * only the server can say. `inOwnUnit` states a measure in the stack's unit.
 */
export function addedStock(
  { measured, packages }: StockAmount,
  heldUnit: HeldUnit,
  inOwnUnit: (quantity: number, unitId?: string | null) => number | null,
): number | null {
  if (measured) {
    const quantity = flexibleQuantityValue(measured.quantity);
    return quantity === null ? null : inOwnUnit(quantity, measured.unitId);
  }
  const { count, size, unitId } = packages;
  if (heldUnit?.type === 'COUNT') {
    return !unitId || unitId === heldUnit.id ? count : null;
  }
  return size ? inOwnUnit(count * size.netWeight, size.netWeightUnitId) : null;
}
