import { screen } from '@testing-library/react-native';
import { ValidationError, type AnySchema } from 'yup';

/**
 * What a form resolving `schema` reports for `input`: each field's first
 * message, as react-hook-form keeps one per field, with a list's rows counted
 * as the list.
 */
export async function messagesFor(
  schema: Pick<AnySchema, 'validate'>,
  input: object,
): Promise<string[]> {
  const byField = new Map<string, string>();
  try {
    await schema.validate(input, { abortEarly: false });
  } catch (error) {
    if (!(error instanceof ValidationError)) throw error;
    for (const { path, message } of error.inner) {
      const [field = ''] = (path ?? '').split(/[.[]/);
      if (!byField.has(field)) byField.set(field, message);
    }
  }
  return [...byField.values()];
}

/** Those of `messages` nothing on screen shows. */
export const notShown = (messages: readonly string[]): string[] =>
  messages.filter(message => screen.queryAllByText(message).length === 0);
