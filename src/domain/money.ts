import type { Translate } from '#i18n/types';
import type { UnitType } from '#domain/measure';
import { DEFAULT_CURRENCY } from '#entities/currency/domain/currency';
import { firstNonBlank } from '#domain/firstNonBlank';

/** An amount and the currency it is in, as the API states every amount. */
export interface Money {
  readonly amount: number;
  readonly currencyCode: string;
}

/**
 * A total worked out on the device, to its currency's `decimalPlaces` as the
 * API records one. Unrounded, it would print as finely as a price per unit.
 */
export const roundedTotal = (amount: number, decimalPlaces = 2): number => {
  const coins = 10 ** decimalPlaces;
  // `+ 0`: a rounded -0 would print as -$0.00.
  return Math.round(amount * coins) / coins + 0;
};

/** What a shelf price is per. */
export type PriceBasis = 'EACH' | 'PER_KG' | 'PER_L';

/**
 * What a normalized price is per, from its unit's type: the API states one
 * per 1 kg, 1 L or 1 piece. Null for a unit type no basis covers.
 */
export function priceBasisOf(type: UnitType): PriceBasis | null {
  switch (type) {
    case 'WEIGHT':
      return 'PER_KG';
    case 'VOLUME':
      return 'PER_L';
    case 'COUNT':
      return 'EACH';
    case 'AREA':
    case 'LENGTH':
    case 'TIME':
      return null;
  }
}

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

/** One total per currency, never one across them, in the order they first appear. */
export function addByCurrency(amounts: readonly Money[]): Money[] {
  const totals = new Map<string, number>();
  for (const { currencyCode, amount } of amounts) {
    totals.set(currencyCode, (totals.get(currencyCode) ?? 0) + amount);
  }
  return [...totals].map(([currencyCode, amount]) => ({
    currencyCode,
    amount,
  }));
}

/**
 * Amounts in different currencies are never summed. Undefined when there are
 * none, which a caller shows as unknown or omits, never as zero.
 */
export function moneyByCurrency(
  amounts: readonly Money[],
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
 * A formatted price per kilogram, litre or piece; null for a basis this build
 * predates, which the caller shows without one rather than as a blank label.
 */
export function pricePerBasis(
  t: Translate<'common'>,
  basis: PriceBasis,
  price: string,
): string | null {
  switch (basis) {
    case 'PER_KG':
      return t('labels.pricePer.kg', { price });
    case 'PER_L':
      return t('labels.pricePer.l', { price });
    case 'EACH':
      return t('labels.pricePer.each', { price });
    default:
      return null;
  }
}
