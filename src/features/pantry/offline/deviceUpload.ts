import { requireApolloClient } from '#apollo/clientRegistry';
import {
  NOTHING_SENT,
  rowNamed,
  sendAtHeldVersion,
  sendOf,
  uploadOf,
  type DeviceUploads,
  type HeldRead,
  type UploadContext,
  type UploadSend,
} from '#apollo/deviceUpload/deviceUploads';
import { rawQuery } from '#apollo/feed/rowFeedParts';
import {
  heldQuantityInputOf,
  heldUnitPriceInputOf,
} from '#entities/currency/moneyInput';
import { isInFreezer } from '#entities/pantryItem/domain/pantryItem';
import { snapStock } from '#entities/pantryItem/domain/stockDisplay';
import { batchHeld } from '#entities/pantryItem/packageRows';
import {
  PANTRY_ITEM_BATCH_TABLE,
  PANTRY_ITEM_TABLE,
  PANTRY_TABLE,
  type PantryItemBatchFields,
  type PantryItemFields,
} from '#entities/pantryItem/pantryRows.generated';
import { storageOf } from '#entities/pantryItem/stockRows';
import { lineOfPackage } from '#entities/shoppingList/movedLines';
import { isTypedLocation } from '#entities/storageLocation/localStorageLocation';
import { PIECE_REF } from '#entities/unit/domain/unit';
import { CreatePantryDocument } from '#entities/pantryItem/pantryWrites.generated';
import {
  CreatePantryItemDocument,
  RestockPantryItemDocument,
  UpdatePantryItemDocument,
} from '#features/pantry/graphql/pantry.generated';
import {
  BatchStatus,
  type CreatePantryItemInput,
  type QuantityInput,
  type RestockPantryItemInput,
  type StockAmountInput,
  StorageState,
} from '#graphql/generated/schemaTypes';
import {
  PantryItemUploadStateDocument,
  type PantryItemUploadStateQuery,
} from './deviceUpload.generated';

type StackRow = PantryItemFields;
type PackageRow = PantryItemBatchFields;

/** What a package holds, stated only in a unit: never so many pieces. */
const contentsOf = (
  amount: { value: number; unitId: string } | null,
): QuantityInput | null =>
  amount?.unitId ? { value: amount.value, unit: { id: amount.unitId } } : null;

/**
 * `count` of the unit a stack is in; with none stated, a count of packages. A
 * price or a threshold is then per a piece, so the packages are counted in
 * pieces too: a unit the server picked might not convert to them.
 */
function stockOf(
  count: number,
  stack: StackRow,
  price: PackageRow['unitPrice'] | StackRow['unitCost'],
): StockAmountInput {
  const { unitId } = stack.heldQuantity;
  if (unitId) return { measured: { value: count, unit: { id: unitId } } };
  if (!Number.isInteger(count) || count <= 0) {
    return { measured: { value: count, unit: PIECE_REF } };
  }
  const statesPerUnit = price ?? stack.minQuantity ?? stack.restockQuantity;
  return { packages: { count, ...(statesPerUnit && { unit: PIECE_REF }) } };
}

function storageInputOf(
  stack: StackRow,
  packages: readonly PackageRow[],
): CreatePantryItemInput['storage'] {
  const location = stack.storageLocation;
  return {
    condition: stack.condition,
    // Its own cold state comes before its location's: it is not frozen yet.
    storageState: wasFrozenPastDate(stack, packages)
      ? StorageState.Refrigerated
      : stack.storageState,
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
        batchHeld(pack) > 0,
    )
    .sort((a, b) => a.batchNumber - b.batchNumber);

const isStackSize = (stack: StackRow, { packageSize }: PackageRow): boolean =>
  packageSize?.value === stack.packageSize?.value &&
  packageSize?.unitId === stack.packageSize?.unit.id;

/** Only a restock states a package's notes, or portions other than its stack's. */
const needsRestock = (stack: StackRow, pack: PackageRow): boolean =>
  Boolean(pack.notes) ||
  pack.portionsPerTrackingUnit !== stack.portionsPerTrackingUnit;

/**
 * The packages that were past their date when their stack was frozen. The API
 * notes it only as a stack goes in the freezer, so the stack is made with these
 * out of it, then frozen, and its others are added after, under their own dates.
 */
const frozenPastDate = (
  stack: StackRow,
  packages: readonly PackageRow[],
): readonly PackageRow[] =>
  isInFreezer(storageOf(stack))
    ? packages.filter(pack => pack.wasPastDateWhenFrozen)
    : [];

const wasFrozenPastDate = (
  stack: StackRow,
  packages: readonly PackageRow[],
): boolean =>
  packages.length > 0
    ? frozenPastDate(stack, packages).length > 0
    : isInFreezer(storageOf(stack)) && stack.wasPastDateWhenFrozen;

/** The package a stack's create carries: one it states whole, or none. */
const openingPackage = (
  stack: StackRow,
  packages: readonly PackageRow[],
): PackageRow | undefined =>
  (wasFrozenPastDate(stack, packages)
    ? frozenPastDate(stack, packages)
    : packages
  ).find(pack => isStackSize(stack, pack) && !needsRestock(stack, pack));

/** What a create states of the stock it brings. */
type StatedStock = Required<
  Pick<CreatePantryItemInput, 'stockAmount' | 'expiresOn' | 'purchase'>
>;

/**
 * The bought list line a package came off, which holds its purchase. The API
 * refuses stock naming a line it doesn't hold as bought: one whose purchase
 * wasn't taken is left out, and the package records its own.
 */
function boughtLineIdOf(
  pack: PackageRow,
  { rowsOf, isWhole }: UploadContext,
): string | undefined {
  const line = lineOfPackage(rowsOf, pack.id);
  return line && isWhole({ table: 'shopping_list_item', id: line.id })
    ? line.id
    : undefined;
}

/** What was paid for one of a package; null for stock only counted, which has no total. */
const paidPriceOf = ({ totalPrice, unitPrice }: PackageRow) =>
  heldUnitPriceInputOf(totalPrice && unitPrice);

const stockOfPackage = (
  stack: StackRow,
  pack: PackageRow,
  lineId: string | undefined,
  store = pack.store,
): StatedStock => ({
  stockAmount: stockOf(snapStock(batchHeld(pack)), stack, pack.unitPrice),
  expiresOn: pack.expiresOn,
  purchase: {
    acquisitionMethod: stack.acquisitionMethod,
    storeId: store?.id ?? null,
    unitPrice: paidPriceOf(pack),
    ...(lineId !== undefined && { shoppingListItemId: lineId }),
  },
});

/**
 * The stock a stack opens with: its opening package; nothing, where each of
 * its packages goes on its own; else what its own row holds.
 */
function openingStock(
  stack: StackRow,
  packages: readonly PackageRow[],
  context: UploadContext,
): StatedStock {
  const opening = openingPackage(stack, packages);
  // A create states one store, for the stack and the package it opens with.
  if (opening) {
    return stockOfPackage(
      stack,
      opening,
      boughtLineIdOf(opening, context),
      opening.store ?? stack.store,
    );
  }
  const isOnItsRow = packages.length === 0;
  const price = isOnItsRow ? stack.unitCost : null;
  return {
    stockAmount: stockOf(
      isOnItsRow ? stack.heldQuantity.value : 0,
      stack,
      price,
    ),
    expiresOn: isOnItsRow ? stack.expiresOn : null,
    purchase: {
      acquisitionMethod: stack.acquisitionMethod,
      storeId: stack.store?.id ?? null,
      unitPrice: heldUnitPriceInputOf(price),
    },
  };
}

function stackInputOf(
  stack: StackRow,
  context: UploadContext,
): CreatePantryItemInput {
  const packages = packagesOf(stack.id, context);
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
    ...openingStock(stack, packages, context),
    storage: storageInputOf(stack, packages),
    lastUsedAt: stack.lastUsedAt,
    tags: stack.tags,
    brand: stack.brand && { name: stack.brand.name },
    consumeUnit: stack.consumeUnit && { id: stack.consumeUnit.id },
    packageSize: contentsOf(stack.packageSize),
    thresholds: {
      minQuantity: heldQuantityInputOf(stack.minQuantity),
      restockQuantity: heldQuantityInputOf(stack.restockQuantity),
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
  const count = snapStock(batchHeld(pack));
  const stockAmount = stockOf(count, stack, pack.unitPrice);
  const unitPrice = paidPriceOf(pack);
  const size = contentsOf(pack.packageSize);
  const inside = contentsOf(pack.remaining);
  if (!size || !inside || isStackSize(stack, pack)) {
    return { stockAmount, unitPrice };
  }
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
function packageSendOf(
  stack: StackRow,
  pack: PackageRow,
  context: UploadContext,
): UploadSend {
  const lineId = boughtLineIdOf(pack, context);
  return needsRestock(stack, pack)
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
          ...(lineId !== undefined && { shoppingListItemId: lineId }),
        },
      })
    : sendOf(CreatePantryItemDocument, {
        input: {
          // Joining a stack, a create's id names the package it adds.
          id: pack.id,
          pantryId: stack.pantryId,
          item: { inline: { id: stack.itemId, name: stack.itemName } },
          ...stockOfPackage(stack, pack, lineId),
          packageSize: contentsOf(pack.packageSize),
          shouldForceAdd: true,
        },
      });
}

/** The account's copy of a stack the upload has created. */
const stackState =
  (id: string): HeldRead<PantryItemUploadStateQuery> =>
  () => {
    const client = requireApolloClient();
    return rawQuery(client, PantryItemUploadStateDocument, { id });
  };

/**
 * What freezes a stack holding food frozen past its date: the rest of that food,
 * then the move itself. One that joined a stack of the account's is not found,
 * and stays as that stack is kept.
 */
function freezingSends(stack: StackRow, context: UploadContext): UploadSend[] {
  const packages = packagesOf(stack.id, context);
  if (!wasFrozenPastDate(stack, packages)) return [];
  const opening = openingPackage(stack, packages);
  const { storageState } = stack;
  return [
    ...frozenPastDate(stack, packages)
      .filter(({ id }) => id !== opening?.id)
      .map(
        (pack): UploadSend => ({
          ...packageSendOf(stack, pack, context),
          makes: { table: 'pantry_item_batch', id: pack.id },
        }),
      ),
    sendAtHeldVersion(
      stackState(stack.id),
      UpdatePantryItemDocument,
      ({ pantryItem }) =>
        pantryItem && pantryItem.storageState !== storageState
          ? {
              input: {
                id: pantryItem.id,
                version: pantryItem.version,
                storage: { storageState },
              },
            }
          : null,
    ),
  ];
}

/** Turns on the alert a minimum asks for, which no create states. */
const alertSends = ({ id, minQuantity }: StackRow): UploadSend[] =>
  minQuantity
    ? [
        sendAtHeldVersion(
          stackState(id),
          UpdatePantryItemDocument,
          ({ pantryItem }) =>
            pantryItem && !pantryItem.isLowStockAlertEnabled
              ? {
                  input: {
                    id: pantryItem.id,
                    version: pantryItem.version,
                    isLowStockAlertEnabled: true,
                  },
                }
              : null,
        ),
      ]
    : [];

const stackOf = (
  { pantryItemId }: PackageRow,
  { rowsOf }: UploadContext,
): StackRow | undefined =>
  rowsOf(PANTRY_ITEM_TABLE).find(({ id }) => id === pantryItemId);

/** Pantries, the stacks in them, then each package a stack's create left out. */
export const PANTRY_DEVICE_UPLOADS = {
  pantry: uploadOf(PANTRY_TABLE, {
    kindKey: 'pantry',
    leavesOut: {},
    after: ['home'],
    sends: pantry => ({
      create: sendOf(CreatePantryDocument, {
        input: {
          id: pantry.id,
          homeId: pantry.homeId,
          name: pantry.name,
          description: pantry.description,
          isDefault: pantry.isDefault,
        },
      }),
      details: [],
    }),
    needs: pantry => [{ table: 'home', id: pantry.homeId }],
    label: pantry => pantry.name,
  }),
  pantry_item: uploadOf(PANTRY_ITEM_TABLE, {
    kindKey: 'pantry_item',
    leavesOut: {
      activeBatchCount: 'The server works it out',
      amountLeft: 'The server works it out',
      consumptionUnits: 'The server works it out',
      displayAmount: 'The server works it out',
      displayUnit: 'The server works it out',
      earliestBatchExpiresOn: 'The server works it out',
      estimatedConsumptionUnits: 'The server works it out',
      isLowStock: 'The server works it out',
      packageBreakdown: 'The server works it out',
      quantity: 'The server works it out',
      remaining: 'The server works it out',
      remainingPortions: 'The server works it out',
      restockUnits: 'The server works it out',
      stillGoodKind: 'The server works it out',
      stillGoodMaxDays: 'The server works it out',
      stillGoodStepDays: 'The server works it out',
      stockBreakdown: 'The server works it out',
      totalCost: 'The server works it out',
      trackingUnit: 'The amount held names it',
      expiryKind: 'No create says how a date was judged',
      ifFrozenExpiresOn: 'The server works it out',
      ifFrozenExpiryKind: 'The server works it out',
      ifThawedDaysLeft: 'The server works it out',
      ifThawedExpiryKind: 'The server works it out',
      willLoseDateIfFrozen: 'The server works it out',
      willLoseDateIfThawed: 'The server works it out',
      image: 'A photo needs an account',
      isLowStockAlertEnabled: 'A minimum turns it on',
      isWholePortionsOnly: 'The server works it out',
      purchase:
        'Its unit price and store state it, and no create dates a purchase',
      portionUnit: 'portionUnitId states it',
      'item.ancestors': 'The server works it out',
      'item.canEdit': 'The server works it out',
      'item.canSuggest': 'The server works it out',
      'item.categories.isPrimary': 'Only the first is sent',
      'item.coveredRootIds': 'The server works it out',
      'item.imageUrl': 'A photo needs an account',
      'item.images': 'A photo needs an account',
      'item.name': 'itemName states it',
      'item.photos': 'A photo needs an account',
      'item.rootId': 'The server works it out',
      'item.shelfLifeDays': 'The server works it out',
      'item.shelfLifeOpenedDays': 'The server works it out',
      'item.shownNutrition': 'The catalog’s own',
    },
    // A bought line holds the purchase the stock it became is from.
    after: ['pantry', 'shopping_list_item', 'storage_location', 'store'],
    sends: (stack, context) => ({
      create: sendOf(CreatePantryItemDocument, {
        input: stackInputOf(stack, context),
      }),
      details: [...freezingSends(stack, context), ...alertSends(stack)],
    }),
    needs: ({ pantryId, storageLocation: location, store }) => [
      { table: 'pantry', id: pantryId },
      ...(location && !isTypedLocation(location)
        ? rowNamed('storage_location', location.id)
        : []),
      ...rowNamed('store', store?.id),
    ],
    label: stack => stack.itemName,
  }),
  pantry_item_batch: uploadOf(PANTRY_ITEM_BATCH_TABLE, {
    kindKey: 'pantry_item_batch',
    leavesOut: {
      batchNumber: 'The server numbers its own',
      depletedAt: 'A package used up is not sent',
      wasteReason: 'A package used up is not sent',
      expiryKind: 'No create says how a date was judged',
      ifFrozenExpiresOn: 'The server works it out',
      ifFrozenExpiryKind: 'The server works it out',
      ifThawedDaysLeft: 'The server works it out',
      ifThawedExpiryKind: 'The server works it out',
      willLoseDateIfFrozen: 'The server works it out',
      willLoseDateIfThawed: 'The server works it out',
      isExpiryManual: 'No create says how a date was judged',
      isOpened: 'No create or restock states it',
      openedAt: 'No create or restock states it',
      purchase:
        'Its unit price and store state it, and no create dates a purchase',
      quantity: 'What is left of it is sent',
      totalCost: 'The server works it out',
      totalPrice: 'The unit price states it, sent only where there is a total',
    },
    after: ['pantry_item', 'store'],
    sends: (pack, context) => {
      const stack = stackOf(pack, context);
      if (!stack) return NOTHING_SENT;
      const packages = packagesOf(stack.id, context);
      const sentWithStack = [
        openingPackage(stack, packages),
        ...frozenPastDate(stack, packages),
      ];
      const isSentHere =
        packages.some(({ id }) => id === pack.id) &&
        !sentWithStack.some(sent => sent?.id === pack.id);
      return isSentHere
        ? { create: packageSendOf(stack, pack, context), details: [] }
        : NOTHING_SENT;
    },
    needs: ({ store }) => rowNamed('store', store?.id),
    partOf: ({ pantryItemId }) => ({ table: 'pantry_item', id: pantryItemId }),
    label: (pack, context) => stackOf(pack, context)?.itemName ?? '',
  }),
} satisfies DeviceUploads;
