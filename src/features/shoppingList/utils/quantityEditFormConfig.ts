import { object, string, type ObjectSchema } from 'yup';
import { translateIn } from '#i18n';
import { quantityRule } from '#utils/validation/common';

const t = translateIn('shoppingList');

export interface QuantityEditFormValues {
  quantityInput: string;
  /** The unit as its field shows it; `unitId` is the unit picked. */
  unit: string;
  unitId: string | null;
}

export const quantityEditSchema: ObjectSchema<QuantityEditFormValues> = object({
  quantityInput: quantityRule(() => t('errors.invalidQuantity')),
  unit: string().defined(),
  unitId: string().nullable().defined(),
});
