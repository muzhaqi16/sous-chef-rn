import type { Money } from '#domain/money';
import type {
  CurrencyAmountInput,
  UnitPriceInput,
  UnitRefInput,
} from '#graphql/generated/schemaTypes';

/** The decimal places an amount's `Decimal` takes; a price per unit takes `RATE_SCALE`. */
export const AMOUNT_SCALE = 4;
export const RATE_SCALE = 10;

/**
 * `value` as the API takes a `Decimal`: rounded to `scale` places and written
 * as the shortest decimal that reads back as it. The API refuses a JSON number
 * and an exponent, which `String` writes below 1e-6.
 */
export function decimalOf(value: number, scale: number): string {
  const rounded = Number(value.toFixed(scale));
  if (rounded === 0) return '0';
  const shortest = String(rounded);
  return shortest.includes('e')
    ? rounded.toFixed(scale).replace(/0+$/, '')
    : shortest;
}

/** `money` as a write states an amount. */
export const currencyAmountInputOf = ({
  amount,
  currencyCode,
}: Money): CurrencyAmountInput => ({
  amount: decimalOf(amount, AMOUNT_SCALE),
  currencyCode,
});

/** `price` for one of `unit`, as a write states a price. */
export const unitPriceInputOf = (
  { amount, currencyCode }: Money,
  unit: UnitRefInput,
): UnitPriceInput => ({
  money: { amount: decimalOf(amount, RATE_SCALE), currencyCode },
  per: { value: 1, unit },
});
