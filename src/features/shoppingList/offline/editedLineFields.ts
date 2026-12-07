import type { ApolloCache } from '@apollo/client';
import type { ShoppingListItem } from '#graphql/generated/schemaTypes';
import { localBrand } from '#entities/brand/localBrand';
import { localUnit } from '#entities/unit/localUnit';
import type {
  LineEdit,
  ShownLabels,
} from '#entities/shoppingList/domain/lineAdd';
import { parseStoredQuantityText } from '#utils/formatQuantity';

type LocalItemFields = Partial<
  Pick<
    ShoppingListItem,
    | 'itemName'
    | 'notes'
    | 'category'
    | 'priority'
    | 'sortOrder'
    | 'quantity'
    | 'quantityInput'
    | 'unitName'
    | 'netWeight'
  >
> &
  Readonly<Record<string, unknown>>;

function localUnitFields(
  cache: ApolloCache,
  { unit, unitLabel }: LineEdit,
): LocalItemFields {
  if (unit === undefined) return {};
  const unitId = unit?.id ?? null;
  return {
    unitName: unitLabel ?? null,
    unit: unitId ? localUnit(cache, unitId, unitLabel ?? '') : null,
  };
}

function localNetWeightFields(
  cache: ApolloCache,
  { netWeight }: LineEdit,
  label: string,
): LocalItemFields {
  if (!netWeight) return {};
  const { netWeightUnitId } = netWeight;
  if (netWeight.netWeight == null) {
    return { netWeight: null, netWeightUnit: null };
  }
  return {
    netWeight: netWeight.netWeight,
    ...(netWeightUnitId && {
      netWeightUnit: localUnit(cache, netWeightUnitId, label),
    }),
  };
}

function localBrandFields(
  cache: ApolloCache,
  { brand }: LineEdit,
  label: string,
): LocalItemFields {
  if (brand === undefined) return {};
  return { brand: brand ? localBrand(cache, brand.id, label) : null };
}

/**
 * The edited fields a line's row holds, in its own shape, shown until the
 * server answers.
 * `quantity`, `amount` and the rest the server derives wait for its answer.
 */
export function editedLineFields(
  cache: ApolloCache,
  input: LineEdit,
  labels: ShownLabels,
): LocalItemFields {
  const quantity: unknown = input.quantity;
  const storeId = input.storePrefs?.preferredStoreId;
  // The input carries API text, so "1.250" is one and a quarter on any device.
  const parsed =
    typeof quantity === 'string' ? parseStoredQuantityText(quantity) : null;
  return {
    ...(input.itemName !== undefined && { itemName: input.itemName }),
    ...(input.notes !== undefined && { notes: input.notes }),
    ...(input.category !== undefined && { category: input.category }),
    ...(input.priority != null && { priority: input.priority }),
    ...(input.sortOrder != null && { sortOrder: input.sortOrder }),
    ...(typeof quantity === 'string' && {
      quantityInput: quantity,
      ...(parsed !== null && { quantity: parsed }),
    }),
    ...(typeof quantity === 'number' && {
      quantity,
      quantityInput: String(quantity),
    }),
    ...(input.pricing?.estimatedPrice !== undefined && {
      priceEstimate: {
        __typename: 'PriceEstimate',
        estimated: input.pricing.estimatedPrice && {
          __typename: 'CurrencyAmount',
          ...input.pricing.estimatedPrice,
        },
      },
    }),
    ...(storeId !== undefined && {
      storeInfo: {
        __typename: 'ShoppingListItemStoreInfo',
        preferredStore: storeId
          ? { __typename: 'Store', id: storeId, name: labels.store }
          : null,
      },
    }),
    ...localBrandFields(cache, input, labels.brand),
    ...localUnitFields(cache, input),
    ...localNetWeightFields(cache, input, labels.netWeightUnit),
  };
}
