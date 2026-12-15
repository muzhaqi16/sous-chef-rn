import type { Money } from '#domain/money';
import type { CurrencyAmount } from '#graphql/generated/schemaTypes';

/** An amount as the API states one, in `currencyCode` (US dollars unless said). */
export const money = (
  amount: number,
  currencyCode = 'USD',
): CurrencyAmount => ({
  __typename: 'CurrencyAmount',
  amount: String(amount),
  currencyCode,
});

/** The app's `price` as the API states it; null for none. */
export const statedMoney = (price?: Money | null): CurrencyAmount | null =>
  price ? money(price.amount, price.currencyCode) : null;
