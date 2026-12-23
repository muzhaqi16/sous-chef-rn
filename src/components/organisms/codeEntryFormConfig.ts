import { object, string, type ObjectSchema } from 'yup';

export interface CodeEntryFormValues {
  code: string;
}

export const codeEntrySchema = (
  requiredMessage: () => string,
): ObjectSchema<CodeEntryFormValues> =>
  object({ code: string().trim().required(requiredMessage) });
