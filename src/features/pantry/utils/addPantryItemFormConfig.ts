import { object, string, date, mixed, type ObjectSchema } from 'yup';
import { translateIn } from '#i18n';
import {
  itemNameText,
  optionalMoneyRule,
  quantityRule,
} from '#utils/validation/common';
import { UNIT_TYPES, type UnitType } from '#domain/measure';
import {
  STORAGE_STATES,
  type ItemCondition,
  type StorageState,
} from '#entities/pantryItem/domain/pantryItem';
import {
  ACQUISITION_METHOD_OPTIONS,
  ITEM_CONDITION_OPTIONS,
  type OfferedAcquisitionMethod,
} from '#features/pantry/utils/itemEnumLabels';
import {
  isPickedWhenSized,
  isWholeWhenSized,
  packageContentsFields,
} from '#features/catalog/hooks/packageContentsRules';
import {
  stockLevelRule,
  stocksPastAlert,
  stockUpBelowAlert,
} from '#features/pantry/utils/stockLevelRule';
import type { AddPantryItemFormData } from '#features/pantry/types';

const t = translateIn('pantry');

// Shape, defaults and validation for the four-page Add-to-Pantry sheet.
// Validation renders ON the field; `usePantryItemSubmission` only submits.

/** Which page each validated field lives on, so a failure can navigate to it. */
export const FIELD_PAGE: Partial<Record<keyof AddPantryItemFormData, number>> =
  {
    itemName: 0,
    quantityInput: 1,
    unitId: 1,
    sizeInput: 1,
    sizeUnitId: 1,
    minQuantity: 3,
    restockQuantity: 3,
    costPerUnit: 3,
  };

export const addPantryItemDefaults = (
  prefilledItemName: string,
): AddPantryItemFormData => ({
  itemName: prefilledItemName,
  brand: '',
  category: '',
  expirationDate: null,
  storageState: null,
  quantityInput: '1',
  unit: '',
  unitId: null,
  unitType: null,
  sizeInput: '',
  sizeUnitDisplay: '',
  sizeUnitId: null,
  sizeUnitType: null,
  storageLocation: '',
  selectedStorageLocationId: null,
  storageNotes: '',
  condition: 'GOOD',
  tags: '',
  minQuantity: '',
  restockQuantity: '',
  storeName: '',
  storeId: null,
  costPerUnit: '',
  acquisitionMethod: 'PURCHASED',
});

export const addPantryItemSchema: ObjectSchema<AddPantryItemFormData> = object({
  itemName: itemNameText(() => t('errors.itemNameRequired')),
  quantityInput: quantityRule(() => t('errors.invalidQuantity'))
    .trim()
    .test(
      'whole-packages',
      () => t('packageSize.wholePackages'),
      (value, context: { parent: AddPantryItemFormData }) =>
        isWholeWhenSized(
          value,
          context.parent.unitType,
          context.parent.sizeInput,
        ),
    ),
  ...packageContentsFields,
  sizeUnitId: string()
    .nullable()
    .defined()
    .test(
      'size-unit-picked',
      () => t('packageSize.unitRequired'),
      (value, context: { parent: AddPantryItemFormData }) =>
        isPickedWhenSized(
          value,
          context.parent.unitType,
          context.parent.sizeInput,
        ),
    ),
  // Everything else is free-form; the mutation input builder handles shaping.
  brand: string().defined(),
  category: string().defined(),
  expirationDate: date().nullable().defined(),
  storageState: mixed<StorageState>()
    .oneOf(STORAGE_STATES)
    .nullable()
    .defined(),
  unit: string().defined(),
  // A typed unit neither the device nor the API names: the API refuses it.
  unitId: string()
    .nullable()
    .defined()
    .test(
      'unit-known',
      () => t('errors.unknownUnit'),
      (value, context: { parent: AddPantryItemFormData }) =>
        !!value || !context.parent.unit.trim(),
    ),
  unitType: mixed<UnitType>().oneOf(UNIT_TYPES).nullable().defined(),
  storageLocation: string().defined(),
  selectedStorageLocationId: string().nullable().defined(),
  storageNotes: string().defined(),
  condition: mixed<ItemCondition>().oneOf(ITEM_CONDITION_OPTIONS).defined(),
  tags: string().defined(),
  minQuantity: stockLevelRule,
  restockQuantity: stockLevelRule.test(
    'stocks-past-alert',
    stockUpBelowAlert,
    (value, context: { parent: AddPantryItemFormData }) =>
      stocksPastAlert(value, context.parent.minQuantity),
  ),
  storeName: string().defined(),
  storeId: string().nullable().defined(),
  costPerUnit: optionalMoneyRule(() => t('errors.invalidAmountPaid')),
  acquisitionMethod: mixed<OfferedAcquisitionMethod>()
    .oneOf(ACQUISITION_METHOD_OPTIONS)
    .defined(),
});
