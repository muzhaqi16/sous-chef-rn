import { string, ValidationError, type Schema } from 'yup';
import type { FieldErrors, FieldValues } from 'react-hook-form';
import { requirePlatform } from '#platform/install';
import { logger } from '#utils/environment';
import { t, type TranslationKey } from '#i18n';
import { parseFractionalInput } from '#utils/fractionUtils';
import { parseDecimalInput } from '#utils/parseDecimalInput';
import { formatDecimal } from '#utils/formatters/number';
import { MAX_MONEY, MAX_QUANTITY, MAX_TAG_LENGTH } from '#domain/entryLimits';

/**
 * A rule's message. Schemas are built once at module scope, so a message
 * resolved eagerly would freeze whichever language was active at import time;
 * yup calls this when the rule fails, after any language change.
 */
export const lazyMessage =
  (key: TranslationKey<'common'>, options?: Record<string, unknown>) =>
  (): string =>
    t(key, options);

// --- shared helpers ----------------------------------------------------------

export function normalizeSmartPunctuation(
  value: string | undefined,
): string | undefined {
  if (!value) return value;
  return value
    .replace(/[‘’‚‛]/g, "'")
    .replace(/[“”„‟]/g, '"')
    .replace(/[–—]/g, '-');
}

/**
 * A typed name, cleaned rather than refused, as the API stores an item's: a
 * control character dropped (a space if it was whitespace), ends trimmed, each
 * run of whitespace one space. Smart punctuation is mapped too, since the API's
 * matching tells ’ from '.
 */
export function cleanName(value: string | undefined): string | undefined {
  const mapped = normalizeSmartPunctuation(value);
  if (!mapped) return mapped;
  return mapped
    .replace(/\p{Cc}/gu, char => (/\s/u.test(char) ? ' ' : ''))
    .trim()
    .replace(/\s+/g, ' ');
}

/** The API's caps on a name once cleaned, as each input's description states. */
export const MAX_ITEM_NAME_LENGTH = 128;
export const MAX_PERSON_NAME_LENGTH = 255;
const MAX_HOME_NAME_LENGTH = 100;

/**
 * An item name as the API takes it: any text, cleaned, then required and at
 * most `MAX_ITEM_NAME_LENGTH`. `required` is the caller's own message.
 */
export const itemNameText = (required: () => string) =>
  string()
    .transform(cleanName)
    .required(required)
    .max(
      MAX_ITEM_NAME_LENGTH,
      lazyMessage('errors.nameTooLong', { max: MAX_ITEM_NAME_LENGTH }),
    );

/**
 * A home name as the API takes it (CreateHomeInput, UpdateHomeInput): any
 * text, cleaned, then required and at most `MAX_HOME_NAME_LENGTH`.
 */
export const homeNameRule = string()
  .transform(cleanName)
  .required(lazyMessage('errors.homeNameRequired'))
  .max(
    MAX_HOME_NAME_LENGTH,
    lazyMessage('errors.nameTooLong', { max: MAX_HOME_NAME_LENGTH }),
  );

/** Free text as the API takes it, trimmed: at most `max` characters. */
export const textUpTo = (max: number) =>
  string()
    .defined()
    .trim()
    .max(max, lazyMessage('errors.textTooLong', { max }));

/** The message `rule` gives `value`, or null when it passes: a field checked on its own. */
export function fieldError(rule: Schema, value: unknown): string | null {
  try {
    rule.validateSync(value);
    return null;
  } catch (error) {
    if (error instanceof ValidationError) return error.message;
    throw error;
  }
}

/**
 * A form's invalid-submit handler. A message under a field is silent to a
 * screen reader, so the first one is spoken; React Hook Form focuses the first
 * field in error that registered a ref.
 */
export function reportValidationErrors(errors: FieldErrors<FieldValues>) {
  const entries = Object.entries(errors);
  const fields = entries
    .map(([key, err]) => {
      const message = err?.message;
      return `${key}: ${typeof message === 'string' ? message : 'undefined'}`;
    })
    .join(', ');
  logger.warn('Form validation failed:', fields);

  const [first] = entries;
  const message = first?.[1]?.message;
  if (typeof message === 'string') {
    requirePlatform('screenReader').announce(message);
  }
}

// --- shared rules ------------------------------------------------------------

// The API's EmailAddress scalar (zod's format, at most 254 characters) refuses
// before any resolver, with no field for the message, so every email field
// holds this line; yup's `.email()` passes `a@b` and `a..b@c.com`.
const EMAIL_ADDRESS =
  /^(?!\.)(?!.*\.\.)[\w'+.-]*[\w+-]@([A-Za-z0-9][A-Za-z0-9-]*\.)+[A-Za-z]{2,}$/;

export const isEmailAddress = (value: string | undefined): boolean =>
  !value || (value.length <= 254 && EMAIL_ADDRESS.test(value));

export const emailRule = string()
  .test('email', lazyMessage('commonValidation.emailInvalid'), isEmailAddress)
  .required(lazyMessage('commonValidation.emailRequired'));

// Sign-in reads back a password the user ALREADY has, so no policy rule: like
// the server's login schema, only non-empty plus the 72 cap, which no stored
// password can exceed.
const PASSWORD_MAX = 72;
const NEW_PASSWORD_MIN = 8;

export const passwordRule = string()
  .required(lazyMessage('commonValidation.passwordRequired'))
  .max(PASSWORD_MAX, lazyMessage('commonValidation.passwordMax'));

/**
 * UTF-8 BYTES, not `String.length`, which under-counts non-ASCII and would pass
 * the accented and non-Latin text the server refuses. Counted from code
 * points, so no `TextEncoder` is needed.
 */
function utf8ByteLength(value: string): number {
  let bytes = 0;
  for (const char of value) {
    const point = char.codePointAt(0) ?? 0;
    if (point < 0x80) bytes += 1;
    else if (point < 0x800) bytes += 2;
    else if (point < 0x10000) bytes += 3;
    else bytes += 4;
  }
  return bytes;
}

// The server's policy for a password being SET, checked here so the user is
// told which rule they missed instead of a generic refusal. The 72 cap holds
// in characters and in UTF-8 bytes.
export const newPasswordRule = string()
  .required(lazyMessage('commonValidation.passwordRequired'))
  .min(NEW_PASSWORD_MIN, lazyMessage('commonValidation.passwordMin'))
  .max(PASSWORD_MAX, lazyMessage('commonValidation.passwordMax'))
  .test(
    'passwordBytes',
    lazyMessage('commonValidation.passwordMaxBytes'),
    value => utf8ByteLength(value) <= PASSWORD_MAX,
  )
  .matches(/[a-z]/, lazyMessage('commonValidation.passwordLowercase'))
  .matches(/[A-Z]/, lazyMessage('commonValidation.passwordUppercase'))
  .matches(/[0-9]/, lazyMessage('commonValidation.passwordNumber'));

/** The same policy for iOS's password generator, so a suggested one passes. */
export const NEW_PASSWORD_RULES = `minlength: ${NEW_PASSWORD_MIN}; maxlength: ${PASSWORD_MAX}; required: lower; required: upper; required: digit;`;

// A first or last name in any script ("José", "李"), cleaned rather than refused.
export const nameRule = string()
  .transform(cleanName)
  .max(
    MAX_PERSON_NAME_LENGTH,
    lazyMessage('errors.nameTooLong', { max: MAX_PERSON_NAME_LENGTH }),
  );

/** Refused past the API's cap, which it states in the device's numerals. */
export const quantityCapMessage = (): string =>
  t('errors.quantityTooLarge', { max: formatDecimal(MAX_QUANTITY) });

/** What a quantity field reads, within the cap; text it cannot read passes here. */
export const withinQuantityCap = (value: string | null | undefined): boolean =>
  (parseFractionalInput(value ?? '') ?? 0) <= MAX_QUANTITY;

// A quantity takes a fraction ("1 1/4") as readily as a decimal, so the rule
// runs on what `parseFractionalInput` reads — a regex restating its grammar
// drifts from it (one took only `.`, and `2,5` became unreachable).
export const quantityRule = (
  refusal: () => string,
  { allowZero = false }: { allowZero?: boolean } = {},
) =>
  string()
    .defined()
    .test('quantity', refusal, value => {
      const parsed = parseFractionalInput(value);
      if (parsed === null || Number.isNaN(parsed)) return false;
      return allowZero ? parsed >= 0 : parsed > 0;
    })
    .test('quantity-cap', quantityCapMessage, withinQuantityCap);

/** An amount a form may leave blank; typed, it reads as one `accepts` takes. */
export const optionalAmountRule = (
  refusal: () => string,
  accepts: (amount: number) => boolean,
) =>
  string()
    .defined()
    .test('amount', refusal, value => {
      if (!value.trim()) return true;
      const parsed = parseFractionalInput(value);
      return parsed !== null && accepts(parsed);
    });

/** The most GraphQL's `Int` holds. */
const MAX_INT = 2_147_483_647;

/** A whole number within bounds, for a field the API takes as an `Int`; blank passes. */
export const wholeNumberRule = (
  refusal: () => string,
  { min, max = MAX_INT }: { min: number; max?: number },
) =>
  optionalAmountRule(
    refusal,
    amount => Number.isInteger(amount) && amount >= min && amount <= max,
  );

/** Servings the API takes as an `Int`; blank takes what the form falls back to. */
export const wholeServingsRule = wholeNumberRule(
  lazyMessage('errors.field.servingsMade'),
  { min: 1 },
);

// An amount paid: null when blank (unstated), undefined when unusable, as a
// negative one is.
export const parseMoneyInput = (value: string): number | null | undefined => {
  if (!value.trim()) return null;
  const parsed = parseDecimalInput(value);
  return parsed >= 0 ? parsed : undefined;
};

export const optionalMoneyRule = (refusal: () => string) =>
  string()
    .defined()
    .test('money', refusal, value => parseMoneyInput(value) !== undefined)
    .test(
      'money-cap',
      () => t('errors.amountTooLarge', { max: formatDecimal(MAX_MONEY) }),
      value => (parseMoneyInput(value) ?? 0) <= MAX_MONEY,
    );

/** Split a comma-separated tag field into its trimmed, non-blank tags. */
export const parseCommaTags = (raw: string): string[] =>
  raw
    .split(',')
    .map(tag => tag.trim())
    .filter(Boolean);

/** The text a tag field shows, whether it holds its list or what was typed. */
export const tagFieldText = (value: unknown): string => {
  if (Array.isArray(value)) return value.join(', ');
  return typeof value === 'string' ? value : '';
};

/** The tags a tag field holds: a list as it is, typed text split. */
export const tagFieldList = (value: unknown): string[] =>
  Array.isArray(value)
    ? value.filter((tag): tag is string => typeof tag === 'string')
    : parseCommaTags(tagFieldText(value));

/** A comma-separated tag field, held to the API's count and length. */
export const commaTagsRule = (max: number) =>
  string()
    .defined()
    .test(
      'tags-count',
      lazyMessage('errors.tagsTooMany', { max }),
      value => parseCommaTags(value).length <= max,
    )
    .test(
      'tag-length',
      lazyMessage('errors.tagTooLong', { max: MAX_TAG_LENGTH }),
      value => parseCommaTags(value).every(tag => tag.length <= MAX_TAG_LENGTH),
    );

// A measure such as a package size: a decimal above zero, never a fraction.
export const positiveDecimalRule = (
  refusal: () => string,
  { optional = false }: { optional?: boolean } = {},
) =>
  string()
    .defined()
    .test('positive-decimal', refusal, value => {
      if (optional && !value.trim()) return true;
      const parsed = parseDecimalInput(value);
      return !Number.isNaN(parsed) && parsed > 0;
    });

/** A package size: above zero, and stated whenever its unit is. */
export const netWeightRule = positiveDecimalRule(
  lazyMessage('errors.invalidQuantity'),
  { optional: true },
).test(
  'net-weight-needs-value',
  lazyMessage('errors.field.netWeight'),
  (value, context: { parent: { netWeightUnitId?: string | null } }) =>
    Boolean(value.trim()) || !context.parent.netWeightUnitId,
);
