import type { MeasurementProfile, StockAmount } from '#domain/stockAmount';
import type {
  MeasurementProfileInput,
  StockAmountInput,
  UnitRefInput,
} from '#graphql/generated/schemaTypes';

/**
 * What a write records, its unit stated: the unit the amount names, else
 * `landsIn`, the unit of the record it lands on (the stack's tracking unit,
 * the list line's, or the item's), so the server never picks one.
 */
export function stockAmountInputOf(
  amount: StockAmount,
  landsIn: UnitRefInput,
): StockAmountInput {
  if (amount.measured) {
    const { quantity, unitId } = amount.measured;
    return {
      measured: { value: quantity, unit: unitId ? { id: unitId } : landsIn },
    };
  }
  const { count, size, unitId } = amount.packages;
  return {
    packages: {
      count,
      ...(size && {
        size: { value: size.netWeight, unit: { id: size.netWeightUnitId } },
      }),
      ...(unitId && { unit: { id: unitId } }),
    },
  };
}

/** A stack's portion definition as a write states it; null clears one. */
export const measurementProfileInputOf = ({
  portionUnitId,
  portionsPerTrackingUnit,
  wholePortionsOnly,
}: MeasurementProfile): MeasurementProfileInput => ({
  ...(portionUnitId !== undefined && {
    portionUnit: portionUnitId === null ? null : { id: portionUnitId },
  }),
  ...(portionsPerTrackingUnit !== undefined && { portionsPerTrackingUnit }),
  ...(wholePortionsOnly !== undefined && {
    isWholePortionsOnly: wholePortionsOnly,
  }),
});
