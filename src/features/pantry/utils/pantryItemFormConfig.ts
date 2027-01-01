import type { FieldNamesMarkedBoolean } from 'react-hook-form';
import { translateIn } from '#i18n';
import { object, string } from 'yup';
import {
  editedAmount,
  stockLevels,
} from '#entities/pantryItem/domain/editedAmount';
import {
  STORAGE_STATES,
  type ItemCondition,
  type StackWithUnit,
  type PantryItemChanges,
  type PickedName,
  type StorageState,
} from '#entities/pantryItem/domain/pantryItem';
import { ITEM_CONDITION_OPTIONS } from '#features/pantry/utils/itemEnumLabels';
import {
  stockLevelRule,
  stocksPastAlert,
  stockUpBelowAlert,
} from '#features/pantry/utils/stockLevelRule';
import { fromDateKey, toDateKey } from '#domain/dateKey';
import { firstNonBlank } from '#domain/firstNonBlank';
import { formatQuantityForInput, unitLabel } from '#utils/formatQuantity';
import { formatNumberForInput } from '#utils/formatters/number';
import { parseDecimalInput } from '#utils/parseDecimalInput';
import {
  itemNameText,
  netWeightRule,
  quantityCapMessage,
  withinQuantityCap,
} from '#utils/validation/common';
// Pages, order and label keys are the ADD form's, declared once in the catalog's
// `domain/`. `PageName` is an IDENTIFIER, never a tab label — resolve it
// through `PAGE_LABEL_KEYS`. Only `TAB_FIELDS` below is this form's own.
import { PAGES, type PageName } from '#features/catalog/domain/itemForm';
import { parseFractionalInput } from '#utils/fractionUtils';

const t = translateIn('pantry');

/** The edit form's fields as typed: amounts as text, a pick by its id. */
export interface PantryItemFormValues {
  itemName?: string;
  brand?: string;
  /** The brand picked from the suggestions; blank for a typed one. */
  brandId?: string;

  /** What there is in the unit moved to; blank while the unit stays. */
  quantityInput?: string;
  unit: string; // Tracking unit (for counting items)
  /** The unit picked, or the stack's own; blank for a typed one. */
  unitId?: string;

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

type FieldName = keyof PantryItemFormValues;

// yup types a test's sibling values as `any`; these are the ones the rules read.
type NetWeightSiblings = Partial<
  Pick<PantryItemFormValues, 'netWeight' | 'netWeightUnitId'>
>;

/** What the schema reads beyond the form (`useForm`'s `context`): the levels as held. */
export type PantryItemFormContext = Partial<
  Pick<PantryItemFormValues, 'minQuantity' | 'restockQuantity'>
>;

interface StockUpContext {
  parent: Pick<PantryItemFormValues, 'minQuantity'>;
  options: { context?: PantryItemFormContext };
}

// Drives the per-tab error indicators on PageIndicator.
export const TAB_FIELDS: Record<PageName, readonly FieldName[]> = {
  Basics: ['itemName', 'brand'],
  Product: ['netWeight', 'netWeightUnit'],
  Storage: ['storageState', 'condition', 'location', 'expirationDate', 'notes'],
  Inventory: ['quantityInput', 'unit', 'minQuantity', 'restockQuantity'],
};

/**
 * The tab to show once a save is refused over `fields`: the one open, where it
 * holds one of them, else the first that does.
 */
export function tabToFix(fields: readonly string[], open: number): number {
  const refused = PAGES.flatMap((page, index) =>
    TAB_FIELDS[page].some(name => fields.includes(name)) ? [index] : [],
  );
  return refused.includes(open) ? open : refused[0] ?? open;
}

// The SAME message keys as `addPantryItemFormConfig.ts`, so the two cannot drift.
export const editItemSchema = object({
  itemName: itemNameText(() => t('errors.itemNameRequired')),
  // Blank, the stock is converted. The submit parses it with the same reader,
  // so text it cannot read never gets there.
  quantityInput: string()
    .test(
      'some-left',
      () => t('errors.invalidQuantity'),
      value => !value || (parseFractionalInput(value) ?? 0) > 0,
    )
    .test('quantity-cap', quantityCapMessage, withinQuantityCap),
  unit: string(), // Tracking unit
  unitId: string(),
  minQuantity: stockLevelRule,
  restockQuantity: stockLevelRule.test(
    'stocks-past-alert',
    stockUpBelowAlert,
    // Another client may set levels this refuses: a save that leaves them stands.
    (value, context: StockUpContext) => {
      const { minQuantity } = context.parent;
      const held = context.options.context;
      const isAsHeld =
        !!held &&
        value === held.restockQuantity &&
        minQuantity === held.minQuantity;
      return isAsHeld || stocksPastAlert(value, minQuantity);
    },
  ),
  // All-or-nothing: `usePantryItemSubmission` drops the weight unless BOTH a
  // value and a resolved unit id are present, so not refusing the half-filled
  // pair discards what the user typed with nothing reported.
  netWeight: netWeightRule,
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

/** The form with no stack read yet. */
export const EMPTY_FORM_VALUES: PantryItemFormValues = {
  itemName: '',
  brand: '',
  brandId: '',
  quantityInput: '',
  unit: '',
  unitId: '',
  minQuantity: '',
  restockQuantity: '',
  netWeight: '',
  netWeightUnit: '',
  netWeightUnitId: '',
  storageState: 'AMBIENT',
  condition: 'GOOD',
  location: '',
  locationId: '',
  notes: '',
};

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
 * The form as it opens on a stack: the unit as the stack reads (doz), and the
 * size as stored, never as a reading rounds it, so a save that leaves it
 * untouched leaves it as it was.
 */
export function pantryItemFormValues(item: FilledFrom): PantryItemFormValues {
  const { unit } = editedAmount(item);
  const levels = stockLevels(item);
  return {
    itemName: item.name,
    quantityInput: '',
    unit: unitLabel(unit),
    unitId: unit.id,
    minQuantity: decimalQuantityInput(levels.minQuantity),
    restockQuantity: decimalQuantityInput(levels.restockQuantity),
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

/** The low-stock levels a save changes, in the unit the form asked them in. */
export function stockLevelChanges(
  values: PantryItemFormValues,
  dirty: PantryItemFormDirty,
  levelUnitId: string,
): PantryItemChanges {
  if (!dirty.minQuantity && !dirty.restockQuantity) return {};
  return {
    levelUnitId,
    ...(dirty.minQuantity && {
      minQuantity: amountOrNull(values.minQuantity),
    }),
    ...(dirty.restockQuantity && {
      restockQuantity: amountOrNull(values.restockQuantity),
    }),
  };
}

/**
 * What a save changes: each field the person changed, in the app's values. The
 * amount, its unit and the stock levels are their own, so none is here.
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
    ...packageSizeChanges(values, dirty),
  };
}
