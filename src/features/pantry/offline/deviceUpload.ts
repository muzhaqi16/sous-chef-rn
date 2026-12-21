import {
  sendOf,
  uploadOf,
  type DeviceUploads,
  type UploadedRowRef,
} from '#apollo/deviceUpload/deviceUploads';
import {
  PANTRY_ITEM_TABLE,
  PANTRY_TABLE,
  type PantryItemFields,
} from '#entities/pantryItem/pantryRows.generated';
import { PIECE_REF } from '#entities/unit/domain/unit';
import {
  CreatePantryDocument,
  CreatePantryItemDocument,
} from '#features/pantry/graphql/pantry.generated';
import type {
  CreatePantryItemInput,
  QuantityInput,
  StockAmountInput,
} from '#graphql/generated/schemaTypes';

// A location typed on the add form, held under an id the server never saw.
const TYPED_LOCATION_PREFIX = 'optimistic-loc-';

const quantityOf = (
  amount: { value: number; unitId: string } | null,
): QuantityInput | null =>
  amount?.unitId ? { value: amount.value, unit: { id: amount.unitId } } : null;

/** What the stack holds now, in its unit; with none stated, a count of packages. */
function stockOf({ heldQuantity }: PantryItemFields): StockAmountInput {
  const measured = quantityOf(heldQuantity);
  if (measured) return { measured };
  const count = heldQuantity.value;
  return Number.isInteger(count) && count > 0
    ? { packages: { count } }
    : { measured: { value: count, unit: PIECE_REF } };
}

function storageOf(stack: PantryItemFields): CreatePantryItemInput['storage'] {
  const location = stack.storageLocation;
  return {
    condition: stack.condition,
    storageState: stack.storageState,
    storageNotes: stack.storageNotes,
    storageLocation:
      location &&
      (location.id.startsWith(TYPED_LOCATION_PREFIX)
        ? { name: location.name }
        : { id: location.id }),
  };
}

function stackInputOf(stack: PantryItemFields): CreatePantryItemInput {
  const unitCost = stack.unitCost;
  const per = unitCost && quantityOf(unitCost.per);
  return {
    id: stack.id,
    pantryId: stack.pantryId,
    item: { inline: { id: stack.itemId, name: stack.itemName } },
    stockAmount: stockOf(stack),
    storage: storageOf(stack),
    expiresOn: stack.expiresOn,
    lastUsedAt: stack.lastUsedAt,
    tags: stack.tags,
    brand: stack.brand && { name: stack.brand.name },
    consumeUnit: stack.consumeUnit && { id: stack.consumeUnit.id },
    packageSize: quantityOf(stack.packageSize),
    thresholds: {
      minQuantity: quantityOf(stack.minQuantity),
      restockQuantity: quantityOf(stack.restockQuantity),
    },
    measurementProfile: stack.portionUnitId
      ? {
          portionUnit: { id: stack.portionUnitId },
          portionsPerTrackingUnit: stack.portionsPerTrackingUnit,
        }
      : null,
    purchase: {
      acquisitionMethod: stack.acquisitionMethod,
      storeId: stack.store?.id ?? null,
      unitPrice:
        unitCost && per
          ? {
              money: {
                amount: unitCost.money.amount,
                currencyCode: unitCost.money.currencyCode,
              },
              per,
            }
          : null,
    },
    // The same food twice joins one stack, as an add with an account does.
    shouldForceAdd: true,
  };
}

/** Pantries, then the stacks in them; the server makes their batches. */
export const PANTRY_DEVICE_UPLOADS = {
  pantry: uploadOf(PANTRY_TABLE, {
    after: ['home'],
    sends: pantry => [
      sendOf(CreatePantryDocument, {
        input: {
          id: pantry.id,
          homeId: pantry.homeId,
          name: pantry.name,
          description: pantry.description,
          isDefault: pantry.isDefault,
        },
      }),
    ],
    needs: pantry => [{ table: 'home', id: pantry.homeId }],
    label: pantry => pantry.name,
  }),
  pantry_item: uploadOf(PANTRY_ITEM_TABLE, {
    after: ['pantry', 'storage_location', 'store'],
    sends: stack => [
      sendOf(CreatePantryItemDocument, { input: stackInputOf(stack) }),
    ],
    needs: stack => {
      const location = stack.storageLocation;
      const named: UploadedRowRef[] = [{ table: 'pantry', id: stack.pantryId }];
      if (location && !location.id.startsWith(TYPED_LOCATION_PREFIX)) {
        named.push({ table: 'storage_location', id: location.id });
      }
      if (stack.store) named.push({ table: 'store', id: stack.store.id });
      return named;
    },
    label: stack => stack.itemName,
  }),
} satisfies DeviceUploads;
