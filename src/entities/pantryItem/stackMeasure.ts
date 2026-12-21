import type { StackMeasure } from './domain/stackAmount';
import type { PantryItemFields } from './pantryRows.generated';

/** What a stack's row says one of its own unit holds. */
export const stackMeasureOf = ({
  trackingUnit,
  packageSize,
  portionUnit,
  portionsPerTrackingUnit,
}: Pick<
  PantryItemFields,
  'trackingUnit' | 'packageSize' | 'portionUnit' | 'portionsPerTrackingUnit'
>): StackMeasure => ({
  unitId: trackingUnit.id,
  packageSize: packageSize && {
    quantity: packageSize.value,
    unitId: packageSize.unit.id,
  },
  portions:
    portionUnit && portionsPerTrackingUnit
      ? { quantity: portionsPerTrackingUnit, unitId: portionUnit.id }
      : null,
});
