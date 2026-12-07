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
import { typedExpiryKind } from './restatedStack';
import { readingOf } from './stockRows';
import type { LocalPantryItem } from './writeLocalPantryItem';
import {
  LocalStackRow_AmountUnitFragmentDoc,
  LocalStackRow_BrandFragmentDoc,
  LocalStackRow_ItemFragmentDoc,
  LocalStackRow_SizeUnitFragmentDoc,
  LocalStackRow_UnitFragmentDoc,
} from './localStackRow.generated';

const { fields, records } = PANTRY_ITEM_DEFAULTS;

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
  const unit = row.unitId
    ? cachedRecord(cache, LocalStackRow_UnitFragmentDoc, {
        ...fields.unit,
        id: row.unitId,
      })
    : fields.unit;
  const costPerUnit: PantryItemFields['costPerUnit'] = row.costPerUnit
    ? {
        __typename: 'CurrencyAmount',
        amount: row.costPerUnit.amount,
        currencyCode: row.costPerUnit.currencyCode,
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
    item: cachedRecord(cache, LocalStackRow_ItemFragmentDoc, {
      ...fields.item,
      id: firstNonBlank(row.itemId) ?? localItemIdFor(id),
      name: row.itemName,
    }),
    quantity,
    // Fresh stock: every package is whole, so what is held is the count.
    heldQuantity: quantity,
    stockBreakdown: {
      ...fields.stockBreakdown,
      fullPackages: Math.floor(quantity),
    },
    unit,
    amountLeft: readingOf(unit, quantity, unit.id),
    displayAmount: {
      ...fields.displayAmount,
      quantity,
      unit: row.unitId
        ? cachedRecord(cache, LocalStackRow_AmountUnitFragmentDoc, {
            ...fields.displayAmount.unit,
            id: row.unitId,
          })
        : fields.displayAmount.unit,
    },
    ...(row.packageSize && {
      netWeight: row.packageSize.netWeight,
      netWeightUnit: cachedRecord(cache, LocalStackRow_SizeUnitFragmentDoc, {
        ...records.netWeightUnit,
        id: row.packageSize.netWeightUnitId,
      }),
      remainingNetWeight:
        row.remainingNetWeight === undefined
          ? quantity * row.packageSize.netWeight
          : row.remainingNetWeight,
    }),
    ...(row.portions && {
      portionUnitId: row.portions.unitId,
      portionUnit: cachedRecord(cache, LocalStackRow_SizeUnitFragmentDoc, {
        ...records.portionUnit,
        id: row.portions.unitId,
      }),
      portionsPerTrackingUnit: row.portions.perPackage,
      remainingPortions: quantity * row.portions.perPackage,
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
    minQuantity: row.minQuantity ?? null,
    restockQuantity: row.restockQuantity ?? null,
    condition: row.condition ?? fields.condition,
    acquisitionMethod: row.acquisitionMethod ?? fields.acquisitionMethod,
    tags: row.tags ?? [],
    storageNotes: row.storageNotes ?? null,
    costPerUnit,
    totalCost: costPerUnit && {
      __typename: 'CurrencyAmount',
      amount: costPerUnit.amount * quantity,
      currencyCode: costPerUnit.currencyCode,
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
