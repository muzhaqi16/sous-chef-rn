import type { CurrencyAmount } from '#graphql/generated/schemaTypes';

/** An amount as the API states one, in `currencyCode` (US dollars unless said). */
export const money = (
  amount: number,
  currencyCode = 'USD',
): CurrencyAmount => ({
  __typename: 'CurrencyAmount',
  amount,
  currencyCode,
});
