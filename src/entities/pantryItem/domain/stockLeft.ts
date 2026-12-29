import type { StackWithUnit } from './pantryItem';
import type { StockInside } from './packages';
import {
  amountLeftOf,
  fullPackagesAfter,
  leftAsRead,
  shownStock,
} from './stockDisplay';

/** What a stack reads as once it holds `inside`, as its row will. */
export function stockLeft(
  stack: StackWithUnit,
  { held, pieces, weight }: StockInside,
) {
  const { unit, heldQuantity, portionUnit, netWeightUnit } = stack;
  const left = amountLeftOf({
    held,
    fullPackages: fullPackagesAfter(stack.fullPackages, heldQuantity, held),
    shown: shownStock(held, unit, stack.displayUnit),
    trackingType: unit.type,
    commonFractions: unit.commonFractions,
    portions:
      portionUnit && pieces !== null
        ? { left: pieces, unit: portionUnit }
        : null,
    netWeight:
      netWeightUnit && weight !== null
        ? { left: weight, unit: netWeightUnit }
        : null,
  });
  return {
    quantity: leftAsRead(left.quantity, left.unit.type),
    unit: left.unit,
    // A dozen reads in fractions; the stack's own unit in its own notation.
    isDisplayedAsFraction:
      left.unit === unit ? unit.isDisplayedAsFraction : null,
  };
}
