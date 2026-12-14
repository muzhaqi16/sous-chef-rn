import type { ApolloCache } from '@apollo/client';
import { StorageType } from '#graphql/generated/schemaTypes';
import { cachedRecord } from '#replica/cachedRecord';
import type { RowRead } from '#replica/rowWrites';
import { heldStorageLocation } from '#entities/storageLocation/localStorageLocation';
import { firstNonBlank } from '#domain/firstNonBlank';
import {
  PANTRY_ITEM_DEFAULTS,
  type PantryItemFields,
} from './pantryRows.generated';
import { figureIn, unitRef, unitsReadIn } from '#entities/unit/unitData';
import { typedExpiryKind } from './restatedStack';
import { readingOf } from './stockRows';
import type { LocalPantryItem } from './writeLocalPantryItem';
import {
  LocalStackRow_BrandFragmentDoc,
  LocalStackRow_ItemFragmentDoc,
} from './localStackRow.generated';

const { fields, records } = PANTRY_ITEM_DEFAULTS;

/** Catalog item `id`, as the online tier holds it whole, else named `name` only. */
export const cachedStackItem = (
  cache: ApolloCache,
  id: string,
  name: string,
): PantryItemFields['item'] =>
  cachedRecord(cache, LocalStackRow_ItemFragmentDoc, {
    ...fields.item,
    id,
    name,
  });

/** The `Item` a free-text row points at until the server answers with one. */
const localItemIdFor = (pantryItemId: string): string =>
  `local-item-${pantryItemId}`;

/**
 * A stack a write makes, as the replica's row, complete until the server
 * answers: what the write knows, else what the online tier holds of the
 * entities it names, else the table's default.
 */
export function completeLocalStack(
  read: RowRead,
  cache: ApolloCache,
  id: string,
  row: LocalPantryItem,
  now: string,
): PantryItemFields {
  const quantity = row.quantity ?? 1;
  // The stated unit only: the API resolves an unstated one from data the device lacks.
  const unit = row.unitId ? unitRef(row.unitId) : fields.trackingUnit;
  const size = row.packageSize;
  const units = unitsReadIn(
    read,
    size ? [unit.id, size.netWeightUnitId] : [unit.id],
  );
  const remaining = size
    ? row.remainingNetWeight === undefined
      ? quantity * size.netWeight
      : row.remainingNetWeight
    : null;
  // Figures the write states are in the stack's own unit, as the server holds them.
  const inUnit = (value: number) => figureIn(value, unit.id);
  const unitCost: PantryItemFields['unitCost'] = row.costPerUnit
    ? {
        __typename: 'UnitPrice',
        money: {
          __typename: 'CurrencyAmount',
          amount: row.costPerUnit.amount,
          currencyCode: row.costPerUnit.currencyCode,
        },
        per: inUnit(1),
      }
    : null;
  return {
    ...fields,
    id,
    version: 1,
    createdAt: now,
    updatedAt: now,
    pantryId: row.pantryId,
    itemId: row.itemId ?? '',
    itemName: row.itemName,
    // The typed name stands in only where the device holds no catalog name.
    item: cachedStackItem(
      cache,
      firstNonBlank(row.itemId) ?? localItemIdFor(id),
      row.itemName,
    ),
    quantity: { __typename: 'Quantity', value: quantity },
    // Fresh stock: every package is whole, so what is held is the count.
    heldQuantity: inUnit(quantity),
    stockBreakdown: {
      ...fields.stockBreakdown,
      fullPackages: Math.floor(quantity),
    },
    trackingUnit: unit,
    amountLeft: readingOf(units.get(unit.id), quantity, unit.id),
    displayAmount: { ...fields.displayAmount, value: quantity, unit },
    ...(size && {
      packageSize: {
        ...readingOf(
          units.get(size.netWeightUnitId),
          size.netWeight,
          size.netWeightUnitId,
        ),
        unit: unitRef(size.netWeightUnitId),
      },
      remaining:
        remaining === null
          ? null
          : readingOf(
              units.get(size.netWeightUnitId),
              remaining,
              size.netWeightUnitId,
            ),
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
      ? {
          ...records.storageLocation,
          id: `optimistic-loc-${id}`,
          name: row.location,
          type: StorageType.Custom,
        }
      : null,
    storageState: row.storageState ?? fields.storageState,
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
    unitCost,
    totalCost: unitCost && {
      __typename: 'CurrencyAmount',
      amount: unitCost.money.amount * quantity,
      currencyCode: unitCost.money.currencyCode,
    },
    brand: row.brand
      ? {
          ...cachedRecord(cache, LocalStackRow_BrandFragmentDoc, {
            ...records.brand,
            id: row.brand.id,
          }),
          name: row.brand.name,
        }
      : null,
    store: row.store
      ? { __typename: 'Store', id: row.store.id, name: row.store.name }
      : null,
  };
}
