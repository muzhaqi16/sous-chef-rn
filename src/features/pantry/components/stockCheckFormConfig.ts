import { lazy, mixed, object, string, type InferType } from 'yup';
import { translateIn } from '#i18n';
import {
  STOCK_CHECK_ANSWERS,
  type StockCheckAnswer,
} from '#entities/pantryItem/domain/stockCheck';
import {
  EMPTY_LEVEL,
  stackAtLevel,
} from '#entities/pantryItem/domain/openPackage';
import type { WasteReason } from '#entities/pantryItem/domain/usage';
import type { Seen } from '#domain/seen';
import type { StockCheckChoice } from '#features/pantry/domain/stockCheck';
import {
  DEFAULT_WASTE_REASON,
  WASTE_REASON_OPTIONS,
} from '#features/pantry/utils/wasteReasons';
import { parseFractionalInput } from '#utils/fractionUtils';
import { number } from '#utils/validation/number';
import {
  quantityCapMessage,
  withinQuantityCap,
} from '#utils/validation/common';
import type { StockCheckRow } from '#features/pantry/hooks/useStockCheck';
import type { AmountGivenBy } from '#features/pantry/types';

const t = translateIn('pantry');

const readsAsAmount = (value: string | undefined): boolean => {
  const parsed = parseFractionalInput(value ?? '');
  return parsed !== null && !Number.isNaN(parsed) && parsed >= 0;
};

/** Some left, with its amount typed rather than set as a level. */
const isTyped = (
  answer: StockCheckAnswer | undefined,
  level: number | null | undefined,
) => answer === 'SOME_LEFT' && level === undefined;

// A row nobody answered has no `answer`. `seen` is the row as it showed when
// answered, so a change that lands while the sheet is open is refused, never
// counted over.
const rowSchema = object({
  answer: mixed<StockCheckAnswer>().oneOf(STOCK_CHECK_ANSWERS).optional(),
  seen: mixed<Seen>().optional(),
  // How full its open package is, where that is how the amount is given; null
  // as the stack records it, so one nobody moved follows the stack.
  level: number().nullable().optional(),
  left: string()
    .optional()
    .when(['answer', 'level'], {
      is: isTyped,
      then: rule =>
        rule
          .test('left', () => t('errors.invalidQuantity'), readsAsAmount)
          .test('quantity-cap', quantityCapMessage, withinQuantityCap),
    }),
  // What the packages found hold: blank counts packages only.
  inside: string()
    .optional()
    .when(['answer', 'level'], {
      is: isTyped,
      then: rule =>
        rule.test(
          'inside',
          () => t('errors.invalidQuantity'),
          value => !value?.trim() || readsAsAmount(value),
        ),
    }),
  reason: mixed<WasteReason>()
    .oneOf(WASTE_REASON_OPTIONS.map(({ value }) => value))
    .optional(),
});

/** Rows keyed by pantry item id. */
export const stockCheckSchema = object({
  rows: lazy((rows: Partial<Record<string, unknown>> = {}) =>
    object(Object.fromEntries(Object.keys(rows).map(id => [id, rowSchema]))),
  ),
});

export type StockCheckRowValues = InferType<typeof rowSchema>;
export type StockCheckFormValues = InferType<typeof stockCheckSchema>;

/** What a level says of a stack: one left where it stood confirms, and moves nothing. */
function levelChoice(
  { openPackage, contents, stillGood }: StockCheckRow,
  level: number | null,
): StockCheckChoice | null {
  if (!openPackage) return null;
  if (level === null || level === openPackage.level) {
    return { answer: stillGood ? 'STILL_GOOD' : 'STILL_HAVE' };
  }
  if (level === EMPTY_LEVEL && openPackage.others === 0) {
    return { answer: 'USED_UP' };
  }
  const found = stackAtLevel(openPackage, level);
  return {
    answer: 'SOME_LEFT',
    quantity: found.packages,
    ...(found.contents !== null &&
      contents && {
        contents: { amount: found.contents, unitId: contents.unitId },
      }),
  };
}

/** How a row's amount left was given; null where no level was offered for it. */
export function amountGivenBy(
  { openPackage }: StockCheckRow,
  values: StockCheckRowValues | undefined,
): AmountGivenBy | null {
  if (values?.answer !== 'SOME_LEFT' || !openPackage) return null;
  if (values.level === undefined) return 'typed';
  return values.level === null || values.level === openPackage.level
    ? 'preset'
    : 'level';
}

/**
 * A row's answer as the server takes it; null for one nobody answered, or
 * whose level is of a stack that has none now.
 */
export function stockCheckChoice(
  row: StockCheckRow,
  values: StockCheckRowValues | undefined,
): StockCheckChoice | null {
  switch (values?.answer) {
    case undefined:
      return null;
    case 'STILL_HAVE':
      return { answer: 'STILL_HAVE' };
    case 'STILL_GOOD':
      return { answer: 'STILL_GOOD' };
    case 'USED_UP':
      return { answer: 'USED_UP' };
    case 'THREW_OUT':
      return {
        answer: 'THREW_OUT',
        reason: values.reason ?? DEFAULT_WASTE_REASON,
      };
    case 'SOME_LEFT': {
      if (values.level !== undefined) return levelChoice(row, values.level);
      const quantity = parseFractionalInput(values.left ?? '');
      if (quantity === null) return null;
      // What the packages found hold, as a recount takes it: never a fraction
      // of a package worked out by hand.
      const amount = parseFractionalInput(values.inside ?? '');
      return amount === null || !row.contents
        ? { answer: 'SOME_LEFT', quantity }
        : {
            answer: 'SOME_LEFT',
            quantity,
            contents: { amount, unitId: row.contents.unitId },
          };
    }
  }
}
