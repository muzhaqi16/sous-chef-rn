import { object, string, type ObjectSchema } from 'yup';
import { parseFractionalInput } from '#utils/fractionUtils';
import { fieldError } from '#utils/validation/common';
import { number } from '#utils/validation/number';

export interface OpenedCountFormValues {
  opened: string;
}

/** From one of the batch's `pieces` to all of them, each opened whole. */
export const openedCountSchema = (
  pieces: number,
): ObjectSchema<OpenedCountFormValues> =>
  object({
    opened: string()
      .defined()
      .test('opened', (value, { createError }) => {
        const refusal = fieldError(
          number().integer().min(1).max(pieces),
          parseFractionalInput(value) ?? NaN,
        );
        return refusal === null || createError({ message: refusal });
      }),
  });
