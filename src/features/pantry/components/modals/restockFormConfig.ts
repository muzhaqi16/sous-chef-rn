import { date, object, string, type ObjectSchema } from 'yup';
import { translateIn } from '#i18n';
import type { PackageContentsValues } from '#domain/stockAmount';
import {
  isPickedWhenSized,
  isWholeWhenSized,
  packageContentsFields,
} from '#features/catalog/ui/packageContentsRules';
import { optionalMoneyRule, quantityRule } from '#utils/validation/common';

const t = translateIn('pantry');

export interface RestockFormValues
  extends Omit<PackageContentsValues, 'unitType'> {
  quantityInput: string;
  costPerUnitInput: string;
  totalCostInput: string;
  expiresAt: Date | null;
  notes: string;
}

/** What the schema reads beyond the form (`useForm`'s `context`). */
export interface RestockFormContext {
  /** The restock counts the stack's own packages, so it may state their size. */
  countsPackages: boolean;
}

export const restockDefaults: RestockFormValues = {
  quantityInput: '1',
  costPerUnitInput: '',
  totalCostInput: '',
  expiresAt: null,
  notes: '',
  sizeInput: '',
  sizeUnitDisplay: '',
  sizeUnitId: null,
  sizeUnitType: null,
};

// A size is read only while the stack's own packages are counted: another
// unit hides its fields, and what they hold is neither checked nor sent.
export const restockSchema: ObjectSchema<RestockFormValues> = object({
  quantityInput: quantityRule(() => t('errors.invalidQuantity')).when(
    '$countsPackages',
    ([countsPackages], schema) =>
      countsPackages === true
        ? schema.test(
            'whole-packages',
            () => t('packageSize.wholePackages'),
            (value, context: { parent: RestockFormValues }) =>
              isWholeWhenSized(value, 'COUNT', context.parent.sizeInput),
          )
        : schema,
  ),
  // Hidden with budget & prices off, so left blank: they never block.
  costPerUnitInput: optionalMoneyRule(() => t('errors.invalidAmountPaid')),
  totalCostInput: optionalMoneyRule(() => t('errors.invalidAmountPaid')),
  expiresAt: date().nullable().defined(),
  notes: string().defined(),
  ...packageContentsFields,
  sizeInput: string()
    .defined()
    .when('$countsPackages', ([countsPackages], schema) =>
      countsPackages === true ? packageContentsFields.sizeInput : schema,
    ),
  sizeUnitId: string()
    .nullable()
    .defined()
    .when('$countsPackages', ([countsPackages], schema) =>
      countsPackages === true
        ? schema.test(
            'size-unit-picked',
            () => t('packageSize.unitRequired'),
            (value, context: { parent: RestockFormValues }) =>
              isPickedWhenSized(value, 'COUNT', context.parent.sizeInput),
          )
        : schema,
    ),
});
