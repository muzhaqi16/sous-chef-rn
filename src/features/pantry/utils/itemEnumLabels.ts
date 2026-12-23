/**
 * Shared option lists and i18n keys for `ItemCondition` / `AcquisitionMethod`,
 * so the sheet pages and the full-screen form render the same labels rather than
 * each formatting the enum its own way.
 */
import type {
  AcquisitionMethod,
  ItemCondition,
} from '#entities/pantryItem/domain/pantryItem';
import type { TranslationKey } from '#i18n';

/** Conditions a user picks, in display order. */
export const ITEM_CONDITION_OPTIONS: readonly ItemCondition[] = [
  'GOOD',
  'FAIR',
  'SPOILED',
  'EXPIRED',
];

const CONDITION_LABEL_KEYS: Record<ItemCondition, TranslationKey<'pantry'>> = {
  GOOD: 'addToPantry.conditionGood',
  FAIR: 'addToPantry.conditionFair',
  SPOILED: 'addToPantry.conditionSpoiled',
  EXPIRED: 'addToPantry.conditionExpired',
};

export const conditionLabelKey = (
  value: ItemCondition,
): TranslationKey<'pantry'> => CONDITION_LABEL_KEYS[value];

/**
 * Acquisition methods a user picks when manually adding. BARCODE_SCAN /
 * SHOPPING_LIST are set automatically by those flows, so they're not offered.
 */
export type OfferedAcquisitionMethod = Extract<
  AcquisitionMethod,
  'PURCHASED' | 'HOMEGROWN' | 'GIFTED' | 'OTHER'
>;

export const ACQUISITION_METHOD_OPTIONS: readonly OfferedAcquisitionMethod[] = [
  'PURCHASED',
  'HOMEGROWN',
  'GIFTED',
  'OTHER',
];

const ACQUISITION_METHOD_LABEL_KEYS: Record<
  AcquisitionMethod,
  TranslationKey<'pantry'>
> = {
  PURCHASED: 'labels.purchased',
  BARCODE_SCAN: 'addToPantry.methodBarcodeScan',
  SHOPPING_LIST: 'shoppingListScreen.label',
  HOMEGROWN: 'addToPantry.methodHomegrown',
  GIFTED: 'addToPantry.methodGifted',
  OTHER: 'itemType.OTHER',
};

export const acquisitionMethodLabelKey = (
  value: AcquisitionMethod,
): TranslationKey<'pantry'> => ACQUISITION_METHOD_LABEL_KEYS[value];
