import type { Money } from '#domain/money';
import { PIECE_REF } from '#entities/unit/domain/unit';
import { unitRefInputOf } from '#entities/unit/unitRefInput';
import type {
  CurrencyAmountInput,
  QuantityInput,
  UnitPriceInput,
  UnitRefInput,
} from '#graphql/generated/schemaTypes';

/** The decimal places an amount's `Decimal` takes; a price per unit takes `RATE_SCALE`. */
export const AMOUNT_SCALE = 4;
export const RATE_SCALE = 10;

/** The significant digits a `Decimal` takes: those a double reads back exactly. */
const MAX_EXACT_DIGITS = 15;

/**
 * `value` as the API takes a `Decimal`: rounded to `scale` places and
 * `MAX_EXACT_DIGITS`, and written as the shortest decimal that reads back as
 * it. The API refuses a JSON number and an exponent, which `String` writes
 * below 1e-6.
 */
export function decimalOf(value: number, scale: number): string {
  const rounded = Number(
    Number(value.toFixed(scale)).toPrecision(MAX_EXACT_DIGITS),
  );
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

/** Money, an amount and a price as a row holds them. */
interface HeldMoney {
  amount: string;
  currencyCode: string;
}
interface HeldQuantity {
  value: number;
  unitId: string;
}
interface HeldUnitPrice {
  money: HeldMoney;
  per: HeldQuantity;
}

/** A row's money as a write states it. */
export const heldMoneyInputOf = (
  money: HeldMoney | null,
): CurrencyAmountInput | null =>
  money && { amount: money.amount, currencyCode: money.currencyCode };

/** A row's amount as a write states it: one naming no unit counts pieces. */
export const heldQuantityInputOf = (
  amount: HeldQuantity | null,
): QuantityInput | null =>
  amount && {
    value: amount.value,
    unit: unitRefInputOf({ id: amount.unitId }) ?? PIECE_REF,
  };

/** A row's price as a write states it. */
export const heldUnitPriceInputOf = (
  price: HeldUnitPrice | null,
): UnitPriceInput | null => {
  const money = heldMoneyInputOf(price && price.money);
  const per = heldQuantityInputOf(price && price.per);
  return money && per ? { money, per } : null;
};
