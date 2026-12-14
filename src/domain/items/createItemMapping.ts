import type { StorageState } from '#entities/pantryItem/domain/pantryItem';

/** What kind of thing an item is: a food, a drink, a household product. */
export type ItemType =
  | 'DRINK'
  | 'FOOD'
  | 'FOUNDATION'
  | 'HOUSEHOLD'
  | 'OTHER'
  | 'PERSONAL_CARE'
  | 'PET'
  | 'PRODUCT'
  | 'SUPPLEMENT';

export const ITEM_TYPES: readonly ItemType[] = [
  'DRINK',
  'FOOD',
  'FOUNDATION',
  'HOUSEHOLD',
  'OTHER',
  'PERSONAL_CARE',
  'PET',
  'PRODUCT',
  'SUPPLEMENT',
];

/** How an item is measured at heart: counted, weighed, or poured. */
export type BaseDimension = 'COUNT' | 'MASS' | 'VOLUME';

export const BASE_DIMENSIONS: readonly BaseDimension[] = [
  'COUNT',
  'MASS',
  'VOLUME',
];

/**
 * What an item's net weight measures: one package (750 mL on a bottle), one
 * serving, or a nutrition basis (100 g). Only a package figure is a pack size.
 */
export type NetWeightKind = 'PACKAGE' | 'REFERENCE' | 'SERVING';

/** A net-weight row as the form collects it: a picked unit's id, or a typed name. */
export interface NetWeightRow {
  value: number;
  unitName: string;
  unitId?: string;
}

/** An item-unit row as the form collects it; each unit is an id or a typed name. */
export interface ItemUnitRow {
  unitId?: string;
  unitName?: string;
  isDefault?: boolean;
  packageSize?: number;
  contentUnitId?: string;
  contentUnitName?: string;
}

/** What an add-item form opens with: a scan, a suggestion, or an edit. */
export interface AddItemFormInitialData {
  name?: string;
  description?: string;
  upc?: string;
  vendor?: string;
  brandId?: string;
  brandName?: string;
  imageUrl?: string;
  type?: string;
  storageState?: string;
  shelfLifeDays?: number;
  shelfLifeOpenedDays?: number;
  baseDimension?: string;
  tags?: string[];
  categoryIds?: string[];
  netWeights?: Array<{ value: number; unitName: string; unitId?: string }>;
}

/**
 * The AddItemForm submission's fields. The form collects an open-ended bag of
 * values (hence the index signature); the named fields are the ones an item's
 * create reads.
 */
export interface AddItemFormData {
  [key: string]: unknown;
  name: string;
  description?: string;
  type?: ItemType;
  brandId?: string;
  brandName?: string;
  storageState?: StorageState;
  tags?: string[];
  categoryIds?: string[];
  primaryUpc?: string;
  shelfLifeDays?: number;
  shelfLifeOpenedDays?: number;
  baseDimension?: BaseDimension;
  netWeights?: NetWeightRow[];
  units?: ItemUnitRow[];
  imageUrl?: string;
  sku?: string;
  storeId?: string;
}
