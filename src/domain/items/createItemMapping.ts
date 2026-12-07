import type {
  CreateItemInput,
  ItemNetWeightInput,
  ItemUnitInput,
} from '#graphql/generated/schemaTypes';
import type { StorageState } from '#entities/pantryItem/domain/pantryItem';
import { firstNonBlank } from '#domain/firstNonBlank';
import { refByIdOrName } from '#utils/refInput';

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

const toNetWeightInput = (row: NetWeightRow): ItemNetWeightInput[] => {
  const unit = refByIdOrName(row.unitId, row.unitName);
  return unit ? [{ unit, value: row.value }] : [];
};

const toItemUnitInput = (row: ItemUnitRow): ItemUnitInput[] => {
  const unit = refByIdOrName(row.unitId, row.unitName);
  if (!unit) return [];
  return [
    {
      unit,
      isDefault: row.isDefault,
      packageSize: row.packageSize,
      contentUnit: refByIdOrName(row.contentUnitId, row.contentUnitName),
    },
  ];
};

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
 * Shape of the dynamic AddItemForm submission fields this mapper reads. The
 * form collects an open-ended bag of values (hence the index signature); the
 * named fields document the ones the mapper assigns into the strongly-typed
 * CreateItemInput.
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

/**
 * Maps an AddItemForm submission to the nested CreateItemInput shape accepted
 * by the backend. Shared by both the barcode-scanned flow and the identified-
 * from-OCR flow so the mapping stays in one place.
 */
export function mapFormToCreateItemInput(
  data: AddItemFormData,
): CreateItemInput {
  return {
    name: data.name,
    description: firstNonBlank(data.description),
    type: data.type,
    brand: refByIdOrName(data.brandId, data.brandName),
    classification:
      data.storageState || data.tags?.length || data.categoryIds?.length
        ? {
            storageState: data.storageState,
            tags: data.tags?.length ? data.tags : undefined,
            categoryIds: data.categoryIds?.length
              ? data.categoryIds
              : undefined,
          }
        : undefined,
    productDetails:
      data.primaryUpc || data.shelfLifeDays || data.shelfLifeOpenedDays
        ? {
            primaryUpc: firstNonBlank(data.primaryUpc),
            shelfLifeDays: data.shelfLifeDays ?? undefined,
            shelfLifeOpenedDays: data.shelfLifeOpenedDays ?? undefined,
          }
        : undefined,
    packageInfo: data.baseDimension
      ? { baseDimension: data.baseDimension }
      : undefined,
    netWeights: data.netWeights?.length
      ? data.netWeights.flatMap(toNetWeightInput)
      : undefined,
    unitConfig: data.units?.length
      ? { units: data.units.flatMap(toItemUnitInput) }
      : undefined,
    media: data.imageUrl ? { imageUrl: data.imageUrl } : undefined,
    storeSkus:
      data.sku && data.storeId
        ? [{ sku: data.sku, storeId: data.storeId }]
        : undefined,
  };
}
