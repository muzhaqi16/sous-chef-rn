import { mixed, object, string, type InferType } from 'yup';
import { translateIn } from '#i18n';
import {
  countEntered,
  recordedAs,
  type CountEntered,
  type CountOpening,
  type CountRecorded,
} from '#entities/pantryItem/domain/countEntry';
import type { FoundStock } from '#entities/pantryItem/domain/stockCount';
import { splitsOne } from '#domain/wholeOnes';
import { formatQuantityForInput } from '#utils/formatQuantity';
import { parseFractionalInput } from '#utils/fractionUtils';
import {
  optionalMoneyRule,
  parseMoneyInput,
  quantityCapMessage,
  withinQuantityCap,
} from '#utils/validation/common';
import type { AmountGivenBy } from '#features/pantry/types';

const t = translateIn('pantry');

const amountOf = (text: string | null): number | null => {
  const parsed = text === null ? null : parseFractionalInput(text);
  return parsed === null || Number.isNaN(parsed) || parsed < 0 ? null : parsed;
};

/** Packages whose pieces are counted are counted whole: the open one's have their own field. */
export const packagesTyped = (text: string): string => text.replace(/\D/g, '');

/** The pieces typed for the open package, never more than the `each` a full one holds. */
export const piecesTyped = (text: string, each: number): string =>
  (amountOf(text) ?? 0) > each ? formatQuantityForInput(each) : text;

/** What a count's schema reads beyond the form (`useForm`'s `context`). */
export interface CountContext {
  /** The `CountOpening.wholeOne` a count is held to, by row in a stock check. */
  wholeOneOf: (rowId?: string) => number | null | undefined;
}

/** A figure of the count: null as recorded, so one left alone follows the stack. */
const figureRule = (rowId?: string) =>
  string()
    .nullable()
    .defined()
    .test(
      'amount',
      () => t('errors.invalidQuantity'),
      value => value === null || amountOf(value) !== null,
    )
    .test('quantity-cap', quantityCapMessage, withinQuantityCap)
    .test(
      'whole-ones',
      () => t('errors.countedWhole'),
      (value, { options }) => {
        const context: Partial<CountContext> | undefined = options.context;
        const wholeOne = context?.wholeOneOf?.(rowId) ?? null;
        return wholeOne === null || !splitsOne(amountOf(value) ?? 0, wholeOne);
      },
    );

export const stockCountSchemaOf = (rowId?: string) =>
  object({
    amount: figureRule(rowId),
    /** How the amount was given, as `package_amount_stated` counts it. */
    by: mixed<AmountGivenBy>().oneOf(['preset', 'typed', 'level']).required(),
    /** The pieces left in the open package. */
    left: figureRule(rowId),
    from: mixed<FoundStock['from']>().oneOf(['here', 'bought']).required(),
    /** The day what is beyond the record expires; null for the rest's. */
    expiresOn: string().nullable().defined(),
    price: optionalMoneyRule(() => t('errors.invalidAmountPaid')),
  });

export type StockCountValues = InferType<ReturnType<typeof stockCountSchemaOf>>;

export const stockCountDefaults: StockCountValues = {
  amount: null,
  by: 'preset',
  left: null,
  from: 'here',
  expiresOn: null,
  price: '',
};

/** What the values say of the stack; a figure that reads as none is as recorded. */
export const enteredBy = (
  opening: CountOpening,
  { amount, left }: StockCountValues,
): CountEntered =>
  countEntered(opening, {
    amount: amountOf(amount),
    left: amountOf(left),
  });

/** The values as asked: a price typed, then hidden again, never holds back a save. */
export const onlyAsked = (
  opening: CountOpening,
  values: StockCountValues,
): StockCountValues => {
  const { beyond, takesSource } = enteredBy(opening, values);
  const asksPrice = beyond !== null && takesSource && values.from === 'bought';
  return asksPrice ? values : { ...values, price: '' };
};

/** How many the values say there are, an open one among them. */
export const howManyIn = (
  { recorded }: CountOpening,
  { amount }: StockCountValues,
): number => amountOf(amount) ?? recorded;

/** What saving the values records, a price in the account's currency; null for a count left as it opened. */
export function recordedBy(
  opening: CountOpening,
  values: StockCountValues,
  currencyCode: string,
): CountRecorded | null {
  const { from, expiresOn, price } = values;
  const amount = parseMoneyInput(price) ?? null;
  const paid = amount === null ? null : { amount, currencyCode };
  return recordedAs(
    enteredBy(opening, values),
    from === 'here' ? { from, expiresOn } : { from, paid },
  );
}

/** Fix the count: the count, and why where the person says. */
export const fixCountSchema = object({
  count: stockCountSchemaOf().required(),
  /** Null until a note is asked for. */
  note: string().nullable().defined(),
});

export type FixCountValues = InferType<typeof fixCountSchema>;

export const fixCountDefaults: FixCountValues = {
  count: stockCountDefaults,
  note: null,
};

const extraOf = (
  { beyond, takesSource }: CountEntered,
  { from, expiresOn }: StockCountValues,
): 'none' | 'here' | 'dated' | 'bought' => {
  if (!beyond || !takesSource) return 'none';
  if (from === 'bought') return 'bought';
  return expiresOn ? 'dated' : 'here';
};

/** What a saved count was, for `stock_counted`. */
export function countEvent(opening: CountOpening, values: StockCountValues) {
  const entered = enteredBy(opening, values);
  return { went: entered.went, extra: extraOf(entered, values) };
}
