import type { ApolloCache } from '@apollo/client';
import { localBrand } from '#entities/brand/localBrand';
import type { ShownLabels } from '#entities/shoppingList/domain/lineAdd';
import { localLineQuantity } from '#entities/shoppingList/lineQuantity';
import type {
  ShoppingListItemFields,
  ShoppingListItemRow,
} from '#entities/shoppingList/listRows.generated';
import { flexibleQuantityValue } from '#domain/stockAmount';
import { figureIn, unitRef } from '#entities/unit/unitData';
import type { LineUpdateInput } from './lineInputs';

type LocalItemFields = Partial<ShoppingListItemFields>;

/**
 * The amount an update shows: its figure in the unit it names by id, else in
 * none until the server answers. Text no reader takes waits for the answer.
 */
function localQuantityFields(
  { quantity }: LineUpdateInput,
  line: ShoppingListItemRow,
): LocalItemFields {
  if (quantity === undefined) return {};
  if (quantity === null) return { quantity: null, quantityInput: null };
  const { value, unit } = quantity;
  const quantityInput = String(value);
  // The input carries API text, so "1.250" is one and a quarter on any device.
  const parsed = flexibleQuantityValue(value);
  if (parsed === null) return { quantityInput };
  return {
    quantityInput,
    quantity: localLineQuantity(line.quantity, parsed, unit.id ?? ''),
  };
}

function localPackageSizeFields({
  packageSize,
}: LineUpdateInput): LocalItemFields {
  if (packageSize === undefined) return {};
  if (packageSize === null) return { packageSize: null };
  const value = flexibleQuantityValue(packageSize.value);
  const { id } = packageSize.unit;
  return value !== null && id
    ? { packageSize: { __typename: 'Quantity', value, unit: unitRef(id) } }
    : {};
}

function localBrandFields(
  cache: ApolloCache,
  { brand }: LineUpdateInput,
  label: string,
): LocalItemFields {
  if (brand === undefined) return {};
  return { brand: brand ? localBrand(cache, brand.id, label) : null };
}

/**
 * The fields of `line`'s row an update sets, in its own shape, shown until
 * the server answers. What the server derives, such as an amount's readings
 * in each system, waits for its answer.
 */
export function editedLineFields(
  cache: ApolloCache,
  input: LineUpdateInput,
  line: ShoppingListItemRow,
  labels: ShownLabels,
): LocalItemFields {
  const storeId = input.storePrefs?.preferredStoreId;
  return {
    ...(input.itemName !== undefined && { itemName: input.itemName }),
    ...(input.notes !== undefined && { notes: input.notes }),
    ...(input.categoryName !== undefined && {
      categoryName: input.categoryName,
    }),
    ...(input.priority != null && { priority: input.priority }),
    ...(input.positionKey != null && { positionKey: input.positionKey }),
    ...(input.unitLabel !== undefined && { unitLabel: input.unitLabel }),
    ...localQuantityFields(input, line),
    ...(input.pricing?.estimatedPrice !== undefined && {
      priceEstimate: {
        __typename: 'PriceEstimate',
        estimated: input.pricing.estimatedPrice && {
          __typename: 'UnitPrice',
          money: {
            __typename: 'CurrencyAmount',
            ...input.pricing.estimatedPrice.money,
          },
          // A unit sent by name is unstated until the server answers.
          per: figureIn(1, input.pricing.estimatedPrice.per.unit.id ?? ''),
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
    ...localPackageSizeFields(input),
  };
}
