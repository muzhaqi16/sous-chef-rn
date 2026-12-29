import type { ScanAmountValues } from './scanAmount';

const SIZE_FIELDS = [
  'packageSize',
  'stockAmountPackagesSize',
  'measurementProfile',
];
const UNIT_FIELDS = [
  'trackingUnit',
  'stockAmountMeasuredUnit',
  'stockAmountPackagesUnit',
];
const COUNT_FIELDS = ['stockAmountMeasuredValue', 'stockAmountPackagesCount'];

/**
 * The amount field a refusal names, so it is shown there: by its path key
 * (`stockAmountMeasuredUnit`), or by the last name of that path (`unit`), all
 * the offline queue keeps of it. Null for one that names no field of its own.
 */
export function refusedFieldOf(
  field: string | undefined,
):
  | keyof Pick<ScanAmountValues, 'quantityInput' | 'unitId' | 'sizeInput'>
  | null {
  if (!field) return null;
  const startsAny = (keys: readonly string[]) =>
    keys.some(key => field.startsWith(key));
  if (field === 'size' || startsAny(SIZE_FIELDS)) return 'sizeInput';
  if (field === 'unit' || startsAny(UNIT_FIELDS)) return 'unitId';
  if (field === 'value' || field === 'count' || startsAny(COUNT_FIELDS)) {
    return 'quantityInput';
  }
  return null;
}
