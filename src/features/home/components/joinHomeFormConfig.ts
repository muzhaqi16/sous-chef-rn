import { object, string, type ObjectSchema } from 'yup';
import { translateIn } from '#i18n';

const t = translateIn('home');

export interface JoinHomeFormValues {
  code: string;
}

export const joinHomeSchema: ObjectSchema<JoinHomeFormValues> = object({
  code: string()
    .trim()
    .required(() => t('labels.pleaseEnterAJoinCode')),
});
