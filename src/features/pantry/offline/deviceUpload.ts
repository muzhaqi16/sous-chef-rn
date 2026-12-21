import {
  sendOf,
  uploadOf,
  type DeviceUploads,
  type UploadContext,
  type UploadedRowRef,
  type UploadSend,
} from '#apollo/deviceUpload/deviceUploads';
import { snapStock } from '#entities/pantryItem/domain/stockDisplay';
import { packageHeld } from '#entities/pantryItem/packageRows';
import {
  PANTRY_ITEM_BATCH_TABLE,
  PANTRY_ITEM_TABLE,
  PANTRY_TABLE,
  type PantryItemBatchFields,
  type PantryItemFields,
} from '#entities/pantryItem/pantryRows.generated';
import { isTypedLocation } from '#entities/storageLocation/localStorageLocation';
import { PIECE_REF } from '#entities/unit/domain/unit';
import {
  CreatePantryDocument,
  CreatePantryItemDocument,
  RestockPantryItemDocument,
} from '#features/pantry/graphql/pantry.generated';
import {
  BatchStatus,
  type CreatePantryItemInput,
  type QuantityInput,
  type RestockPantryItemInput,
  type StockAmountInput,
  type UnitPriceInput,
} from '#graphql/generated/schemaTypes';

type StackRow = PantryItemFields;
type PackageRow = PantryItemBatchFields;

const quantityOf = (
  amount: { value: number; unitId: string } | null,
): QuantityInput | null =>
  amount?.unitId ? { value: amount.value, unit: { id: amount.unitId } } : null;

/** `count` of the unit a stack is in; with none stated, a count of packages. */
function stockOf(count: number, { heldQuantity }: StackRow): StockAmountInput {
  const measured = quantityOf({ value: count, unitId: heldQuantity.unitId });
  if (measured) return { measured };
  return Number.isInteger(count) && count > 0
    ? { packages: { count } }
    : { measured: { value: count, unit: PIECE_REF } };
}

function priceOf(
  price: PackageRow['unitPrice'] | StackRow['unitCost'],
): UnitPriceInput | null {
  const per = price && quantityOf(price.per);
  return per
    ? {
        money: {
          amount: price.money.amount,
          currencyCode: price.money.currencyCode,
        },
        per,
      }
    : null;
}

function storageOf(stack: PantryItemFields): CreatePantryItemInput['storage'] {
  const location = stack.storageLocation;
  return {
    condition: stack.condition,
    storageState: stack.storageState,
    storageNotes: stack.storageNotes,
    storageLocation:
      location &&
      (isTypedLocation(location)
        ? { name: location.name }
        : { id: location.id }),
  };
}

/** A stack's packages that still hold stock, in the order they were added. */
const packagesOf = (stackId: string, { rowsOf }: UploadContext): PackageRow[] =>
  rowsOf(PANTRY_ITEM_BATCH_TABLE)
    .filter(
      pack =>
        pack.pantryItemId === stackId &&
        pack.status === BatchStatus.Active &&
        packageHeld(pack) > 0,
    )
    .sort((a, b) => a.batchNumber - b.batchNumber);

const isStackSize = (stack: StackRow, { packageSize }: PackageRow): boolean =>
  packageSize?.value === stack.packageSize?.value &&
  packageSize?.unitId === stack.packageSize?.unit.id;

/** Only a restock states a package's notes, or portions other than its stack's. */
const needsRestock = (stack: StackRow, pack: PackageRow): boolean =>
  Boolean(pack.notes) ||
  pack.portionsPerTrackingUnit !== stack.portionsPerTrackingUnit;

/** The package a stack's create carries: one it states whole, or none. */
const openingPackage = (
  stack: StackRow,
  packages: readonly PackageRow[],
): PackageRow | undefined =>
  packages.find(pack => isStackSize(stack, pack) && !needsRestock(stack, pack));

/** What a create states of the stock it brings. */
type StatedStock = Required<
  Pick<CreatePantryItemInput, 'stockAmount' | 'expiresOn' | 'purchase'>
>;

const stockOfPackage = (
  stack: StackRow,
  pack: PackageRow,
  store = pack.store,
): StatedStock => ({
  stockAmount: stockOf(snapStock(packageHeld(pack)), stack),
  expiresOn: pack.expiresOn,
  purchase: {
    acquisitionMethod: stack.acquisitionMethod,
    storeId: store?.id ?? null,
    unitPrice: priceOf(pack.unitPrice),
  },
});

/**
 * The stock a stack opens with: its opening package; nothing, where each of
 * its packages goes on its own; else what its own row holds.
 */
function openingStock(
  stack: StackRow,
  packages: readonly PackageRow[],
): StatedStock {
  const opening = openingPackage(stack, packages);
  // A create states one store, for the stack and the package it opens with.
  if (opening) {
    return stockOfPackage(stack, opening, opening.store ?? stack.store);
  }
  const isOnItsRow = packages.length === 0;
  return {
    stockAmount: stockOf(isOnItsRow ? stack.heldQuantity.value : 0, stack),
    expiresOn: isOnItsRow ? stack.expiresOn : null,
    purchase: {
      acquisitionMethod: stack.acquisitionMethod,
      storeId: stack.store?.id ?? null,
      unitPrice: isOnItsRow ? priceOf(stack.unitCost) : null,
    },
  };
}

function stackInputOf(
  stack: StackRow,
  packages: readonly PackageRow[],
): CreatePantryItemInput {
  const category = stack.item.categories[0]?.category;
  return {
    id: stack.id,
    pantryId: stack.pantryId,
    item: {
      inline: {
        id: stack.itemId,
        name: stack.itemName,
        category: category && { id: category.id },
      },
    },
    ...openingStock(stack, packages),
    storage: storageOf(stack),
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
    // The same food twice joins one stack, as an add with an account does.
    shouldForceAdd: true,
  };
}

/**
 * A package's amount and price as a restock states them. One of another size
 * than its stack's says it as whole packages; part used, by what is inside.
 */
function restockedStock(
  stack: StackRow,
  pack: PackageRow,
): Pick<RestockPantryItemInput, 'stockAmount' | 'unitPrice'> {
  const { stockAmount } = stockOfPackage(stack, pack);
  const unitPrice = priceOf(pack.unitPrice);
  const size = quantityOf(pack.packageSize);
  const inside = quantityOf(pack.remaining);
  if (!size || !inside || isStackSize(stack, pack)) {
    return { stockAmount, unitPrice };
  }
  const count = snapStock(packageHeld(pack));
  return Number.isInteger(count)
    ? {
        stockAmount: {
          packages: { count, size, unit: { id: stack.trackingUnit.id } },
        },
        unitPrice,
      }
    : {
        stockAmount: { measured: inside },
        unitPrice: unitPrice && { ...unitPrice, per: size },
      };
}

/** A package put in the stack its create opened, once however late it is sent. */
const packageSendOf = (stack: StackRow, pack: PackageRow): UploadSend =>
  needsRestock(stack, pack)
    ? sendOf(RestockPantryItemDocument, {
        input: {
          id: stack.id,
          ...restockedStock(stack, pack),
          expiresOn: pack.expiresOn,
          storeId: pack.store?.id ?? null,
          notes: pack.notes,
          portionsPerPackage: stack.portionUnitId
            ? pack.portionsPerTrackingUnit
            : null,
        },
      })
    : sendOf(CreatePantryItemDocument, {
        input: {
          // Joining a stack, a create's id names the package it adds.
          id: pack.id,
          pantryId: stack.pantryId,
          item: { inline: { id: stack.itemId, name: stack.itemName } },
          ...stockOfPackage(stack, pack),
          packageSize: quantityOf(pack.packageSize),
          shouldForceAdd: true,
        },
      });

const stackOf = (
  { pantryItemId }: PackageRow,
  { rowsOf }: UploadContext,
): StackRow | undefined =>
  rowsOf(PANTRY_ITEM_TABLE).find(({ id }) => id === pantryItemId);

/** Pantries, the stacks in them, then each package a stack's create left out. */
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
    sends: (stack, context) => [
      sendOf(CreatePantryItemDocument, {
        input: stackInputOf(stack, packagesOf(stack.id, context)),
      }),
    ],
    needs: stack => {
      const location = stack.storageLocation;
      const named: UploadedRowRef[] = [{ table: 'pantry', id: stack.pantryId }];
      if (location && !isTypedLocation(location)) {
        named.push({ table: 'storage_location', id: location.id });
      }
      if (stack.store) named.push({ table: 'store', id: stack.store.id });
      return named;
    },
    label: stack => stack.itemName,
  }),
  pantry_item_batch: uploadOf(PANTRY_ITEM_BATCH_TABLE, {
    after: ['pantry_item', 'store'],
    sends: (pack, context) => {
      const stack = stackOf(pack, context);
      if (!stack) return [];
      const packages = packagesOf(stack.id, context);
      const isSentHere =
        packages.some(({ id }) => id === pack.id) &&
        openingPackage(stack, packages)?.id !== pack.id;
      return isSentHere ? [packageSendOf(stack, pack)] : [];
    },
    needs: ({ store }) => (store ? [{ table: 'store', id: store.id }] : []),
    partOf: ({ pantryItemId }) => ({ table: 'pantry_item', id: pantryItemId }),
    label: (pack, context) => stackOf(pack, context)?.itemName ?? '',
  }),
} satisfies DeviceUploads;
