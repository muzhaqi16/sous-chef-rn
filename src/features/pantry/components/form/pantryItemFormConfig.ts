import type { FieldNamesMarkedBoolean } from 'react-hook-form';
import { translateIn } from '#i18n';
import { object, string } from 'yup';
import type { UnitType } from '#domain/measure';
import { editedAmount } from '#entities/pantryItem/domain/editedAmount';
import {
  STORAGE_STATES,
  type ItemCondition,
  type StackWithUnit,
  type PantryItemChanges,
  type PickedName,
  type StorageState,
} from '#entities/pantryItem/domain/pantryItem';
import { ITEM_CONDITION_OPTIONS } from '#features/pantry/utils/itemEnumLabels';
import { fromDateKey, toDateKey } from '#domain/dateKey';
import { firstNonBlank } from '#domain/firstNonBlank';
import { formatQuantityForInput, unitLabel } from '#utils/formatQuantity';
import { formatNumberForInput } from '#utils/formatters/number';
import { parseDecimalInput } from '#utils/parseDecimalInput';
import {
  quantityCapMessage,
  withinQuantityCap,
} from '#utils/validation/common';
// Pages, order and label keys are the ADD form's, declared once in the catalog's
// public `ui/`. `PageName` is an IDENTIFIER, never a tab label — resolve it
// through `PAGE_LABEL_KEYS`. Only `TAB_FIELDS` below is this form's own.
import type { PageName } from '#features/catalog/ui/AddItemForm/fields';
import { parseFractionalInput } from '#utils/fractionUtils';

const t = translateIn('pantry');

/** The edit form's fields as typed: amounts as text, a pick by its id. */
export interface PantryItemFormValues {
  itemName?: string;
  brand?: string;
  /** The brand picked from the suggestions; blank for a typed one. */
  brandId?: string;

  quantityInput?: string;
  unit: string; // Tracking unit (for counting items)

  tags?: string[];

  minQuantity?: string;
  restockQuantity?: string;

  netWeight?: string;
  netWeightUnit?: string;
  netWeightUnitId?: string;

  storageState: StorageState;
  condition: ItemCondition;
  location: string;
  /** The location picked from the home's; blank for a typed one. */
  locationId?: string;
  expirationDate?: Date;
  notes: string;
}

/** react-hook-form's `formState.dirtyFields` for this form. */
export type PantryItemFormDirty = Partial<
  Readonly<FieldNamesMarkedBoolean<PantryItemFormValues>>
>;

/** The unit the amount is counted in, as picked or as the stack holds it. */
export interface UnitSelection {
  id: string | null;
  name: string | null;
  symbol: string | null;
  type: UnitType | null;
}

export const emptyUnitSelection: UnitSelection = {
  id: null,
  name: null,
  symbol: null,
  type: null,
};

type FieldName = keyof PantryItemFormValues;

/** The resolver's context: the amount the form was seeded with. */
export interface EditItemContext {
  quantitySeed?: string;
}

// yup types a test's sibling values as `any`; these are the ones the rules read.
type NetWeightSiblings = Partial<
  Pick<PantryItemFormValues, 'netWeight' | 'netWeightUnitId'>
>;

// Drives the per-tab error indicators on PageIndicator.
export const TAB_FIELDS: Record<PageName, readonly FieldName[]> = {
  Basics: ['itemName', 'brand'],
  Product: ['netWeight', 'netWeightUnit'],
  Storage: ['storageState', 'condition', 'location', 'expirationDate', 'notes'],
  Inventory: ['quantityInput', 'unit', 'minQuantity', 'restockQuantity'],
};

// The SAME message keys as `addPantryItemFormConfig.ts`, so the two cannot drift.
export const editItemSchema = object({
  itemName: string(),
  // The submit parses it with the same reader, so text it cannot read never gets there.
  quantityInput: string()
    .required(() => t('errors.invalidQuantity'))
    .test(
      'parseable',
      () => t('errors.invalidQuantity'),
      value => !value || parseFractionalInput(value) !== null,
    )
    // Only an amount being sent is judged: an empty stack seeded "0" stays
    // editable, but an amount changed to nothing left is refused.
    .test(
      'positive',
      () => t('errors.invalidQuantity'),
      (value, test) => {
        const seed: unknown = test.options.context?.quantitySeed;
        if (!value || value === seed) return true;
        const parsed = parseFractionalInput(value);
        return parsed === null || parsed > 0;
      },
    )
    .test('quantity-cap', quantityCapMessage, (value, test) => {
      const seed: unknown = test.options.context?.quantitySeed;
      return value === seed || withinQuantityCap(value);
    }),
  unit: string(), // Tracking unit
  minQuantity: string(),
  restockQuantity: string(),
  // All-or-nothing: `usePantryItemSubmission` drops the weight unless BOTH a
  // value and a resolved unit id are present, so not refusing the half-filled
  // pair discards what the user typed with nothing reported.
  netWeight: string().test(
    'net-weight-needs-value',
    () => t('errors.field.netWeight'),
    (value, context: { parent: NetWeightSiblings }) => {
      if ((value ?? '').trim()) return true;
      return !context.parent.netWeightUnitId;
    },
  ),
  // Typed text passes: the submit resolves it to a unit, and reports on this
  // field when it can't.
  netWeightUnit: string().test(
    'net-weight-needs-unit',
    () => t('labels.pleaseSelectAUnitForTheNetWeight'),
    (value, context: { parent: NetWeightSiblings }) => {
      const weight = (context.parent.netWeight ?? '').trim();
      if (!weight) return true;
      return (
        Boolean(context.parent.netWeightUnitId) || Boolean((value ?? '').trim())
      );
    },
  ),
  netWeightUnitId: string(),
  storageState: string().oneOf(STORAGE_STATES),
  condition: string().oneOf(ITEM_CONDITION_OPTIONS),
  location: string(),
  notes: string(),
  brand: string(),
});

/** What the form opens on: the stack as the device holds it. */
type FilledFrom = Pick<
  StackWithUnit,
  | 'name'
  | 'quantity'
  | 'unit'
  | 'displayAmount'
  | 'displayUnit'
  | 'minQuantity'
  | 'restockQuantity'
  | 'brandName'
  | 'netWeight'
  | 'netWeightUnit'
  | 'storageState'
  | 'condition'
  | 'storageLocationName'
  | 'expiresOn'
  | 'storageNotes'
  | 'tags'
>;

// A `decimal-pad` field: its keypad has no `/`, so it is seeded without one.
const decimalQuantityInput = (value: number | null): string =>
  formatQuantityForInput(value, { notation: 'decimal' });

/**
 * The form as it opens on a stack: the amount as the stack reads (1 doz), and
 * the size as stored, never as a reading rounds it, so a save that leaves it
 * untouched leaves it as it was.
 */
export function pantryItemFormValues(item: FilledFrom): PantryItemFormValues {
  const edited = editedAmount(item);
  return {
    itemName: item.name,
    quantityInput: formatQuantityForInput(edited.quantity) || '1',
    unit: unitLabel(edited.unit),
    minQuantity: decimalQuantityInput(item.minQuantity),
    restockQuantity: decimalQuantityInput(item.restockQuantity),
    brand: item.brandName ?? '',
    brandId: '',
    netWeight: formatNumberForInput(item.netWeight),
    netWeightUnit: unitLabel(item.netWeightUnit),
    netWeightUnitId: item.netWeightUnit?.id ?? '',
    storageState: item.storageState,
    condition: item.condition,
    location: item.storageLocationName ?? '',
    locationId: '',
    expirationDate: item.expiresOn ? fromDateKey(item.expiresOn) : undefined,
    notes: item.storageNotes ?? '',
    tags: [...item.tags],
  };
}

const amountOrNull = (text: string | undefined) =>
  text ? parseDecimalInput(text) : null;

const anyChanged = (...flags: (boolean | undefined)[]) => flags.some(Boolean);

/** A pick by its id, else the typed name; null when both are blank. */
function pickedOrTyped(
  id: string | undefined,
  typed: string | undefined,
): PickedName | null {
  const picked = firstNonBlank(id) ?? null;
  const name = (typed ?? '').trim();
  return picked || name ? { id: picked, name } : null;
}

// A value goes with the unit it was typed in: the field opens in the reading
// shown (3 lb), and a bare 2.5 would land in the stack's own unit (2.5 g). The
// API refuses a unit with no value, so a unit goes alone only to clear it.
function packageSizeChanges(
  values: PantryItemFormValues,
  dirty: PantryItemFormDirty,
): Pick<PantryItemChanges, 'netWeight' | 'netWeightUnitId'> {
  const unitDirty = anyChanged(dirty.netWeightUnit, dirty.netWeightUnitId);
  if (!dirty.netWeight && !unitDirty) return {};
  const netWeight = amountOrNull(values.netWeight);
  const unitId = firstNonBlank(values.netWeightUnitId);
  if (unitId) {
    if (netWeight !== null) return { netWeight, netWeightUnitId: unitId };
    return dirty.netWeight ? { netWeight: null } : {};
  }
  return {
    ...(dirty.netWeight && { netWeight }),
    ...(unitDirty && { netWeightUnitId: null }),
  };
}

/**
 * What a save changes: each field the person changed, in the app's values. The
 * amount and its unit are their own writes, so neither is here.
 */
export function pantryItemChanges(
  values: PantryItemFormValues,
  dirty: PantryItemFormDirty,
): PantryItemChanges {
  return {
    ...(dirty.itemName && { name: values.itemName }),
    ...(anyChanged(dirty.brand, dirty.brandId) && {
      brand: pickedOrTyped(values.brandId, values.brand),
    }),
    ...(dirty.storageState && { storageState: values.storageState }),
    ...(dirty.condition && { condition: values.condition }),
    ...(anyChanged(dirty.location, dirty.locationId) && {
      location: pickedOrTyped(values.locationId, values.location),
    }),
    ...(dirty.notes && { storageNotes: values.notes }),
    ...(dirty.expirationDate && {
      expiresOn: values.expirationDate
        ? toDateKey(values.expirationDate)
        : null,
    }),
    ...(dirty.tags && { tags: values.tags ?? [] }),
    ...(dirty.minQuantity && {
      minQuantity: amountOrNull(values.minQuantity),
    }),
    ...(dirty.restockQuantity && {
      restockQuantity: amountOrNull(values.restockQuantity),
    }),
    ...packageSizeChanges(values, dirty),
  };
}
