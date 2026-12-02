import type { ApolloCache } from '@apollo/client';
import {
  StorageType,
  type AcquisitionMethod,
  type ItemCondition,
  type StorageState,
  type PackageSizeInput,
} from '#graphql/generated/schemaTypes';
import { writeLocalEntity } from '#apollo/utils/writeLocalEntity';
import type { Money } from '#domain/money';
import { firstNonBlank } from '#utils/firstNonBlank';
import { GetPantryItemBatchesDocument } from './batches.generated';
import { localAmountLeft } from './stock';
import { typedExpiryKind } from './restatedStack';
import { WriteLocalPantryItem_RowFragmentDoc } from './writeLocalPantryItem.generated';
import {
  NEUTRAL_LOCAL_PANTRY_ITEM,
  NEUTRAL_LOCAL_PANTRY_ITEM_BY_TYPE,
} from './writeLocalPantryItemNeutral.generated';

/** What a create site knows about the row it adds. */
export interface LocalPantryItem {
  pantryId: string;
  itemName: string;
  /** The catalog item; a free-text create has none and gets a stand-in. */
  itemId?: string | null;
  quantity?: number | null;
  /** The stated unit only: the API resolves an unstated one from data the device lacks. */
  unitId?: string | null;
  storageState?: StorageState | null;
  expiresOn?: string | null;
  /** A picked location, shown as the pantry holds it. */
  storageLocationId?: string | null;
  /** A free-text location's name. */
  location?: string | null;
  minQuantity?: number | null;
  restockQuantity?: number | null;
  condition?: ItemCondition | null;
  acquisitionMethod?: AcquisitionMethod | null;
  tags?: string[] | null;
  storageNotes?: string | null;
  /** A typed cost, in the currency it was typed in. */
  costPerUnit?: Money | null;
  /** What one package holds as a count: 10 cans to the case. */
  portions?: { unitId: string; perPackage: number } | null;
  packageSize?: PackageSizeInput | null;
  /** An aggregate of acquisitions whose sizes differ; null needs server conversion. */
  remainingNetWeight?: number | null;
  brand?: { id: string; name: string } | null;
  store?: { id: string; name: string } | null;
}

/** The `Item` a free-text row points at until the server answers with one. */
const localItemIdFor = (pantryItemId: string): string =>
  `local-item-${pantryItemId}`;

/**
 * What a local-first create knows of its row, the same for Apollo's cache and
 * the replica: the rest is held data or the schema's neutral (`neutral`),
 * until the server's row replaces it. `amountLeft` is the writer's, as it
 * reads its unit where the row is written.
 */
export function knownLocalPantryItem(
  id: string,
  row: LocalPantryItem,
  now: string,
) {
  const quantity = row.quantity ?? 1;
  const unit = row.unitId
    ? { __typename: 'Unit', id: row.unitId }
    : NEUTRAL_LOCAL_PANTRY_ITEM.unit;
  const costPerUnit = row.costPerUnit ?? null;
  return {
    neutral: {
      ...NEUTRAL_LOCAL_PANTRY_ITEM,
      // The typed name stands in only where the device holds no catalog name.
      item: { ...NEUTRAL_LOCAL_PANTRY_ITEM.item, name: row.itemName },
    },
    neutralByType: NEUTRAL_LOCAL_PANTRY_ITEM_BY_TYPE,
    quantity,
    unitId: unit.id,
    known: {
      __typename: 'PantryItem',
      id,
      version: 1,
      createdAt: now,
      updatedAt: now,
      pantryId: row.pantryId,
      itemId: row.itemId ?? '',
      itemName: row.itemName,
      item: {
        __typename: 'Item',
        id: firstNonBlank(row.itemId) ?? localItemIdFor(id),
      },
      quantity,
      // Fresh stock: every package is whole, so what is held is the count.
      heldQuantity: quantity,
      stockBreakdown: {
        __typename: 'StockBreakdown',
        fullPackages: Math.floor(quantity),
      },
      unit,
      displayAmount: { __typename: 'DisplayAmount', quantity, unit },
      ...(row.packageSize && {
        netWeight: row.packageSize.netWeight,
        netWeightUnitId: row.packageSize.netWeightUnitId,
        netWeightUnit: {
          __typename: 'Unit',
          id: row.packageSize.netWeightUnitId,
        },
        remainingNetWeight:
          row.remainingNetWeight === undefined
            ? quantity * row.packageSize.netWeight
            : row.remainingNetWeight,
      }),
      ...(row.portions && {
        portionUnitId: row.portions.unitId,
        portionUnit: { __typename: 'Unit', id: row.portions.unitId },
        portionsPerTrackingUnit: row.portions.perPackage,
        remainingPortions: quantity * row.portions.perPackage,
      }),
      storageLocation: row.storageLocationId
        ? { __typename: 'StorageLocation', id: row.storageLocationId }
        : row.location
        ? {
            __typename: 'StorageLocation',
            id: `optimistic-loc-${id}`,
            name: row.location,
            type: StorageType.Custom,
          }
        : null,
      storageState: row.storageState ?? undefined,
      expiresOn: row.expiresOn ?? null,
      // A date on a new row was typed, so stated; none waits for the server's estimate.
      expiryKind: typedExpiryKind(row.expiresOn ?? null),
      minQuantity: row.minQuantity ?? null,
      restockQuantity: row.restockQuantity ?? null,
      condition: row.condition ?? undefined,
      acquisitionMethod: row.acquisitionMethod ?? undefined,
      tags: row.tags ?? [],
      storageNotes: row.storageNotes ?? null,
      costPerUnit: costPerUnit && {
        __typename: 'CurrencyAmount',
        ...costPerUnit,
      },
      totalCost: costPerUnit && {
        __typename: 'CurrencyAmount',
        amount: costPerUnit.amount * quantity,
        currencyCode: costPerUnit.currencyCode,
      },
      brand: row.brand ? { __typename: 'Brand', ...row.brand } : null,
      store: row.store ? { __typename: 'Store', ...row.store } : null,
    },
  };
}

/**
 * Writes a local-first create's row complete for every screen that reads a
 * pantry item, so it renders from the cache before the server has it. What the
 * create does not know is held data or the schema's neutral value, until the
 * server's row replaces it.
 */
export function writeLocalPantryItem(
  cache: ApolloCache,
  id: string,
  row: LocalPantryItem,
  now: string,
): void {
  const { neutral, neutralByType, quantity, unitId, known } =
    knownLocalPantryItem(id, row, now);
  writeLocalEntity(cache, {
    fragment: WriteLocalPantryItem_RowFragmentDoc,
    fragmentName: 'writeLocalPantryItem_row',
    neutral,
    neutralByType,
    known: { ...known, amountLeft: localAmountLeft(cache, quantity, unitId) },
  });

  // Batches are their own query, keyed on `pantryItemId`; empty is what a new
  // row has, and what lets its detail screen render offline.
  cache.writeQuery({
    query: GetPantryItemBatchesDocument,
    variables: { pantryItemId: id },
    data: {
      __typename: 'Query',
      pantryItemBatchesConnection: {
        __typename: 'PantryItemBatchConnection',
        totalCount: 0,
        pageInfo: {
          __typename: 'PageInfo',
          hasNextPage: false,
          endCursor: null,
        },
        edges: [],
      },
    },
  });
}
