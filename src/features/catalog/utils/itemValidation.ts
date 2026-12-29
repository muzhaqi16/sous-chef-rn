import { string, array, object, boolean, type InferType } from 'yup';
import { translateIn } from '#i18n';
import { number } from '#utils/validation/number';
import {
  itemNameText,
  normalizeSmartPunctuation,
} from '#utils/validation/common';
import { parseDecimalInput } from '#utils/parseDecimalInput';
import type { KeyUnder } from '#i18n';
import { BASE_DIMENSIONS, ITEM_TYPES } from '#domain/items/createItemMapping';
import { STORAGE_STATES } from '#entities/pantryItem/domain/pantryItem';

const t = translateIn('catalog');

const msg =
  (
    key: KeyUnder<'itemValidation', 'catalog'>,
    options?: Record<string, unknown>,
  ) =>
  () =>
    t(`itemValidation.${key}`, options);

/**
 * yup's own number cast rejects "0,5", which a comma keypad types. Typed text is
 * read with the decimal parser instead; blank is absent, unreadable is `NaN`.
 */
const decimalText = (value: unknown, originalValue: unknown): unknown => {
  if (typeof originalValue !== 'string') return value;
  return originalValue.trim() === ''
    ? undefined
    : parseDecimalInput(originalValue);
};

// --- item-specific validation rules ------------------------------------------

// The API refuses no character in a name, so neither does the form: a catalog
// name such as "Cashew Splits R/s" must survive an edit.
export const itemNameRule = itemNameText(msg('nameRequired'));

// The API's bounds, so a catalog item's own values always pass.
const MAX_ITEM_DESCRIPTION_LENGTH = 5000;
const MAX_BRAND_NAME_LENGTH = 255;
const MAX_EDIT_NOTE_LENGTH = 1000;

// Ours, since the API bounds neither: a typo guard, past any real shelf life.
const MAX_SHELF_LIFE_YEARS = 100;
const MAX_SHELF_LIFE_DAYS = MAX_SHELF_LIFE_YEARS * 365;

// Description validation
export const descriptionRule = string()
  .max(
    MAX_ITEM_DESCRIPTION_LENGTH,
    msg('descriptionMax', { count: MAX_ITEM_DESCRIPTION_LENGTH }),
  )
  .optional();

// '' becomes undefined so `.optional()` applies; else `.min(8)` and `.matches()`
// refuse it and block every submit that didn't start from a scanned barcode.
export const upcRule = string()
  .transform((value: unknown) =>
    typeof value === 'string' && value.trim() === '' ? undefined : value,
  )
  .matches(/^[0-9]+$/, msg('upcDigits'))
  .min(8, msg('upcMin', { count: 8 }))
  .max(18, msg('upcMax', { count: 18 }))
  .optional();

export const skuRule = string()
  .max(50, msg('skuMax', { count: 50 }))
  .optional();

// URL validation
export const urlRule = string().url(msg('urlInvalid')).optional();

// Shelf life validation (in days)
export const shelfLifeDaysRule = number()
  .transform((value: unknown, originalValue: unknown) =>
    String(originalValue).trim() === '' ? undefined : value,
  )
  .typeError(msg('wholeNumber'))
  .integer(msg('wholeNumber'))
  .min(1, msg('shelfLifeMin'))
  .max(
    MAX_SHELF_LIFE_DAYS,
    msg('shelfLifeMax', { count: MAX_SHELF_LIFE_YEARS }),
  )
  .optional();

// Shelf life once opened validation (in days)
export const shelfLifeOpenedDaysRule = number()
  .transform((value: unknown, originalValue: unknown) =>
    String(originalValue).trim() === '' ? undefined : value,
  )
  .typeError(msg('wholeNumber'))
  .integer(msg('wholeNumber'))
  .min(1, msg('shelfLifeOpenedMin'))
  .max(
    MAX_SHELF_LIFE_DAYS,
    msg('shelfLifeOpenedMax', { count: MAX_SHELF_LIFE_YEARS }),
  )
  .optional();

// Category IDs validation
export const categoryIdsRule = array().of(string().required()).optional();

// Units array validation
export const unitsRule = array()
  .of(
    object({
      unitId: string().optional(),
      unitName: string().optional(),
      isDefault: boolean().default(false),
      packageSize: number()
        .typeError(msg('greaterThanZero'))
        .min(0.001, msg('greaterThanZero'))
        .optional(),
      contentUnitId: string().optional(),
      contentUnitName: string().optional(),
      packageDescription: string().optional(),
      conversionRatio: number()
        .typeError(msg('greaterThanZero'))
        .min(0.001, msg('greaterThanZero'))
        .optional(),
    }),
  )
  .optional();

// Vendor/Brand name validation
export const vendorRule = string()
  .max(
    MAX_BRAND_NAME_LENGTH,
    msg('vendorMax', { count: MAX_BRAND_NAME_LENGTH }),
  )
  .optional();

// An item's tags, which the API bounds neither in number nor in length.
// Transform handles the case where the form value is still a comma-separated
// string (onChange validation fires before the blur transform runs).
export const tagsRule = array()
  .transform((value: unknown, originalValue: unknown) => {
    if (typeof originalValue === 'string') {
      return originalValue
        .split(',')
        .map((tag: string) => tag.trim())
        .filter((tag: string) => tag.length > 0);
    }
    return value;
  })
  .of(string().trim())
  .optional();

// Selected images validation (for multi-image picker)
export const selectedImagesRule = array()
  .of(
    object({
      uri: string().required(),
      fileName: string().optional(),
      perspective: string()
        .oneOf([
          'front',
          'back',
          'left',
          'right',
          'top',
          'nutrition_label',
          'ingredient_list',
        ])
        .default('front'),
    }),
  )
  .optional();

// Edit reason validation (for suggest-edit flow)
export const editReasonRule = string()
  .max(
    MAX_EDIT_NOTE_LENGTH,
    msg('editReasonMax', { count: MAX_EDIT_NOTE_LENGTH }),
  )
  .optional();

/**
 * Floor for any free-text moderation reason a human acts on; the suggest-edit
 * note and the item report share it. The server only checks for emptiness, so
 * the minimum is ours: 10 characters turns away "fix" and "." .
 */
export const MIN_EDIT_REASON_LENGTH = 10;

export const editReasonRequiredRule = string()
  .transform(normalizeSmartPunctuation)
  .trim()
  .required(msg('editReasonRequired'))
  .min(
    MIN_EDIT_REASON_LENGTH,
    msg('editReasonMin', { count: MIN_EDIT_REASON_LENGTH }),
  )
  .max(
    MAX_EDIT_NOTE_LENGTH,
    msg('editReasonMax', { count: MAX_EDIT_NOTE_LENGTH }),
  );

// --- Create Item validation schema -------------------------------------------

export const createItemSchema = object({
  // Basic Information (required)
  name: itemNameRule,

  // Basic Information (optional)
  description: descriptionRule.nullable(),
  upc: upcRule,
  sku: skuRule,
  editReason: editReasonRule,
  // The store as typed, and the one picked; blank for a typed one.
  storeName: string().optional(),
  storeId: string().optional(),

  // Net Weights (manufacturer-provided, e.g., dual-label packaging)
  netWeights: array()
    .of(
      object({
        // A row the user left blank arrives as `NaN` — the number type rejects
        // it before `required` is reached, so the message has to be set here
        // too or yup's untranslated default reaches the screen.
        value: number()
          .transform(decimalText)
          .typeError(msg('netWeightValueRequired'))
          .min(0.001, msg('netWeightMin'))
          .required(msg('netWeightValueRequired')),
        unitName: string().required(msg('netWeightUnitRequired')),
        // The unit the user picked, carried so the server links it directly
        // instead of re-resolving the name.
        unitId: string().optional(),
      }),
    )
    .optional(),

  // Product Details
  type: string().oneOf(ITEM_TYPES).nullable().optional(),
  storageState: string().oneOf(STORAGE_STATES).nullable().optional(),
  shelfLifeDays: shelfLifeDaysRule,
  shelfLifeOpenedDays: shelfLifeOpenedDaysRule,
  // `''` is the picker's "none" option.
  baseDimension: string()
    .oneOf([...BASE_DIMENSIONS, ''])
    .nullable()
    .optional(),

  // Images
  imageUrl: urlRule,
  selectedImages: selectedImagesRule,

  // Brand Information
  brandId: string().optional(),
  vendor: vendorRule,

  // Categories
  categoryIds: categoryIdsRule,

  // Units
  units: unitsRule,

  // Metadata
  tags: tagsRule,

  // Boolean flags
  isFoodStampItem: boolean().optional(),
  isFsaEligible: boolean().optional(),
});

export type CreateItemFormData = InferType<typeof createItemSchema>;

/**
 * Create, plus a MANDATORY note: `CreateItemEditSuggestionInput.note` is `String!`
 * and the reviewer's only context. A direct edit (the viewer's own private
 * item) has no reviewer, so it keeps `createItemSchema`.
 */
export const suggestItemEditSchema = createItemSchema.shape({
  editReason: editReasonRequiredRule,
});
