import type {
  CreateItemInput,
  ItemNetWeightInput,
  ItemUnitInput,
} from '#graphql/generated/schemaTypes';
import type { StorageState } from '#entities/pantryItem/domain/pantryItem';
import type { ImageFile } from '#types/media';
import { useStore } from '#store';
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

/** How an item is measured at heart: counted, weighed, or poured. */
export type BaseDimension = 'COUNT' | 'MASS' | 'VOLUME';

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

/**
 * Hold the images the form selected until the create mutation returns an id to
 * attach them to.
 */
export function stashPendingFormImages(
  formData: Record<string, unknown>,
): void {
  const selectedImages = formData.selectedImages;
  if (Array.isArray(selectedImages) && selectedImages.length > 0) {
    useStore.getState().setPendingItemImages(selectedImages);
  } else if (formData.selectedImage) {
    useStore
      .getState()
      .setPendingItemImages([formData.selectedImage as ImageFile]);
  }
}

/**
 * Upload pending images from MMKV for a freshly-created item. Module-level so
 * the try-catch stays outside hook bodies (React Compiler bailout guard).
 */
export async function uploadPendingImages<
  T extends { id: string; imageUrl?: string | null },
>(
  createdItem: T,
  uploadItemImages: (
    images: Array<ImageFile & { perspective?: string }>,
    itemId: string,
  ) => Promise<Array<{ imageUrl: string }>>,
): Promise<T> {
  let finalItem = createdItem;

  const pending = useStore.getState().pendingItemImages;
  if (pending && pending.length > 0 && createdItem.id) {
    // Stashed from the multi-image picker, so each entry carries the angle the
    // user assigned it. Forwarding it is what orders the item's gallery.
    //
    // One batch call rather than a loop: the presign endpoint caps at 20/minute,
    // and a per-photo loop pops one alert each and keeps spending the hourly
    // budget after the cap trips.
    const uploaded = await uploadItemImages(pending, createdItem.id);
    const firstImageUrl = uploaded[0]?.imageUrl ?? null;
    if (firstImageUrl) {
      finalItem = { ...createdItem, imageUrl: firstImageUrl };
    }
  }

  return finalItem;
}

export function cleanupPendingImageStorage(): void {
  useStore.getState().setPendingItemImages(null);
}
