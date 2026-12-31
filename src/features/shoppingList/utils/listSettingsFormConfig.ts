import { boolean, object, string, type ObjectSchema } from 'yup';
import { translateIn } from '#i18n';

const t = translateIn('shoppingList');

/** What the settings form saves; a new list also takes its home and template. */
export interface ListSettingsValues {
  name: string;
  isDefault: boolean;
  homeId: string | null;
  templateId: string | null;
}

// The name's length is capped on the input (MAX_LIST_NAME_LENGTH).
export const listSettingsSchema: ObjectSchema<ListSettingsValues> = object({
  name: string()
    .trim()
    .required(() => t('errors.listNameEmpty')),
  isDefault: boolean().defined(),
  homeId: string().nullable().defined(),
  templateId: string().nullable().defined(),
});

export const EMPTY_LIST_SETTINGS: ListSettingsValues = {
  name: '',
  isDefault: false,
  homeId: null,
  templateId: null,
};
