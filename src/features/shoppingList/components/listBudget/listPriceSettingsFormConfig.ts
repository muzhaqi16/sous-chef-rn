import { object, string, type ObjectSchema } from 'yup';
import { translateIn } from '#i18n';
import { isBudgetInput } from '#features/shoppingList/screens/useListBudget';

const t = translateIn('shoppingList');

export interface ListPriceSettingsValues {
  budget: string;
  store: string;
}

export const listPriceSettingsSchema: ObjectSchema<ListPriceSettingsValues> =
  object({
    budget: string()
      .defined()
      .test(
        'budget',
        () => t('shoppingListScreens.budget.invalid'),
        isBudgetInput,
      ),
    store: string().defined(),
  });
