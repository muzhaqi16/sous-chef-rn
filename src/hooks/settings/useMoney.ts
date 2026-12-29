import {
  resolveCurrency,
  type FormatCurrency,
  type Money,
} from '#domain/money';
import { useCurrencies } from '#entities/currency/currencyData';
import { useStoredCurrency } from '#store/useAppStore';
import { formatCurrency } from '#utils/formatters/number';
import { DEFAULT_CURRENCY } from '#entities/currency/domain/currency';

/**
 * Money at its currency's `decimalPlaces`, which the server rounds a total to;
 * a price per unit keeps the figures it has under that. Until the device holds
 * the currency table, Intl's own digits for the code.
 */
export function useFormatCurrency(): FormatCurrency {
  const decimalsOf = useCurrencyDecimals();
  return (amount, code) =>
    formatCurrency(amount, code, code ? decimalsOf(code) : undefined);
}

/** A currency's `decimalPlaces`, once the device holds the currency table. */
export type DecimalsOf = (code: string) => number | undefined;

export function useCurrencyDecimals(): DecimalsOf {
  const currencies = useCurrencies();
  const decimals = new Map(
    currencies?.map(({ currencyCode: code, decimalPlaces }) => [
      code,
      decimalPlaces,
    ]),
  );
  return code => decimals.get(code);
}

/** The account's currency, mirrored from `UserSettings.preferredCurrency`. */
export function usePreferredCurrency(): string {
  return useStoredCurrency() || DEFAULT_CURRENCY;
}

/**
 * Money in its own currency. A bare amount is in `currencyCode`, else the
 * account's. An absent amount reads as the unknown marker; a caller that would
 * rather omit its row tests the value.
 */
export type FormatMoney = (
  money: Money | number | null | undefined,
  currencyCode?: string | null,
) => string;

export function useMoney(): FormatMoney {
  const preferred = usePreferredCurrency();
  const format = useFormatCurrency();
  return (money, currencyCode) =>
    typeof money === 'object' && money !== null
      ? format(money.amount, resolveCurrency(money.currencyCode, preferred))
      : format(money, resolveCurrency(currencyCode, preferred));
}
