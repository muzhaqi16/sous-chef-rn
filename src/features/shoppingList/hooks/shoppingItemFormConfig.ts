import { object, string, type TestContext } from 'yup';
import { translateIn } from '#i18n';
import { number } from '#utils/validation/number';
import {
  itemNameText,
  optionalMoneyRule,
  quantityCapMessage,
  withinQuantityCap,
} from '#utils/validation/common';
import { MAX_SHOPPING_NOTE_LENGTH } from '#features/shoppingList/domain/noteLimit';
import { parseFractionalInput } from '#utils/fractionUtils';

const t = translateIn('shoppingList');

/**
 * A line's stored quantity text the API took before it read only amounts
 * ("a pinch"): left untouched it is never sent, so it is never refused.
 */
const isStoredText = (value: string | undefined, { options }: TestContext) => {
  const context: Partial<{ quantitySeed: string | null }> | undefined =
    options.context;
  const seed = context?.quantitySeed;
  return seed != null && value === seed;
};

/**
 * Shape, defaults and validation for the shopping-list item form. Shared by the
 * `AddEditItem` screen and the `AddToShoppingListSheet` details step, so the two
 * cannot drift on what is required or on what the message says.
 */

// yup types a test's sibling values as `any`; these are the ones the rules read.
interface NetWeightSiblings {
  netWeight?: string | null;
  netWeightUnitId?: string | null;
}

export type ShoppingItemFormData = {
  itemName: string;
  quantityInput: string;
  unit: string;
  selectedUnitId: string | null;
  notes: string;
  category: string;
  estimatedPrice: string;
  /** Priority Int (0 low, 1 medium, 2 high); see shoppingList/utils/priority. */
  priority: number;
  /** Preferred store (storePrefs.preferredStoreId). */
  storeId: string | null;
  /** Display label for `storeId`, never sent on its own — excluded from dirty tracking. */
  storeName: string;
  /** Brand as typed; `brandId` is set only by picking a suggestion. */
  brand: string;
  brandId: string | null;
  /** Package size (net weight) as typed, plus its unit. */
  netWeight: string;
  netWeightUnit: string;
  netWeightUnitId: string | null;
};

export const SHOPPING_ITEM_DEFAULTS: ShoppingItemFormData = {
  itemName: '',
  quantityInput: '1',
  unit: '',
  selectedUnitId: null,
  notes: '',
  category: '',
  estimatedPrice: '',
  priority: 0,
  storeId: null,
  storeName: '',
  brand: '',
  brandId: null,
  netWeight: '',
  netWeightUnit: '',
  netWeightUnitId: null,
};

// `storeName` is the display label for `storeId`, never sent on its own, so a
// change to it must not mark the form dirty.
export const DIRTY_TRACKED_FIELDS: readonly string[] = Object.keys(
  SHOPPING_ITEM_DEFAULTS,
).filter(field => field !== 'storeName');

export const shoppingItemSchema = object({
  itemName: itemNameText(() => t('errors.itemNameRequired')),
  // The API reads only an amount: "2", "0.5", "1/3" or "1 1/4".
  quantityInput: string()
    .trim()
    .required(() => t('shoppingListScreens.pleaseEnterQuantity'))
    .test(
      'quantity',
      () => t('errors.quantityFormat'),
      (value, test) =>
        isStoredText(value, test) || (parseFractionalInput(value) ?? 0) > 0,
    )
    .test(
      'quantity-cap',
      quantityCapMessage,
      (value, test) => isStoredText(value, test) || withinQuantityCap(value),
    ),
  unit: string(),
  selectedUnitId: string().nullable(),
  notes: string().max(MAX_SHOPPING_NOTE_LENGTH, () =>
    t('errors.notesTooLong', { max: MAX_SHOPPING_NOTE_LENGTH }),
  ),
  category: string(),
  estimatedPrice: optionalMoneyRule(() =>
    t('shoppingListScreens.invalidEstimatedPrice'),
  ),
  priority: number(),
  storeId: string().nullable(),
  storeName: string(),
  brand: string(),
  brandId: string().nullable(),
  // Net weight is ALL-OR-NOTHING in both directions: `netWeight` and
  // `netWeightUnitId` are either both set or both empty — either half alone is
  // dropped by both submit paths. Each direction reports on the field to fill.
  netWeight: string().test(
    'net-weight-needs-value',
    () => t('errors.field.netWeight'),
    (value, context: { parent: NetWeightSiblings }) => {
      if ((value ?? '').trim()) return true;
      return !context.parent.netWeightUnitId;
    },
  ),
  // Satisfied by `netWeightUnitId` alone: the package size goes by unit id, as a
  // symbol or name the API does not hold creates a count unit, never a weight.
  netWeightUnit: string().test(
    'net-weight-needs-unit',
    () => t('labels.pleaseSelectAUnitForTheNetWeight'),
    (_value, context: { parent: NetWeightSiblings }) => {
      const weight = (context.parent.netWeight ?? '').trim();
      if (!weight) return true;
      return Boolean(context.parent.netWeightUnitId);
    },
  ),
  netWeightUnitId: string().nullable(),
});
