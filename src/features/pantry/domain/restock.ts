import {
  flexibleQuantityValue,
  type HeldUnit,
  type StockAmount,
} from '#domain/stockAmount';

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
