import { object, string, type ObjectSchema } from 'yup';

export interface CodeEntryFormValues {
  code: string;
}

/** Every code is issued in capitals and digits, and matched exactly. */
export const codeEntrySchema = (
  requiredMessage: () => string,
): ObjectSchema<CodeEntryFormValues> =>
  object({ code: string().trim().uppercase().required(requiredMessage) });
