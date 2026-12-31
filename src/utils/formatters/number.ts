/**
 * The counterpart to `parseDecimalInput`: output must use the same conventions
 * input accepts, or a comma-decimal device prefills an edit field with a `.`
 * its keypad does not offer. Both follow the DEVICE, because the keypad does
 * (see `deviceLocale`). `Intl` is treated as possibly-absent throughout.
 */
import type { ReadingSystem } from '#domain/measure';
import type { Translate } from '#i18n/types';
import { getDeviceDecimalSeparator } from '#i18n/deviceLocale';

/**
 * For a text field `parseDecimalInput` will read back. Deliberately NOT `Intl`:
 * no grouping (half-typed grouped values re-parse badly) and no rounding, since
 * any fraction-digit choice truncates a value nobody asked to change — so saving
 * an unchanged edit sheet cannot alter the number. '' for nullish/non-finite.
 */
export function formatNumberForInput(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return '';
  const separator = getDeviceDecimalSeparator();
  return separator === '.'
    ? String(value)
    : String(value).replace('.', separator);
}

interface DecimalOptions {
  minimumFractionDigits?: number;
  maximumFractionDigits?: number;
  useGrouping?: boolean;
}

// Building an Intl formatter parses locale data, so instances are cached by
// their options. A `null` entry records an option set Intl rejected, so the
// fallback is not reached through a throw on every call.
const decimalFormatters = new Map<string, Intl.NumberFormat | null>();

function getDecimalFormatter(
  options: DecimalOptions,
): Intl.NumberFormat | null {
  const key = JSON.stringify(options);
  const cached = decimalFormatters.get(key);
  if (cached !== undefined) return cached;

  let formatter: Intl.NumberFormat | null = null;
  try {
    formatter = new Intl.NumberFormat(undefined, options);
  } catch {
    formatter = null;
  }
  decimalFormatters.set(key, formatter);
  return formatter;
}

/**
 * Display formatting in the device's conventions. `minimumFractionDigits`
 * defaults to 0 so a whole number reads `3`, not `3.00`; pass both as 2 for money.
 */
export function formatDecimal(
  value: number | null | undefined,
  options: DecimalOptions = {},
): string {
  if (value == null || !Number.isFinite(value)) return '';

  const resolved: DecimalOptions = {
    minimumFractionDigits: options.minimumFractionDigits ?? 0,
    maximumFractionDigits: options.maximumFractionDigits ?? 2,
    ...(options.useGrouping === undefined
      ? {}
      : { useGrouping: options.useGrouping }),
  };

  const formatter = getDecimalFormatter(resolved);
  if (formatter) return formatter.format(value);

  // No Intl: round by hand and swap the separator, so the degraded output still
  // matches what the input side accepts.
  const fixed = value.toFixed(resolved.maximumFractionDigits ?? 2);
  const trimmed =
    (resolved.minimumFractionDigits ?? 0) > 0
      ? fixed
      : fixed.replace(/\.?0+$/, '');
  const separator = getDeviceDecimalSeparator();
  return separator === '.' ? trimmed : trimmed.replace('.', separator);
}

/** A mean rating out of five, to one decimal: `4.5`, `4,0`. */
export const formatRating = (mean: number): string =>
  formatDecimal(mean, { minimumFractionDigits: 1, maximumFractionDigits: 1 });

// `undefined` until first built; `null` once Intl rejected the options.
let percentFormatter: Intl.NumberFormat | null | undefined;

function getPercentFormatter(): Intl.NumberFormat | null {
  if (percentFormatter !== undefined) return percentFormatter;
  try {
    percentFormatter = new Intl.NumberFormat(undefined, {
      style: 'percent',
      maximumFractionDigits: 1,
    });
  } catch {
    percentFormatter = null;
  }
  return percentFormatter;
}

/** A 0–1 share as the device writes a percentage: `12.4%`, `12,4 %`. */
export function formatPercent(fraction: number | null | undefined): string {
  if (fraction == null || !Number.isFinite(fraction)) return '';
  const formatter = getPercentFormatter();
  return formatter
    ? formatter.format(fraction)
    : `${formatDecimal(fraction * 100, { maximumFractionDigits: 1 })}%`;
}

const currencyFormatters = new Map<string, Intl.NumberFormat | null>();

/** The fewest and the most digits written after the separator. */
interface FractionDigits {
  minimumFractionDigits: number;
  maximumFractionDigits: number;
}

/** Omitted digits are Intl's own for the code. */
function getCurrencyFormatter(
  currency: string,
  digits?: FractionDigits,
): Intl.NumberFormat | null {
  const key = digits
    ? `${currency}:${digits.minimumFractionDigits}:${digits.maximumFractionDigits}`
    : currency;
  const cached = currencyFormatters.get(key);
  if (cached !== undefined) return cached;

  let formatter: Intl.NumberFormat | null = null;
  try {
    formatter = new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency,
      ...digits,
    });
  } catch {
    formatter = null;
  }
  currencyFormatters.set(key, formatter);
  return formatter;
}

/**
 * What an amount nobody recorded reads as. The API withholds a money figure it
 * cannot state — no cost, or costs in two currencies — and a withheld figure is
 * not an amount of zero.
 */
export const UNKNOWN_AMOUNT = '—';

/** The places the API keeps a price per unit to. */
const MAX_PRICE_PLACES = 10;

/**
 * The places an amount reads with: its currency's, or enough for two figures
 * of one under ten coins. The API rounds a total to a coin, so only a price per
 * unit is finer, and it never reads as nothing: $0.0042 a gram.
 */
function shownPlaces(amount: number, decimalPlaces: number): number {
  if (amount === 0) return decimalPlaces;
  const twoFigures = 1 - Math.floor(Math.log10(Math.abs(amount)));
  return Math.max(decimalPlaces, Math.min(twoFigures, MAX_PRICE_PLACES));
}

/** `amount` as `formatCurrency` writes it, so prices that read alike are equal. */
export const amountAsShown = (amount: number, decimalPlaces = 2): number =>
  Number(amount.toFixed(shownPlaces(amount, decimalPlaces)));

/**
 * Symbol PLACEMENT is the locale's and FRACTION DIGITS the currency's: its
 * `decimalPlaces` as the server stores it, else Intl's for the code. Read in
 * render through `useFormatCurrency` or `useMoney`, which supply the digits.
 * Degrades to `CODE 1234.56`, then to a plain number. Absent is
 * `UNKNOWN_AMOUNT`, never a formatted zero.
 */
export function formatCurrency(
  value: number | null | undefined,
  currency: string | null | undefined,
  decimalPlaces: number | null | undefined,
): string {
  if (value == null || !Number.isFinite(value)) return UNKNOWN_AMOUNT;

  // Two places only for a currency nothing describes.
  const places = decimalPlaces ?? 2;
  const digits = {
    minimumFractionDigits: places,
    maximumFractionDigits: shownPlaces(value, places),
  };

  if (!currency) return formatDecimal(value, digits);

  const formatter = getCurrencyFormatter(
    currency,
    decimalPlaces == null ? undefined : digits,
  );
  if (!formatter) return `${currency} ${formatDecimal(value, digits)}`;
  return formatter.format(value);
}

/** A rough amount ("about $8"), in the currency's whole units. */
export function formatApproximateCurrency(
  value: number,
  currency: string,
): string {
  const rounded = Math.round(value);
  const digits = { minimumFractionDigits: 0, maximumFractionDigits: 0 };
  const formatter = getCurrencyFormatter(currency, digits);
  if (formatter) return formatter.format(rounded);
  return `${currency} ${formatDecimal(rounded, digits)}`;
}

/**
 * The currency's symbol as the device's locale writes it ("$", "€"), read back
 * from `format` as the decimal separator is; the code when Intl knows none.
 */
export function currencySymbol(currency: string): string {
  const zero = getCurrencyFormatter(currency)?.format(0) ?? '';
  return zero.replace(/[\d.,'’\s]/g, '') || currency;
}

/**
 * Rewrites example numbers in a hint: `e.g., 4.99` → `e.g., 4,99`. This CANNOT
 * live in the locale files — they are keyed by interface language while the
 * separator comes from the DEVICE, so no `en.json` entry suits an English UI on
 * a Spanish phone. Only digit-flanked periods are touched.
 */
export function localizeNumericHint(text: string): string {
  const separator = getDeviceDecimalSeparator();
  if (separator === '.') return text;
  return text.replace(/(\d)\.(\d)/g, `$1${separator}$2`);
}

const KM_PER_MILE = 1.609344;

/**
 * A distance in the reader's units: miles for imperial, else kilometres, whole
 * from 1 up and to one decimal below it, so a nearby store never reads "0 mi".
 */
export function formatDistance(
  km: number,
  readingSystem: ReadingSystem,
  t: Translate<'common'>,
): string {
  const imperial = readingSystem === 'IMPERIAL';
  // A tenth is the least shown: one decimal would round a closer store to 0.
  const value = Math.max(imperial ? km / KM_PER_MILE : km, 0.1);
  const distance = formatDecimal(value, {
    maximumFractionDigits: value < 1 ? 1 : 0,
  });
  return imperial
    ? t('labels.distance.mi', { distance })
    : t('labels.distance.km', { distance });
}

/**
 * Test-only: the app has no reason to discard the memoized formatters.
 * @internal Test seam.
 */
export function resetNumberFormatterCache(): void {
  decimalFormatters.clear();
  currencyFormatters.clear();
  percentFormatter = undefined;
}
