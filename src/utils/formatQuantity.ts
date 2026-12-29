import { formatNumberForInput } from '#utils/formatters/number';
import { firstNonBlank } from '#domain/firstNonBlank';
import {
  cookingFraction,
  parseStoredQuantityText,
  QUANTITY_DECIMALS,
} from '#domain/quantityText';
import type { MeasureReadingShape } from '#domain/measure';
import { getResolvedLanguage, isTranslationKey, t } from '#i18n';

/**
 * At most 3 decimals, trailing zeros stripped, in the device's separator:
 * 3 → "3", 0.3333 → "0.333", or "0,333" on a comma device.
 */
export function formatQuantity(value: number): string {
  if (Number.isInteger(value)) return value.toString();
  return formatNumberForInput(Number(value.toFixed(QUANTITY_DECIMALS)));
}

/**
 * `mixed` is the cooking form ("1 1/4"), `fraction` the improper one ("5/4"),
 * `decimal` the 3-place number. Both fraction forms fall back to a decimal where
 * no cooking fraction fits, so nothing reads "7/10 cup".
 */
export type QuantityNotation = 'mixed' | 'fraction' | 'decimal';

/**
 * The unit's `isDisplayedAsFraction` decides; absent it, a cooking fraction wins over
 * a decimal. Only an explicit `false` (a unit nobody halves) opts out.
 */
export function resolveQuantityNotation(
  isDisplayedAsFraction: boolean | null | undefined,
): QuantityNotation {
  return isDisplayedAsFraction === false ? 'decimal' : 'mixed';
}

/**
 * A cooking fraction when the value maps to one, else 3 decimals: 0.5 → "1/2",
 * 1.25 → "1 1/4", 2.7 → "2.7".
 */
export function formatQuantityAsFraction(
  qty: number,
  notation: QuantityNotation = 'mixed',
): string {
  if (qty === 0) return '0';
  if (Number.isInteger(qty)) return qty.toString();
  if (notation === 'decimal') return formatQuantity(qty);

  const fraction = cookingFraction(qty);
  return fraction
    ? fraction.toFraction(notation === 'mixed')
    : formatQuantity(qty);
}

export interface QuantityDisplayOptions {
  /**
   * The user's own text. Shown only where it is a note ("a pinch"): the API
   * rounds a merged line's text to a kitchen fraction, so an amount it holds as
   * a number is written from that number.
   */
  quantityInput?: string | null;
  notation?: QuantityNotation;
}

/**
 * The one way a stored quantity reaches the screen. Text no parser can read is
 * the user's own note ("a pinch") and is kept as written; '' when there is
 * nothing to show, so a caller can pick its own placeholder.
 */
export function formatQuantityForDisplay(
  quantity: number | null | undefined,
  { quantityInput, notation = 'mixed' }: QuantityDisplayOptions = {},
): string {
  const typed = quantityInput?.trim();
  const typedValue = typed ? parseStoredQuantityText(typed) : null;
  if (typed && typedValue === null) return typed;

  const value = quantity ?? typedValue;
  if (value === null) return '';
  if (!Number.isFinite(value)) return '';

  return formatQuantityAsFraction(value, notation);
}

/**
 * A unit as it is shown: its canonical symbol and name, which the app's copy
 * translates (`units.<symbol>`). A unit known only as text is `{ symbol: text }`.
 */
export interface UnitLabelSource {
  symbol?: string | null;
  name?: string | null;
}

/** A unit an amount is shown in: its label, and its own notation where known. */
export interface ShownUnit extends UnitLabelSource {
  /** Absent, a cooking fraction wins over a decimal (`resolveQuantityNotation`). */
  isDisplayedAsFraction?: boolean | null;
}

export interface UnitLabelOptions {
  /** `name` shows the unit's name in place of its short form. */
  form?: 'symbol' | 'name';
  /** The quantity the label follows, which picks its plural. */
  quantity?: number | null;
  /**
   * How that quantity is written, as `formatQuantityForDisplay` takes it: a
   * part of one reads singular only as a fraction ("1/2 cup", "0.5 cups").
   */
  notation?: QuantityNotation;
}

// One per language: building a PluralRules parses locale data. `null` records
// an engine without `Intl.PluralRules`, which some Hermes builds are.
const pluralRulesByLanguage = new Map<string, Intl.PluralRules | null>();

// The API's own pick (PluralForms): one where the language reads the number as
// one, and for a part of one written as a fraction. A number reads by its size
// as written, to three places: -1 is one, 0.0001 is zero.
function readsAsOne(
  quantity: number | null | undefined,
  notation: QuantityNotation,
): boolean {
  if (quantity == null) return true;
  const size = Number(Math.abs(quantity).toFixed(QUANTITY_DECIMALS));
  if (size > 0 && size < 1) {
    if (formatQuantityAsFraction(size, notation).includes('/')) return true;
  }
  const language = getResolvedLanguage();
  let rules = pluralRulesByLanguage.get(language);
  if (rules === undefined) {
    try {
      rules = new Intl.PluralRules(language);
    } catch {
      rules = null;
    }
    pluralRulesByLanguage.set(language, rules);
  }
  return rules ? rules.select(size) === 'one' : size === 1;
}

/**
 * A unit's forms in the app's language, from its copy by canonical symbol;
 * null for text no unit's copy names (a line's own word).
 */
function copiedForms(
  symbol: string,
  form: 'symbol' | 'name',
  lng?: string,
): { one: string; other: string } | null {
  const one = `units.${symbol}.${form}.one`;
  const other = `units.${symbol}.${form}.other`;
  return isTranslationKey(one, 'common') && isTranslationKey(other, 'common')
    ? { one: t(one, { lng }), other: t(other, { lng }) }
    : null;
}

/**
 * The words a person may type for a unit: its symbol and name, and its copy's
 * forms and other spellings, in the app's language and in English.
 */
export function unitWords(unit: { symbol: string; name: string }): string[] {
  const spellings = `units.${unit.symbol}.spellings`;
  const words = [getResolvedLanguage(), 'en'].flatMap(lng => [
    ...Object.values(copiedForms(unit.symbol, 'symbol', lng) ?? {}),
    ...Object.values(copiedForms(unit.symbol, 'name', lng) ?? {}),
    ...(isTranslationKey(spellings, 'common')
      ? t(spellings, { lng }).split(',')
      : []),
  ]);
  return [
    ...new Set([unit.symbol, unit.name, ...words].map(word => word.trim())),
  ].filter(Boolean);
}

/**
 * How a unit reads on screen, in the app's language: its copy, else its
 * canonical text. Display only: a comparison reads `symbol`, `name` or the id.
 */
export function unitLabel(
  unit: UnitLabelSource | null | undefined,
  { form = 'symbol', quantity, notation = 'mixed' }: UnitLabelOptions = {},
): string {
  if (!unit) return '';
  const forms = unit.symbol ? copiedForms(unit.symbol, form) : null;
  if (forms) return readsAsOne(quantity, notation) ? forms.one : forms.other;
  const label =
    form === 'name'
      ? firstNonBlank(unit.name, unit.symbol)
      : firstNonBlank(unit.symbol, unit.name);
  return label ?? '';
}

/** A quantity and its unit as one phrase, as a row's quantity chip shows them: "2 pc". */
export function formatQuantityWithUnit(
  quantity: number | null | undefined,
  unit: UnitLabelSource | null | undefined,
  options: QuantityDisplayOptions = {},
): string {
  const label = unitLabel(unit, { quantity, notation: options.notation });
  return `${formatQuantityForDisplay(quantity, options)} ${label}`.trim();
}

/** A field's label with the unit its amount is in: "Quantity (kg)". */
export function labelInUnit(
  label: string,
  unit: UnitLabelSource | null | undefined,
): string {
  const named = unitLabel(unit);
  return named ? `${label} (${named})` : label;
}

/** A reading's unit's own notation; a count as every count reads. */
export function readingNotation(
  reading: Pick<MeasureReadingShape, 'isDisplayedAsFraction' | 'type'>,
): QuantityNotation {
  return reading.type === 'COUNT'
    ? 'mixed'
    : resolveQuantityNotation(reading.isDisplayedAsFraction);
}

/**
 * "3 lb", "1 1/2 cups", "1 1/2 cans": a measure in its unit's own notation.
 * Null before the device holds the unit, as a bare figure reads as a count.
 */
export function formatReading(reading: MeasureReadingShape): string | null {
  if (!reading.symbol) return null;
  return formatQuantityWithUnit(reading.value, reading, {
    notation: readingNotation(reading),
  });
}

const NO_BREAK_SPACE = String.fromCharCode(0xa0);

/** An amount inside text that wraps: "12 oz" never splits across lines. */
export const unbroken = (amount: string): string =>
  amount.replaceAll(' ', NO_BREAK_SPACE);

/** A package's size in a caption that wraps. */
export function formatPackageSize(
  quantity: number | null | undefined,
  unit: UnitLabelSource | null | undefined,
): string {
  return unbroken(formatQuantityWithUnit(quantity, unit));
}

/**
 * Seeds a text field the user edits: a cooking fraction only where it equals the
 * value to `QUANTITY_DECIMALS` places, else the number rounded there, written with
 * the device's decimal separator.
 */
export function formatQuantityForInput(
  quantity: number | null | undefined,
  { notation = 'mixed' }: Pick<QuantityDisplayOptions, 'notation'> = {},
): string {
  if (quantity == null || !Number.isFinite(quantity)) return '';
  if (notation !== 'decimal' && !Number.isInteger(quantity)) {
    const fraction = cookingFraction(quantity);
    if (fraction) return fraction.toFraction(notation === 'mixed');
  }
  return formatQuantity(quantity);
}

/**
 * The canonical millilitre symbol is `mL`, and older rows spell it `ml`. The
 * comparison is case-insensitive because every casing of those two letters
 * means the same unit; `g` stays exact, since a capital `G` does not.
 */
const isMillilitre = (symbol: string): boolean => symbol.toLowerCase() === 'ml';

/**
 * Primary display, in the unit's own notation, with g→kg / mL→L upscaling:
 * 1500 g → "1.5 kg". Upscales by the canonical symbol; kg and L read the same
 * in every language.
 */
export function formatQuantityDisplay(
  quantity: number,
  unit?: ShownUnit | null,
): string {
  const notation = resolveQuantityNotation(unit?.isDisplayedAsFraction);
  return displayPhrase(
    quantity,
    unit?.symbol,
    unitLabel(unit, { quantity, notation }),
    notation,
  );
}

interface HeldAmount {
  quantity: number;
  /** The server's: null where it shows the amount as a number. */
  fraction?: string | null;
  unit?: UnitLabelSource | null;
}

/** A held amount as `formatQuantityWithUnit` writes a quantity: "3 lattine". */
export function formatAmountWithUnit(amount: HeldAmount): string {
  const notation = heldNotation(amount);
  const figure = formatQuantityForDisplay(amount.quantity, { notation });
  return `${figure} ${amountLabel(amount, notation)}`.trim();
}

/**
 * The fraction an amount shown in dozens reads as, for a write before the
 * server states it; null for a whole number of them.
 */
export function statedFraction(quantity: number): string | null {
  const figure = formatQuantityAsFraction(Math.abs(quantity));
  return (figure.includes('/') ? figure.split(' ').pop() : null) ?? null;
}

// Unknown (no `fraction` read) keeps the cooking form every quantity takes.
const heldNotation = (amount: HeldAmount): QuantityNotation =>
  amount.fraction === null ? 'decimal' : 'mixed';

/** The short form a held amount shows, agreeing with it. */
const amountLabel = (
  { quantity, unit }: HeldAmount,
  notation: QuantityNotation,
): string => unitLabel(unit, { quantity, notation });

function displayPhrase(
  quantity: number,
  symbol: string | null | undefined,
  label: string,
  notation?: QuantityNotation,
): string {
  if (quantity >= 1000 && symbol && (symbol === 'g' || isMillilitre(symbol))) {
    return `${formatQuantity(quantity / 1000)} ${symbol === 'g' ? 'kg' : 'L'}`;
  }
  return `${formatQuantityForDisplay(quantity, { notation })} ${label}`.trim();
}

/** A package size, as `formatQuantityDisplay` shows it; null when none is stated. */
export function formatNetWeightDisplay(
  netWeight?: number | null,
  netWeightUnit?: ShownUnit | null,
): string | null {
  if (!netWeight) return null;
  return formatQuantityDisplay(netWeight, netWeightUnit);
}
