import type { ApolloCache } from '@apollo/client';
import { localBrand } from '#entities/brand/localBrand';
import { categoryRows } from '#entities/category/categoryRows.generated';
import { heldStackItems } from '#entities/item/heldItem';
import { cachedRecord } from '#replica/cachedRecord';
import type { CaptureContext } from '#replica/pendingWrite';
import type { RowRead } from '#replica/rowWrites';
import { piecesHeld } from '#entities/unit/domain/piecesHeld';
import { pieceUnitIn } from '#entities/unit/domain/pieceUnit';
import {
  heldStorageLocation,
  localStorageLocation,
} from '#entities/storageLocation/localStorageLocation';
import { firstNonBlank } from '#domain/firstNonBlank';
import {
  PANTRY_ITEM_DEFAULTS,
  type PantryItemFields,
} from './pantryRows.generated';
import { figureIn, unitRef, unitsReadIn } from '#entities/unit/unitData';
import {
  AMOUNT_SCALE,
  decimalOf,
  RATE_SCALE,
} from '#entities/currency/moneyInput';
import { keptCategory } from './domain/keptCategory';
import { packageSizeAt } from './restatedPackages';
import { typedExpiryKind } from './restatedStack';
import { readingOf } from './stockRows';
import type { LocalPantryItem } from './writeLocalPantryItem';
import { LocalStackRow_ItemFragmentDoc } from './localStackRow.generated';

const { fields, records } = PANTRY_ITEM_DEFAULTS;

type HeldStackItems = ReturnType<typeof heldStackItems>;

/**
 * Catalog item `id` as the online tier and `held` have it, else named `name`
 * only: the foods it covers are the server's to say.
 */
const stackItem = (
  held: HeldStackItems,
  cache: ApolloCache,
  id: string,
  name: string,
): PantryItemFields['item'] => ({
  ...fields.item,
  ...cachedRecord(cache, LocalStackRow_ItemFragmentDoc, {
    ...fields.item,
    name,
    ...held.get(id),
    id,
  }),
});

/** Catalog item `id`, named `name` where the device knows nothing of it. */
export const knownStackItem = (
  read: RowRead,
  cache: ApolloCache,
  id: string,
  name: string,
): PantryItemFields['item'] =>
  stackItem(heldStackItems(read, [id]), cache, id, name);

/** The `Item` a free-text row points at until the server answers with one. */
const localItemIdFor = (pantryItemId: string): string =>
  `local-item-${pantryItemId}`;

/** The unit an add states, else the piece where no server will pick one. */
function countedIn(
  read: RowRead,
  unitId: string | null | undefined,
  ownsRows: boolean,
): PantryItemFields['trackingUnit'] {
  if (unitId) return unitRef(unitId);
  // With a server the unit waits: it resolves one from data the device lacks.
  const piece = ownsRows ? pieceUnitIn(unitsReadIn(read).values()) : undefined;
  return piece ? unitRef(piece.id) : fields.trackingUnit;
}

/** What packs of `size` hold together, where the stack is counted in it. */
const piecesIn = (
  read: RowRead,
  size: LocalPantryItem['packageSize'],
  amount: number | null,
  unitId: string,
): number | null =>
  size && amount !== null && unitId
    ? piecesHeld(
        { amount, unitId: size.netWeightUnitId },
        unitId,
        unitsReadIn(read, [unitId, size.netWeightUnitId]),
      )?.quantity ?? null
    : null;

/** The category an add keeps, as its item's own. */
function categoriesOf(
  read: RowRead,
  id: string,
  name: string | null | undefined,
): PantryItemFields['item']['categories'] {
  if (!name?.trim()) return [];
  const { category } = keptCategory(read.select(categoryRows), name);
  return category
    ? [
        {
          __typename: 'ItemCategory',
          id: `local-category-${id}`,
          isPrimary: true,
          category: {
            __typename: 'Category',
            id: category.id,
            version: category.version,
          },
        },
      ]
    : [];
}

type StackSource = Pick<CaptureContext, 'cache' | 'ownsRows'>;

/** A stack a write makes, under the id it is given. */
type NewStack = { id: string; row: LocalPantryItem };

function completeStack(
  read: RowRead,
  { cache, ownsRows }: StackSource,
  held: HeldStackItems,
  { id, row }: NewStack,
  now: string,
): PantryItemFields {
  const count = row.quantity ?? 1;
  const unit = countedIn(read, row.unitId, ownsRows);
  const remaining = row.packageSize
    ? row.remainingNetWeight === undefined
      ? count * row.packageSize.netWeight
      : row.remainingNetWeight
    : null;
  // Packs of the unit the stack is counted in are what they hold, unsized.
  const pieces = piecesIn(read, row.packageSize, remaining, unit.id);
  const quantity = pieces ?? count;
  const size = pieces === null ? row.packageSize : null;
  // Figures the write states are in the stack's own unit, as the server holds them.
  const inUnit = (value: number) => figureIn(value, unit.id);
  const cost = row.costPerUnit;
  const categories = categoriesOf(read, id, row.category);
  const item = stackItem(
    held,
    cache,
    firstNonBlank(row.itemId) ?? localItemIdFor(id),
    // The typed name stands in only where the device holds no catalog name.
    row.itemName,
  );
  return {
    ...fields,
    id,
    createdAt: now,
    updatedAt: now,
    pantryId: row.pantryId,
    itemId: row.itemId ?? '',
    itemName: row.itemName,
    item: categories.length > 0 ? { ...item, categories } : item,
    quantity: { __typename: 'Quantity', value: quantity },
    // Fresh stock: every package is whole, so what is held is the count.
    heldQuantity: inUnit(quantity),
    stockBreakdown: {
      ...fields.stockBreakdown,
      fullPackages: Math.floor(quantity),
    },
    trackingUnit: unit,
    amountLeft: readingOf(quantity, unit.id),
    displayAmount: { ...fields.displayAmount, value: quantity, unit },
    ...(size && {
      packageSize: packageSizeAt({
        value: size.netWeight,
        unitId: size.netWeightUnitId,
      }),
      remaining:
        remaining === null ? null : readingOf(remaining, size.netWeightUnitId),
    }),
    ...(row.portions && {
      portionUnitId: row.portions.unitId,
      portionUnit: unitRef(row.portions.unitId),
      portionsPerTrackingUnit: row.portions.perPackage,
      remainingPortions: {
        __typename: 'Quantity',
        value: quantity * row.portions.perPackage,
        unitId: row.portions.unitId,
      },
    }),
    // A picked location is a home row, which only the replica holds.
    storageLocation: row.storageLocationId
      ? heldStorageLocation(read, row.storageLocationId) ?? {
          ...records.storageLocation,
          id: row.storageLocationId,
        }
      : row.location
      ? localStorageLocation(null, row.location)
      : null,
    // Named nowhere, it goes where its item is kept, as the server puts it.
    storageState: row.storageState ?? item.storageState,
    expiresOn: row.expiresOn ?? null,
    // A date on a new row was typed, so stated; none waits for the server's estimate.
    expiryKind: typedExpiryKind(row.expiresOn ?? null),
    minQuantity: row.minQuantity == null ? null : inUnit(row.minQuantity),
    restockQuantity:
      row.restockQuantity == null ? null : inUnit(row.restockQuantity),
    condition: row.condition ?? fields.condition,
    acquisitionMethod: row.acquisitionMethod ?? fields.acquisitionMethod,
    tags: row.tags ?? [],
    storageNotes: row.storageNotes ?? null,
    unitCost: cost
      ? {
          __typename: 'UnitPrice',
          money: {
            __typename: 'CurrencyAmount',
            // Stated for one pack, and held for one of what the stack counts.
            amount: decimalOf(
              pieces ? (cost.amount * count) / pieces : cost.amount,
              RATE_SCALE,
            ),
            currencyCode: cost.currencyCode,
          },
          per: inUnit(1),
        }
      : null,
    totalCost: cost
      ? {
          __typename: 'CurrencyAmount',
          amount: decimalOf(cost.amount * count, AMOUNT_SCALE),
          currencyCode: cost.currencyCode,
        }
      : null,
    brand: row.brand ? localBrand(cache, row.brand.id, row.brand.name) : null,
    store: row.store
      ? { __typename: 'Store', id: row.store.id, name: row.store.name }
      : null,
  };
}

/**
 * The stacks a write makes, as the replica's rows, complete until the server
 * answers: what the write knows, else what the online tier and the device's
 * rows hold of the entities it names, else the table's default.
 */
export function completeLocalStacks(
  read: RowRead,
  source: StackSource,
  stacks: readonly NewStack[],
  now: string,
): PantryItemFields[] {
  const ids = stacks.flatMap(({ row }) => firstNonBlank(row.itemId) ?? []);
  const held = heldStackItems(read, ids);
  return stacks.map(stack => completeStack(read, source, held, stack, now));
}
