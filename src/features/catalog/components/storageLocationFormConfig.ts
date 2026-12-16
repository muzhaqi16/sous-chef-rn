import { boolean, mixed, object, string, type ObjectSchema } from 'yup';
import type { KeyUnder } from '#i18n';
import type { Translate } from '#i18n/types';
import {
  STORAGE_STATES,
  type StorageState,
} from '#entities/pantryItem/domain/pantryItem';
import {
  STORAGE_TYPES,
  type StorageType,
} from '#entities/storageLocation/domain/storageLocation';
import { colors } from '#theme/foundations/colors';
import { lazyMessage } from '#utils/validation/common';
import { parseDecimalInput } from '#utils/parseDecimalInput';

/** One rule for a location's name, wherever a location is named. */
export const storageLocationNameRule = string()
  .trim()
  .required(lazyMessage('addStorageLocation.nameRequired'))
  .min(2, lazyMessage('commonValidation.nameMin'));

/** The location form's fields, as typed; the submit maps them to the API's. */
export interface StorageLocationFields {
  name: string;
  type: StorageType;
  parentLocationId: string | null;
  description: string;
  temperature: StorageState;
  color: string | null;
  isClimateControlled: boolean;
  capacity: string;
  capacityUnitText: string;
  isDefault: boolean;
}

export const storageLocationSchema: ObjectSchema<StorageLocationFields> =
  object({
    name: storageLocationNameRule,
    type: mixed<StorageType>().oneOf(STORAGE_TYPES).defined(),
    parentLocationId: string().nullable().defined(),
    description: string().defined(),
    temperature: mixed<StorageState>().oneOf(STORAGE_STATES).defined(),
    color: string().nullable().defined(),
    isClimateControlled: boolean().defined(),
    // Blank is no capacity; anything typed must read as an amount above zero.
    capacity: string()
      .defined()
      .test(
        'amount',
        lazyMessage('errors.invalidQuantity'),
        value => value.trim() === '' || parseDecimalInput(value) > 0,
      ),
    capacityUnitText: string().defined(),
    isDefault: boolean().defined(),
  });

type FormKey = KeyUnder<'storageLocationForm'>;

/** Keyed by the type, so a type the app gains fails to compile until labelled. */
export const STORAGE_TYPE_LABEL_KEYS: Record<StorageType, FormKey> = {
  REFRIGERATOR: 'typeRefrigerator',
  FREEZER: 'typeFreezer',
  PANTRY_SHELF: 'typePantryShelf',
  CABINET: 'typeCabinet',
  DRAWER: 'typeDrawer',
  COUNTER: 'typeCounter',
  BASEMENT: 'typeBasement',
  GARAGE: 'typeGarage',
  CLOSET: 'typeCloset',
  OUTDOOR: 'typeOutdoor',
  BOAT_STORAGE: 'typeBoatStorage',
  RV_STORAGE: 'typeRvStorage',
  CUSTOM: 'typeCustom',
};

export const STORAGE_TYPE_VALUES: Array<{ key: FormKey; value: StorageType }> =
  STORAGE_TYPES.map(value => ({
    key: STORAGE_TYPE_LABEL_KEYS[value],
    value,
  }));

export const TEMPERATURE_OPTION_VALUES: Array<{
  key: FormKey;
  value: StorageState;
}> = [
  { key: 'tempNone', value: 'NONE' },
  { key: 'tempAmbient', value: 'AMBIENT' },
  { key: 'tempRefrigerated', value: 'REFRIGERATED' },
  { key: 'tempFrozen', value: 'FROZEN' },
];

export const COLOR_PRESETS: Array<{ key: FormKey; value: string }> = [
  { key: 'colorRed', value: colors.locationSwatches.red },
  { key: 'colorPink', value: colors.locationSwatches.pink },
  { key: 'colorPurple', value: colors.locationSwatches.purple },
  { key: 'colorBlue', value: colors.locationSwatches.blue },
  { key: 'colorTeal', value: colors.locationSwatches.teal },
  { key: 'colorGreen', value: colors.locationSwatches.green },
  { key: 'colorOrange', value: colors.locationSwatches.orange },
  { key: 'colorBrown', value: colors.locationSwatches.brown },
  { key: 'colorGrey', value: colors.locationSwatches.grey },
  { key: 'colorIndigo', value: colors.locationSwatches.indigo },
];

const CAPACITY_UNIT_VALUES: Array<{ key: FormKey; value: string }> = [
  { key: 'capacityLiters', value: 'liters' },
  { key: 'capacityGallons', value: 'gallons' },
  { key: 'capacityCubicFeet', value: 'cubic_feet' },
  { key: 'capacityCubicMeters', value: 'cubic_meters' },
  { key: 'capacityItems', value: 'items' },
];

export const buildCapacityUnitOptions = (t: Translate) =>
  CAPACITY_UNIT_VALUES.map(opt => ({
    label: t(`storageLocationForm.${opt.key}`),
    value: opt.value,
  }));
