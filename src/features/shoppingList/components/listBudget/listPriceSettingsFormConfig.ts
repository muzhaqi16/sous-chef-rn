import { object, string, type ObjectSchema } from 'yup';
import { translateIn } from '#i18n';
import { optionalMoneyRule } from '#utils/validation/common';

const t = translateIn('shoppingList');

export interface ListPriceSettingsValues {
  budget: string;
  store: string;
}

export const listPriceSettingsSchema: ObjectSchema<ListPriceSettingsValues> =
  object({
    budget: optionalMoneyRule(() => t('errors.invalidBudget')),
    store: string().defined(),
  });
