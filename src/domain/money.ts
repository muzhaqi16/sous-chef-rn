import {
  PriceBasis,
  type CurrencyAmount,
} from '#graphql/generated/schemaTypes';
import type { Translate } from '#i18n/types';
import { useAppStore } from '#store/useAppStore';
import { DEFAULT_CURRENCY, formatCurrency } from '#utils/formatters/number';
import { firstNonBlank } from '#utils/firstNonBlank';

/** An amount and the currency it is in, as the API states every amount. */
export type Money = Pick<CurrencyAmount, 'amount' | 'currencyCode'>;

/**
 * A figure's own currency wins: a cost paid in euros stays euros. Only an
 * UNDENOMINATED figure falls back to the account's, which the server also
 * denominates new costs with.
 */
export function resolveCurrency(
  code: string | null | undefined,
  preferred: string,
): string {
  // Intl rejects a blank code rather than falling back.
  return firstNonBlank(code, preferred) ?? DEFAULT_CURRENCY;
}

/**
 * Amounts in different currencies are never summed. Undefined when there are
 * none, which a caller shows as unknown or omits, never as zero.
 */
export function moneyByCurrency(
  amounts: readonly { currencyCode: string; amount: number }[],
  format: FormatCurrency,
): string | undefined {
  if (amounts.length === 0) return undefined;
  return amounts
    .map(({ currencyCode, amount }) => format(amount, currencyCode))
    .join(' · ');
}

/** An amount in a known currency; a null code is one not known yet, shown bare. */
export type FormatCurrency = (
  amount: number | null | undefined,
  code: string | null,
) => string;

/**
 * Money at its currency's `decimalPlaces`, the precision the server stores it
 * in, so every client and the admin show the same digits. Until the device
 * holds the currency table, Intl's own digits for the code.
 */
export function useFormatCurrency(): FormatCurrency {
  const decimalsOf = useCurrencyDecimals();
  return (amount, code) =>
    formatCurrency(amount, code, code ? decimalsOf(code) : undefined);
}

/** A currency's `decimalPlaces`, once the device holds the currency table. */
export type DecimalsOf = (code: string) => number | undefined;

export function useCurrencyDecimals(): DecimalsOf {
  const decimals = useAppStore(state => state.currencyDecimals);
  return code => decimals[code];
}

/** The account's currency, mirrored from `UserSettings.preferredCurrency`. */
export function usePreferredCurrency(): string {
  return useAppStore(state => state.preferredCurrency) || DEFAULT_CURRENCY;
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

/**
 * A formatted price per kilogram, litre or piece; null for a basis this build
 * predates, which the caller shows without one rather than as a blank label.
 */
export function pricePerBasis(
  t: Translate,
  basis: PriceBasis,
  price: string,
): string | null {
  switch (basis) {
    case PriceBasis.PerKg:
      return t('labels.pricePer.kg', { price });
    case PriceBasis.PerL:
      return t('labels.pricePer.l', { price });
    case PriceBasis.Each:
      return t('labels.pricePer.each', { price });
    default:
      return null;
  }
}
