import {
  statesContents,
  type PackageContents,
  type PackageContentsValues,
} from '#domain/stockAmount';
import { parseDecimalInput } from '#utils/parseDecimalInput';

/** What a form states one package holds, its size read as the device keypad types it; null when it states nothing. */
export function statedContents(
  values: PackageContentsValues,
): PackageContents | null {
  if (!statesContents(values) || !values.sizeUnitId) return null;
  return {
    amount: parseDecimalInput(values.sizeInput),
    unitId: values.sizeUnitId,
    unitType: values.sizeUnitType,
  };
}
