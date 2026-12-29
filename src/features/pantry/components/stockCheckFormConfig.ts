import { lazy, mixed, object, type InferType } from 'yup';
import {
  STOCK_CHECK_ANSWERS,
  type StockCheckAnswer,
} from '#entities/pantryItem/domain/stockCheck';
import type { WasteReason } from '#entities/pantryItem/domain/usage';
import type { Seen } from '#domain/seen';
import {
  DEFAULT_WASTE_REASON,
  WASTE_REASON_OPTIONS,
} from '#features/pantry/utils/wasteReasons';
import type { StockCheckChoice } from '#features/pantry/domain/stockCheck';
import type {
  RowAnswer,
  StockCheckRow,
} from '#features/pantry/hooks/useStockCheck';
import type { AmountGivenBy } from '#features/pantry/types';
import {
  enteredBy,
  recordedBy,
  stockCountSchema,
} from './stockCountFormConfig';

// A row nobody answered has no `answer`. `seen` is the row as it showed when
// answered, so a change that lands while the sheet is open is refused, never
// counted over.
const rowSchema = object({
  answer: mixed<StockCheckAnswer>().oneOf(STOCK_CHECK_ANSWERS).optional(),
  seen: mixed<Seen>().optional(),
  // What is there, while the answer is another amount.
  count: stockCountSchema.optional().default(undefined),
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

/** How a row's amount was given; null where no level was offered for it. */
export function amountGivenBy(
  { opening }: StockCheckRow,
  values: StockCheckRowValues | undefined,
): AmountGivenBy | null {
  const count = values?.answer === 'SOME_LEFT' ? values.count : undefined;
  if (!count || opening.counted.by !== 'level') return null;
  if (count.level !== null) return 'level';
  return count.amount === null ? 'preset' : 'typed';
}

/** A row's answer as the server takes it; null for one nobody answered. */
export function stockCheckChoice(
  row: StockCheckRow,
  values: StockCheckRowValues | undefined,
): Pick<RowAnswer, 'choice' | 'bought'> | null {
  const held: StockCheckChoice = {
    answer: row.stillGood ? 'STILL_GOOD' : 'STILL_HAVE',
  };
  switch (values?.answer) {
    case undefined:
      return null;
    case 'STILL_HAVE':
    case 'STILL_GOOD':
    case 'USED_UP':
      return { choice: { answer: values.answer } };
    case 'THREW_OUT':
      return {
        choice: {
          answer: 'THREW_OUT',
          reason: values.reason ?? DEFAULT_WASTE_REASON,
        },
      };
    case 'SOME_LEFT': {
      const { count } = values;
      // An amount left as it opened confirms the stock.
      if (!count) return { choice: held };
      if (enteredBy(row.opening, count).isNone) {
        return { choice: { answer: 'USED_UP' } };
      }
      const { counted, bought, paid } = recordedBy(row.opening, count);
      return {
        choice: counted ? { answer: 'SOME_LEFT', ...counted } : held,
        bought: bought && { ...bought, paid },
      };
    }
  }
}
