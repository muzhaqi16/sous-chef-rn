import { firstNonBlank } from '#domain/firstNonBlank';
import { boolean, mixed, object, string, type ObjectSchema } from 'yup';
import { translateIn } from '#i18n';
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
import { parseDecimalInput } from '#utils/parseDecimalInput';
import { formatNumberForInput } from '#utils/formatters/number';
import { textUpTo } from '#utils/validation/common';

const tGlobal = translateIn('catalog');

/** One rule for a location's name, wherever a location is named, as the API bounds it. */
export const storageLocationNameRule = textUpTo(255).required(() =>
  tGlobal('addStorageLocation.nameRequired'),
);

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
    description: textUpTo(1000),
    temperature: mixed<StorageState>().oneOf(STORAGE_STATES).defined(),
    color: string().nullable().defined(),
    isClimateControlled: boolean().defined(),
    // Blank is no capacity; anything typed must read as an amount above zero.
    capacity: string()
      .defined()
      .test(
        'amount',
        () => tGlobal('errors.invalidQuantity'),
        value => value.trim() === '' || parseDecimalInput(value) > 0,
      ),
    capacityUnitText: string().defined(),
    isDefault: boolean().defined(),
  });

/** The location the form edits, as far as it reads it. */
export interface StorageLocationInitialData {
  readonly id: string;
  readonly name: string;
  readonly type: StorageType;
  readonly capacity?: number | null;
  readonly capacityUnitText?: string | null;
  readonly color?: string | null;
  readonly description?: string | null;
  readonly isClimateControlled?: boolean;
  readonly isDefault?: boolean;
  readonly parentLocationId?: string | null;
  readonly storageState?: StorageState | null;
}

/** What a location's form saves. */
export interface StorageLocationFormValues {
  name: string;
  type: StorageType;
  parentLocationId: string | null;
  description: string | null;
  storageState: StorageState | null;
  color: string | null;
  isClimateControlled: boolean | null;
  capacity: number | null;
  capacityUnitText: string | null;
  /** Absent when editing the current default, which this form cannot unset. */
  isDefault?: boolean | null;
}

/** The fields as the form opens; a blank stored colour reads as "no colour". */
export const storageLocationDefaults = (
  edited: StorageLocationInitialData | null | undefined,
): StorageLocationFields => ({
  name: edited?.name ?? '',
  type: edited?.type ?? 'PANTRY_SHELF',
  parentLocationId: edited?.parentLocationId ?? null,
  description: edited?.description ?? '',
  temperature: edited?.storageState ?? 'NONE',
  color: firstNonBlank(edited?.color) ?? null,
  isClimateControlled: edited?.isClimateControlled ?? false,
  capacity: formatNumberForInput(edited?.capacity),
  capacityUnitText: edited?.capacityUnitText ?? '',
  isDefault: edited?.isDefault ?? false,
});

/** What the fields save over the location `edited`, if one is. */
export function statedStorageLocation(
  fields: StorageLocationFields,
  edited: StorageLocationInitialData | null | undefined,
): StorageLocationFormValues {
  const capacity = parseDecimalInput(fields.capacity);
  return {
    name: fields.name,
    type: fields.type,
    parentLocationId: fields.parentLocationId,
    description: fields.description.trim() || null,
    storageState: fields.temperature !== 'NONE' ? fields.temperature : null,
    color: fields.color,
    // `null` reads as "unchanged" to the API, so an unticked box sends false.
    isClimateControlled: fields.isClimateControlled,
    capacity: capacity > 0 ? capacity : null,
    capacityUnitText: fields.capacityUnitText || null,
    // The API refuses unsetting the current default: it moves only by
    // another location taking it, so the current default states nothing.
    ...(edited?.isDefault ? {} : { isDefault: fields.isDefault }),
  };
}

type FormKey = KeyUnder<'storageLocationForm', 'catalog'>;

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

export const TEMPERATURE_OPTION_VALUES: readonly StorageState[] = [
  'NONE',
  'AMBIENT',
  'REFRIGERATED',
  'FROZEN',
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

export const buildCapacityUnitOptions = (t: Translate<'catalog'>) =>
  CAPACITY_UNIT_VALUES.map(opt => ({
    label: t(`storageLocationForm.${opt.key}`),
    value: opt.value,
  }));
