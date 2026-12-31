import { lazy, mixed, object, type InferType } from 'yup';
import { STOCK_CHECK_ANSWERS } from '#entities/pantryItem/domain/stockCheck';
import type { WasteReason } from '#entities/pantryItem/domain/usage';
import type { Seen } from '#domain/seen';
import {
  DEFAULT_WASTE_REASON,
  WASTE_REASON_OPTIONS,
} from '#features/pantry/utils/wasteReasons';
import {
  stillOf,
  type GivenAnswer,
  type StockCheckChoice,
} from '#features/pantry/domain/stockCheck';
import type {
  RowAnswer,
  StockCheckRow,
} from '#features/pantry/hooks/useStockCheck';
import type { AmountGivenBy } from '#features/pantry/types';
import {
  enteredBy,
  recordedBy,
  stockCountSchemaOf,
  type StockCountValues,
} from './stockCountFormConfig';

// A row nobody answered has no `answer`. `seen` is the row as it showed when
// answered, so a change that lands while the sheet is open is refused, never
// counted over.
const rowSchemaOf = (id: string) =>
  object({
    answer: mixed<GivenAnswer>()
      .oneOf([...STOCK_CHECK_ANSWERS, 'FROZE_IT', 'FROZE_LATE'])
      .optional(),
    seen: mixed<Seen>().optional(),
    // What is there, while the answer is another amount.
    count: stockCountSchemaOf(id).optional().default(undefined),
    reason: mixed<WasteReason>()
      .oneOf(WASTE_REASON_OPTIONS.map(({ value }) => value))
      .optional(),
  });

/** Rows keyed by pantry item id. */
export const stockCheckSchema = object({
  rows: lazy((rows: Partial<Record<string, unknown>> = {}) =>
    object(
      Object.fromEntries(Object.keys(rows).map(id => [id, rowSchemaOf(id)])),
    ),
  ),
});

export type StockCheckRowValues = InferType<ReturnType<typeof rowSchemaOf>>;
export type StockCheckFormValues = InferType<typeof stockCheckSchema>;

/** How a row's amount was given; null where it is not of a package. */
export function amountGivenBy(
  { opening }: StockCheckRow,
  values: StockCheckRowValues | undefined,
): AmountGivenBy | null {
  const count = values?.answer === 'SOME_LEFT' ? values.count : undefined;
  const isOfPackages = opening.isPackaged && opening.counted.by === 'ones';
  return count && isOfPackages ? count.by : null;
}

/** A row's answer as the server takes it; null for one nobody answered. */
export function stockCheckChoice(
  row: StockCheckRow,
  values: StockCheckRowValues | undefined,
  currencyCode: string,
): Omit<RowAnswer, 'row'> | null {
  const held: StockCheckChoice = { answer: stillOf(row) };
  switch (values?.answer) {
    case undefined:
      return null;
    case 'STILL_HAVE':
    case 'STILL_GOOD':
    case 'USED_UP':
      return { choice: { answer: values.answer } };
    case 'FROZE_IT':
      return { choice: held, isFrozen: true };
    // Held, never vouched for: freezing leaves a passed date as it is.
    case 'FROZE_LATE':
      return { choice: { answer: 'STILL_HAVE' }, isFrozen: true };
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
      const counted = recordedBy(row.opening, count, currencyCode);
      if (!counted) return { choice: held };
      // Buying more says what was there is kept, so a date that has come moves on.
      const isVouched = counted.bought !== null && row.stillGood !== null;
      return {
        choice: { answer: isVouched ? 'STILL_GOOD' : 'SOME_LEFT', counted },
      };
    }
  }
}

/**
 * A refused row's answer, asked again over the stack as it is now: a level goes
 * back to where that stands, so saving it unmoved undoes no one's use.
 */
export function refusedValues(
  values: StockCheckRowValues | undefined,
): StockCheckRowValues {
  const count = values?.count;
  const asRecorded: Pick<StockCountValues, 'amount' | 'by'> = {
    amount: null,
    by: 'preset',
  };
  return {
    ...values,
    seen: undefined,
    ...(count && {
      count: {
        ...count,
        ...(count.by === 'level' && asRecorded),
        left: null,
      },
    }),
  };
}
