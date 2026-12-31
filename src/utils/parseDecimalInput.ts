import { getDeviceDecimalSeparator } from '#i18n/deviceLocale';

/**
 * Parse a user-typed number, accepting `.` or `,` as the decimal separator: the
 * keypad shows the DEVICE locale's key, never `i18n.language`'s. `NaN` for text
 * that is no number, never a guess at it: `1 1/2`, `4,99x` and `1.5.` are
 * declined. Fields that take fractions use `parseFractionalInput`.
 */
export function parseDecimalInput(value: string | null | undefined): number {
  // A space groups thousands in several locales, and only there means nothing.
  const typed = (value ?? '').trim().replace(/\s(?=\d{3}(?!\d))/g, '');
  const [, sign = '', run] = /^(-?)([\d.,]+)$/.exec(typed) ?? [];
  if (run === undefined) return NaN;

  const plain = interpretNumericRun(run);
  return plain === null ? NaN : parseFloat(`${sign}${plain}`);
}

/**
 * Separators only, for values travelling to the API AS TEXT (a line's amount,
 * kept as typed, fractions included). Raw keystrokes send `4,99`, which the
 * server rejects after the cache showed it applied; the parsed number would
 * turn `1 1/2` into `1.5`. Each run is read alone, so a space never groups, and
 * one that is no number stays as typed.
 */
export function normalizeNumericTextForApi(value: string): string {
  return value.replace(/[\d.,]+/g, run => interpretNumericRun(run) ?? run);
}

/**
 * Digits grouped by one separator, the last group of three: `1.234.567`, and
 * `12,34,567` as India writes it. A grouped number has no leading zero.
 */
const GROUPED = /^[1-9]\d{0,2}([.,])(?:\d{2,3}\1)*\d{3}$/;

const withoutSeparators = (run: string) => run.replace(/[.,]/g, '');

/**
 * One run of digits and separators → a plain `.`-decimal string, or null where
 * the separators stand as no number has them. Shared, so API text and parsed
 * number can never disagree.
 */
function interpretNumericRun(run: string): string | null {
  const decimalIndex = Math.max(run.lastIndexOf('.'), run.lastIndexOf(','));
  if (decimalIndex === -1) return run;

  const decimal = run.charAt(decimalIndex);
  const whole = run.slice(0, decimalIndex);
  const fraction = run.slice(decimalIndex + 1);
  const isOnlySeparator = !/[.,]/.test(whole);

  // The one case the text cannot settle: `1,234` is a decimal on a `,` keypad
  // and a grouped thousand on a `.` one, and both typed what they meant.
  if (isOnlySeparator && decimal === getDeviceDecimalSeparator()) {
    return `${whole}.${fraction}`;
  }
  if (GROUPED.test(run)) return withoutSeparators(run);
  if (isOnlySeparator) return `${whole}.${fraction}`;

  // Two different separators: the last is the decimal, the other groups.
  return GROUPED.test(whole) && !whole.includes(decimal)
    ? `${withoutSeparators(whole)}.${fraction}`
    : null;
}
