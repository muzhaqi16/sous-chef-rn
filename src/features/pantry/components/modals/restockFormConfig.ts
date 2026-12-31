import { date, mixed, object, string, type ObjectSchema } from 'yup';
import { translateIn } from '#i18n';
import type { PackageContentsValues } from '#domain/stockAmount';
import type { PurchaseStore } from '#entities/shoppingList/domain/purchase';
import {
  isPickedWhenSized,
  isWholeWhenSized,
  packageContentsFields,
} from '#features/catalog/hooks/packageContentsRules';
import { splitsOne } from '#domain/wholeOnes';
import { parseFractionalInput } from '#utils/fractionUtils';
import { optionalMoneyRule, quantityRule } from '#utils/validation/common';

const t = translateIn('pantry');

export interface RestockFormValues
  extends Omit<PackageContentsValues, 'unitType'> {
  quantityInput: string;
  totalCostInput: string;
  /** The store picked; null leaves it to where the last purchase was made. */
  store: PurchaseStore | null;
  expiresAt: Date | null;
  notes: string;
}

/** What the schema reads beyond the form (`useForm`'s `context`). */
export interface RestockFormContext {
  /** The restock counts the stack's own packages, so it may state their size. */
  countsPackages: boolean;
  /** `PantryActionSharedState.wholeOne`: a part of one is refused. */
  wholeOne: number | null;
}

export const restockDefaults: RestockFormValues = {
  quantityInput: '1',
  totalCostInput: '',
  store: null,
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
  quantityInput: quantityRule(() => t('errors.invalidQuantity'))
    .when('$countsPackages', ([countsPackages], schema) =>
      countsPackages === true
        ? schema.test(
            'whole-packages',
            () => t('packageSize.wholePackages'),
            (value, context: { parent: RestockFormValues }) =>
              isWholeWhenSized(value, 'COUNT', context.parent.sizeInput),
          )
        : schema,
    )
    .when('$wholeOne', ([wholeOne], schema) =>
      typeof wholeOne === 'number'
        ? schema.test(
            'whole-ones',
            () => t('errors.countedWhole'),
            value => !splitsOne(parseFractionalInput(value) ?? 0, wholeOne),
          )
        : schema,
    ),
  // Hidden with budget & prices off, so left blank: it never blocks.
  totalCostInput: optionalMoneyRule(() => t('errors.invalidAmountPaid')),
  store: mixed<PurchaseStore>().nullable().defined(),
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
