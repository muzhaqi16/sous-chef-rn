import type {
  CreateItemInput,
  QuantityInput,
  ItemUnitInput,
} from '#graphql/generated/schemaTypes';
import type {
  AddItemFormData,
  ItemUnitRow,
  NetWeightRow,
} from '#domain/items/createItemMapping';
import { firstNonBlank } from '#domain/firstNonBlank';
import { refByIdOrName } from '#utils/refInput';

const toNetWeightInput = (row: NetWeightRow): QuantityInput => ({
  unit: { id: row.unitId },
  value: row.value,
});

const toItemUnitInput = (row: ItemUnitRow): ItemUnitInput => {
  const unit = { id: row.unitId };
  // With no content unit, a package size is one package's net quantity in
  // this unit itself.
  const contentUnit = row.contentUnitId ? { id: row.contentUnitId } : unit;
  return {
    unit,
    isDefault: row.isDefault,
    ...(row.packageSize !== undefined && {
      contents: { value: row.packageSize, unit: contentUnit },
    }),
  };
};

/** An AddItemForm submission as the nested CreateItemInput the API accepts. */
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
      ? data.netWeights.map(toNetWeightInput)
      : undefined,
    itemUnits: data.units?.length ? data.units.map(toItemUnitInput) : undefined,
    storeSkus:
      data.sku && data.storeId
        ? [{ sku: data.sku, storeId: data.storeId }]
        : undefined,
  };
}
