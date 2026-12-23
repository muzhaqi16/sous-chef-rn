import { object, string, type ObjectSchema } from 'yup';
import { translateIn } from '#i18n';

const t = translateIn('shoppingList');

export interface NewListFormValues {
  name: string;
}

export const newListSchema: ObjectSchema<NewListFormValues> = object({
  name: string()
    .trim()
    .required(() => t('errors.listNameEmpty')),
});
