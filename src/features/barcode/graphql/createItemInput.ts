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

const toNetWeightInput = (row: NetWeightRow): QuantityInput[] => {
  const unit = refByIdOrName(row.unitId, row.unitName);
  return unit ? [{ unit, value: row.value }] : [];
};

const toItemUnitInput = (row: ItemUnitRow): ItemUnitInput[] => {
  const unit = refByIdOrName(row.unitId, row.unitName);
  if (!unit) return [];
  // With no content unit, a package size is one package's net quantity in
  // this unit itself.
  const contentUnit =
    refByIdOrName(row.contentUnitId, row.contentUnitName) ?? unit;
  return [
    {
      unit,
      isDefault: row.isDefault,
      ...(row.packageSize !== undefined && {
        contents: { value: row.packageSize, unit: contentUnit },
      }),
    },
  ];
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
      ? data.netWeights.flatMap(toNetWeightInput)
      : undefined,
    unitConfig: data.units?.length
      ? { units: data.units.flatMap(toItemUnitInput) }
      : undefined,
    storeSkus:
      data.sku && data.storeId
        ? [{ sku: data.sku, storeId: data.storeId }]
        : undefined,
  };
}
