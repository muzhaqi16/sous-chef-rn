import type { ApolloCache } from '@apollo/client';
import { localBrand } from '#entities/brand/localBrand';
import type { ShownLabels } from '#entities/shoppingList/domain/lineAdd';
import { localLineQuantity } from '#entities/shoppingList/lineQuantity';
import type {
  ShoppingListItemFields,
  ShoppingListItemRow,
} from '#entities/shoppingList/listRows.generated';
import { firstNonBlank } from '#domain/firstNonBlank';
import { flexibleQuantityValue } from '#domain/stockAmount';
import { figureIn, unitRef } from '#entities/unit/unitData';
import {
  AddedContext,
  type UnitPriceInput,
} from '#graphql/generated/schemaTypes';
import type { AddedLineInput, LineUpdateInput } from './lineInputs';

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

function localPackageSizeFields({ packageSize }: LineDetails): LocalItemFields {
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
  { brand }: LineDetails,
  label: string | undefined,
): LocalItemFields {
  if (brand === undefined) return {};
  const name = firstNonBlank(brand?.name, label);
  // One sent by an id nothing names waits for the answer.
  return { brand: brand && name ? localBrand(cache, brand.id, name) : null };
}

/** `price` as a row holds it: one sent in a unit by name is unstated until the server answers. */
export const localUnitPrice = ({
  money,
  per,
}: UnitPriceInput): NonNullable<
  ShoppingListItemFields['priceEstimate']['unitPrice']
> => ({
  __typename: 'UnitPrice',
  money: { __typename: 'CurrencyAmount', ...money },
  per: figureIn(1, per.unit.id ?? ''),
});

/** What an add and an edit both state of a line, beside its name and amount. */
type LineDetails = Pick<
  LineUpdateInput,
  'brand' | 'packageSize' | 'pricing' | 'priority' | 'storePrefs'
>;

/** The details of a line's row an add or an edit sets, in its own shape. */
function lineDetailFields(
  cache: ApolloCache,
  input: LineDetails,
  labels: Partial<ShownLabels>,
): LocalItemFields {
  const storeId = input.storePrefs?.preferredStoreId;
  return {
    ...(input.priority != null && { priority: input.priority }),
    ...(input.pricing?.unitPrice !== undefined && {
      priceEstimate: {
        __typename: 'PriceEstimate',
        unitPrice:
          input.pricing.unitPrice && localUnitPrice(input.pricing.unitPrice),
      },
    }),
    ...(storeId !== undefined && {
      storeInfo: {
        __typename: 'ShoppingListItemStoreInfo',
        preferredStore:
          storeId && labels.store
            ? { __typename: 'Store', id: storeId, name: labels.store }
            : null,
      },
    }),
    ...localBrandFields(cache, input, labels.brand),
    ...localPackageSizeFields(input),
  };
}

/** The details of a new line's row, its origin among them, as its add states them. */
export const addedLineFields = (
  cache: ApolloCache,
  input: AddedLineInput,
  labels: Partial<ShownLabels> = {},
): LocalItemFields => ({
  ...lineDetailFields(cache, input, labels),
  ...(input.storePrefs?.storeDepartmentOverride && {
    storeDepartment: input.storePrefs.storeDepartmentOverride,
    storeDepartmentOverride: input.storePrefs.storeDepartmentOverride,
  }),
  ...(input.recipeContext && {
    sourceInfo: {
      __typename: 'ShoppingListItemSource',
      addedContext: input.recipeContext.addedContext ?? AddedContext.Manual,
      isFromMealPlan: input.recipeContext.mealPlanId != null,
    },
  }),
});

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
  return {
    ...(input.itemName !== undefined && { itemName: input.itemName }),
    ...(input.notes !== undefined && { notes: input.notes }),
    ...(input.categoryName !== undefined && {
      categoryName: input.categoryName,
    }),
    ...(input.positionKey != null && { positionKey: input.positionKey }),
    ...(input.unitLabel !== undefined && { unitLabel: input.unitLabel }),
    ...localQuantityFields(input, line),
    ...lineDetailFields(cache, input, labels),
  };
}
