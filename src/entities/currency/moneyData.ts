import type { Money } from '#domain/money';

/** An amount the API states (a `Decimal`, "12.34"), as the app holds money. */
export const moneyOf = ({
  amount,
  currencyCode,
}: {
  readonly amount: string;
  readonly currencyCode: string;
}): Money => ({ amount: Number(amount), currencyCode });
