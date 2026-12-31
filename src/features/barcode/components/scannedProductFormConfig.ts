import { mixed, object, string, type ObjectSchema } from 'yup';
import type { StorageState } from '#entities/pantryItem/domain/pantryItem';
import type { ScanAmountValues } from '#features/barcode/utils/scanAmount';
import {
  isPickedWhenSized,
  isWholeWhenSized,
  packageContentsFields,
} from '#features/catalog/hooks/packageContentsRules';
import { translateIn } from '#i18n';
import { itemNameText, quantityRule } from '#utils/validation/common';

const t = translateIn('barcode');

/** What the person can state of one product they scanned. */
export interface ScannedProductFormValues extends ScanAmountValues {
  /** Asked for only where nobody knows the product. */
  name: string;
  /** Null puts it where it is usually kept. */
  storageState: StorageState | null;
}

export interface ScannedProductFormContext {
  asksName: boolean;
}

export const scannedProductSchema: ObjectSchema<
  ScannedProductFormValues,
  ScannedProductFormContext
> = object({
  name: string()
    .defined()
    .when('$asksName', {
      is: true,
      then: () => itemNameText(() => t('errors.itemNameRequired')),
    }),
  quantityInput: quantityRule(() => t('barcode.amount.quantityInvalid')).test(
    'whole-packages',
    () => t('packageSize.wholePackages'),
    (value, context: { parent: ScannedProductFormValues }) =>
      isWholeWhenSized(
        value,
        context.parent.unitType,
        context.parent.sizeInput,
      ),
  ),
  unitDisplay: string().defined(),
  // The amount is recorded in a unit's id: the one picked, or the one typed text
  // names, adopted before the form validates (`useResolveUnit`).
  unitId: string()
    .nullable()
    .defined()
    .test(
      'unit-picked',
      () => t('barcode.amount.unitRequired'),
      value => !!value,
    ),
  // Any unit type, as the size's unit takes.
  unitType: packageContentsFields.sizeUnitType,
  ...packageContentsFields,
  sizeUnitId: string()
    .nullable()
    .defined()
    .test(
      'size-unit-picked',
      () => t('packageSize.unitRequired'),
      (value, context: { parent: ScannedProductFormValues }) =>
        isPickedWhenSized(
          value,
          context.parent.unitType,
          context.parent.sizeInput,
        ),
    ),
  expiresOn: string().nullable().defined(),
  storageState: mixed<StorageState>().nullable().defined(),
});
