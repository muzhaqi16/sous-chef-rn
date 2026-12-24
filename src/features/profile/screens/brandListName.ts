import { object, string } from 'yup';
import { translateIn } from '#i18n';

const t = translateIn('profile');

/** A brand list's name, as the API takes it: 1 to 100 characters. */
export const brandListNameSchema = object({
  name: string()
    .trim()
    .required(() => t('brandLists.nameRequired'))
    .max(100, () => t('brandLists.nameTooLong')),
});
