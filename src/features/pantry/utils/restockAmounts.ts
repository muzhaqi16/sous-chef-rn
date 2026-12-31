import { toDateKey } from '#domain/dateKey';
import type { Amount } from '#domain/measure';
import {
  restockContentsOf,
  type PackageContents,
  type PackageContentsValues,
} from '#domain/stockAmount';
import type { PantryItemBatch } from '#entities/pantryItem/domain/pantryItem';
import { inCountedUnit } from '#entities/pantryItem/domain/stockDisplay';
import { piecesHeld } from '#entities/unit/domain/piecesHeld';
import type { UnitIndex } from '#entities/unit/unitData';
import { totalAsLastTime } from '#features/pantry/domain/lastPurchase';
import { countsOwnPackages, insideOne } from '#features/pantry/domain/restock';
import type {
  PantryActionSharedState,
  ShownQuantity,
  StatedRestock,
} from '#features/pantry/types';
import { parseFractionalInput } from '#utils/fractionUtils';
import { statedContents } from '#utils/packageContents';
import { parseMoneyInput } from '#utils/validation/common';
import type { RestockFormValues } from './restockFormConfig';

/** What each new package is stated to hold; null where nothing is. */
interface NewPackage {
  contents: PackageContents | null;
  /** How much of the stack's own unit that is; null where it is a thing of its own. */
  pack: Amount | null;
}

export function newPackage(
  shared: PantryActionSharedState,
  size: Omit<PackageContentsValues, 'unitType'>,
  units: UnitIndex,
): NewPackage {
  const contents = countsOwnPackages(shared.selectedUnitInfo)
    ? statedContents({ ...size, unitType: 'COUNT' })
    : null;
  return {
    contents,
    pack: contents && piecesHeld(contents, shared.activeUnitId, units),
  };
}

/**
 * The stack's new total as its row will read it, whatever unit `added` is in.
 * With no package size to count by, it stays in the unit that converted to.
 */
export function totalAfterRestock(
  added: number | null,
  { contents, pack }: NewPackage,
  {
    shared,
    units,
    converted,
  }: {
    shared: PantryActionSharedState;
    units: UnitIndex;
    /** `added` as the server converts it; null until it says. */
    converted: number | null;
  },
): ShownQuantity | null {
  if (added === null || isNaN(added)) return null;
  const each = pack ? null : contents && insideOne(contents, shared, units);
  const inUnit = (
    quantity: number,
    unit: ShownQuantity['unit'],
  ): ShownQuantity => ({ quantity, unit, isDisplayedAsFraction: null });

  // The tracking unit or a dozen of it: no conversion.
  if (shared.exactFactor !== null) {
    return shared.leftAfter(-inCountedUnit(added, shared.exactFactor), each);
  }
  if (!shared.isConvertedUnit) return shared.leftAfter(-added, each);
  if (shared.isDualTracked) {
    if (converted === null) return null;
    const packages = shared.packagesOfNetWeight(converted);
    if (packages !== null) return shared.leftAfter(-packages);
    return shared.remainingNetWeight != null &&
      shared.netWeightUnit !== undefined
      ? inUnit(shared.remainingNetWeight + converted, shared.netWeightUnit)
      : null;
  }
  const available = shared.availableInSelectedUnit;
  if (available === 0) return inUnit(added, shared.activeUnit);
  if (!available) return null;
  // New stock comes in the stack's own packages; what the device can't convert
  // is judged by what is available, converted by the server.
  const { activeUnitId, trackingUnitId } = shared;
  const here =
    activeUnitId === undefined || trackingUnitId === undefined
      ? null
      : shared.convertHere(
          { quantity: added, unitId: activeUnitId },
          trackingUnitId,
        );
  return shared.leftAfter(
    -(here ?? (added / available) * shared.trackingQuantity),
  );
}

/** What `added` costs at the last price. A package of a size of its own has none to go by. */
export function restockAsLastTime(
  last: PantryItemBatch | null | undefined,
  added: number | null,
  { contents, pack }: NewPackage,
  { activeUnitId, convertHere }: PantryActionSharedState,
  currency: { code: string; decimals: number | undefined },
): number | null {
  if (!last || !added || (contents && !pack)) return null;
  return totalAsLastTime(
    last,
    unitId =>
      activeUnitId === undefined
        ? null
        : convertHere({ quantity: added, unitId: activeUnitId }, unitId),
    currency.code,
    currency.decimals,
  );
}

/** What the form saves; null where its amount reads as none. */
export function statedRestock(
  values: RestockFormValues,
  {
    shared,
    units,
    asksCost,
    last,
  }: {
    shared: PantryActionSharedState;
    units: UnitIndex;
    /** Off, the price is hidden: it sends nothing. */
    asksCost: boolean;
    last: Pick<PantryItemBatch, 'store'> | null;
  },
): StatedRestock | null {
  const quantity = parseFractionalInput(values.quantityInput);
  if (quantity === null) return null;
  const { contents: stated, pack } = newPackage(shared, values, units);
  // Packs of the stack's own unit are an amount in it, with no size to refuse.
  const contents = pack ? null : stated;
  const totalPaid = asksCost
    ? parseMoneyInput(values.totalCostInput) ?? null
    : null;
  return {
    quantity: quantity * (pack?.quantity ?? 1),
    // The server converts from the unit picked.
    unitId: shared.activeUnitId,
    contents: contents && restockContentsOf(contents, shared.portionUnitId),
    totalPaid,
    storeId: totalPaid === null ? undefined : (values.store ?? last?.store)?.id,
    expiresOn: values.expiresAt && toDateKey(values.expiresAt),
    notes: values.notes,
  };
}
