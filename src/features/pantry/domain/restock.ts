import type { UnitType } from '#domain/measure';
import {
  flexibleQuantityValue,
  type HeldUnit,
  type PackageContents,
  type StockAmount,
} from '#domain/stockAmount';
import type { PackageInside } from '#entities/pantryItem/domain/packages';
import {
  quantityIn,
  type MeasuringUnit,
} from '#entities/unit/domain/conversion';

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

/** Whether a restock counts the stack's own packages, the only ones whose size the server takes. */
export const countsOwnPackages = (
  unit: {
    readonly isTrackingUnit: boolean;
    readonly unitType: UnitType;
  } | null,
): boolean => unit?.isTrackingUnit === true && unit.unitType === 'COUNT';

/** What a new package holds, in the units the stack states its own in. */
export function insideOne(
  { amount: quantity, unitId }: Pick<PackageContents, 'amount' | 'unitId'>,
  {
    portionUnitId,
    netWeightUnitId,
  }: { portionUnitId: string | null; netWeightUnitId: string | undefined },
  units: ReadonlyMap<string, MeasuringUnit>,
): PackageInside {
  const inUnit = (id: string | null | undefined) =>
    id ? quantityIn({ quantity, unitId }, id, units) : null;
  return { pieces: inUnit(portionUnitId), weight: inUnit(netWeightUnitId) };
}
