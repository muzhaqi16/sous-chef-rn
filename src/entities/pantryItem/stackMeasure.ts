import { type StackMeasure, stackMeasure } from './domain/stackAmount';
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
>): StackMeasure =>
  stackMeasure({
    unitId: trackingUnit.id,
    size: packageSize && {
      value: packageSize.value,
      unitId: packageSize.unit.id,
    },
    portions: portionsPerTrackingUnit,
    portionUnitId: portionUnit?.id,
  });
