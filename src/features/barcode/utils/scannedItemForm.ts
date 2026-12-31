import type { AddItemFormInitialData } from '#domain/items/createItemMapping';
import type { ScannedPack } from '#domain/items/suggestItemChanges';
import type { ScannedItem } from '#features/barcode/domain/scannedItem';

/**
 * What a variant's form starts from: no photo, since the variant's photos are
 * only those uploaded to it.
 */
export const variantFormData = (item: ScannedItem): AddItemFormInitialData => ({
  name: item.name,
  description: item.description,
  upc: item.upc,
  vendor: item.brandName,
  brandId: item.brandId,
  brandName: item.brandName,
  type: item.type,
  storageState: item.storageState,
  shelfLifeDays: item.shelfLifeDays,
  shelfLifeOpenedDays: item.shelfLifeOpenedDays,
  tags: item.tags?.slice(),
  categoryIds: item.categories?.map(c => c.id),
});

/** The pack the scanned barcode's record reported, for a correction of it. */
export const scannedPackOf = (item: ScannedItem): ScannedPack | undefined =>
  item.variationId
    ? {
        netWeight: item.netWeight,
        netWeightKind: item.netWeightKind,
        displayUnit: item.displayUnit,
        brandId: item.brandId,
        brandName: item.brandName,
      }
    : undefined;
