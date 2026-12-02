/**
 * Test fixture builders that match the production GraphQL document selection
 * for `GetPantry`. Use with `seedQuery(cache, { query: GetPantryDocument, ... })`
 * to seed the cache without losing fields to selection-set mismatches.
 *
 * Production code reads `normalizePantry(pantry).items`, but the document
 * selects `pantry.itemsConnection.edges.node`. The fixture emits the Connection
 * shape so the real `normalizePantry` runs end-to-end in tests.
 */

import type { ApolloCache } from '@apollo/client';
import type { Unmasked } from '@apollo/client/masking';
import {
  ItemCondition,
  StorageState,
  StorageType,
  UnitType,
} from '#graphql/generated/schemaTypes';
import {
  GetPantryDocument,
  type GetPantryQuery,
} from '#features/pantry/graphql/pantry.generated';
import { todayKey } from '#utils/dateUtils';
import { seedQuery } from '../apolloMockProvider';
import { asAbbreviation, readingAsAbbreviation } from './unitLabels';

// The document's own shapes. Annotating a builder with one narrows every
// `__typename` inside it, and fails the build when the selection gains a field
// the fixture does not supply.
type Pantry = NonNullable<Unmasked<GetPantryQuery>['pantry']>;
type PantryItemNode = Pantry['itemsConnection']['edges'][number]['node'];
type StorageLocationNode =
  Pantry['home']['storageLocationsConnection']['edges'][number]['node'];
type PageInfo = Pantry['itemsConnection']['pageInfo'];

const pageInfo = (): PageInfo => ({
  __typename: 'PageInfo',
  hasNextPage: false,
  endCursor: null,
});

export interface PantryItemFixture {
  id: string;
  itemName?: string;
  quantity?: number;
  heldQuantity?: number;
}

export interface StorageLocationFixture {
  id: string;
  name?: string;
  type?: StorageType;
  temperature?: StorageState | null;
}

export interface PantryFixture {
  id: string;
  homeId?: string;
  name?: string;
  description?: string | null;
  isDefault?: boolean;
  version?: number;
  items?: PantryItemFixture[];
  storageLocations?: StorageLocationFixture[];
  totalItems?: number;
}

// Generic over the literal typename strings so the inferred return preserves
// `__typename: 'PantryItemConnection'` (etc.) rather than widening to `string`,
// which lets the builders below satisfy the generated query types.
function connection<TN extends string, ET extends string, T>(
  typename: TN,
  edgeTypename: ET,
  nodes: T[],
  totalCount?: number,
) {
  return {
    __typename: typename,
    edges: nodes.map((node, i) => ({
      __typename: edgeTypename,
      cursor: `c${i}`,
      node,
    })),
    pageInfo: pageInfo(),
    totalCount: totalCount ?? nodes.length,
  };
}

// A count reads as stored in both systems.
function countHeld(value: number): PantryItemNode['amountLeft'] {
  const reading: PantryItemNode['amountLeft']['metric'] = readingAsAbbreviation(
    {
      __typename: 'MeasureReading',
      value,
      unitId: 'unit-piece',
      symbol: 'pc',
      displayAsFraction: false,
      type: UnitType.Count,
    },
  );
  return {
    __typename: 'Measure',
    value,
    unitId: 'unit-piece',
    metric: reading,
    imperial: reading,
  };
}

/** Build a single PantryItem node matching PantryItemDisplay fragment selection. */
function pantryItemNode(item: PantryItemFixture): PantryItemNode {
  return {
    __typename: 'PantryItem',
    version: 1,
    id: item.id,
    itemId: `item-${item.id}`,
    itemName: item.itemName ?? `Item ${item.id}`,
    quantity: item.quantity ?? 1,
    heldQuantity: item.heldQuantity ?? item.quantity ?? 1,
    stockBreakdown: {
      __typename: 'StockBreakdown',
      fullPackages: Math.floor(item.heldQuantity ?? item.quantity ?? 1),
    },
    image: null,
    // Shown in the unit it counts in, as the server shows a stack of pieces.
    displayAmount: {
      __typename: 'DisplayAmount',
      quantity: item.heldQuantity ?? item.quantity ?? 1,
      localizedSymbol: 'pc',
      fraction: null,
      unit: asAbbreviation({
        __typename: 'Unit',
        id: 'unit-piece',
        symbol: 'pc',
      }),
    },
    amountLeft: countHeld(item.heldQuantity ?? item.quantity ?? 1),
    portionsPerTrackingUnit: null,
    consumeUnit: null,
    createdAt: '2026-01-01',
    updatedAt: '2026-01-01',
    storageState: StorageState.Ambient,
    expiresOn: null,
    expiryKind: null,
    isLowStock: false,
    lastUsedAt: null,
    netWeight: null,
    remainingNetWeight: null,
    portionUnitId: null,
    portionUnit: null,
    remainingPortions: null,
    activeBatchCount: 0,
    item: {
      __typename: 'Item',
      version: 1,
      id: `item-${item.id}`,
      imageUrl: null,
      images: [],
    },
    unit: asAbbreviation({
      __typename: 'Unit',
      id: 'unit-piece',
      name: 'piece',
      symbol: 'pc',
      type: UnitType.Count,
      displayAsFraction: false,
      commonFractions: null,
    }),
    displayUnit: null,
    netWeightUnit: null,
    storageLocation: null,
    packageBreakdown: null,
    pantryId: 'pantry-1',
    minQuantity: null,
    restockQuantity: null,
    condition: ItemCondition.Good,
    storageNotes: null,
    tags: [],
    brand: null,
    packageSize: null,
  };
}

function storageLocationNode(loc: StorageLocationFixture): StorageLocationNode {
  return {
    __typename: 'StorageLocation',
    version: 1,
    id: loc.id,
    name: loc.name ?? `Location ${loc.id}`,
    type: loc.type ?? StorageType.PantryShelf,
    color: null,
    temperature: loc.temperature ?? null,
    isDefault: false,
    currentItemCount: 0,
    parentLocation: null,
  };
}

/**
 * Build the full `GetPantry` query result. Pass to
 * `seedQuery(cache, { query: GetPantryDocument, variables: { id }, data: ... })`.
 */
export function pantryData(pantry: PantryFixture): Unmasked<GetPantryQuery> {
  const items = pantry.items ?? [];
  const storageLocations = pantry.storageLocations ?? [];
  const homeId = pantry.homeId ?? 'h1';
  return {
    __typename: 'Query',
    pantry: {
      __typename: 'Pantry',
      id: pantry.id,
      homeId,
      name: pantry.name ?? `Pantry ${pantry.id}`,
      description: pantry.description ?? null,
      isDefault: pantry.isDefault ?? false,
      version: pantry.version ?? 1,
      stats: {
        __typename: 'PantryStats',
        totalItems: pantry.totalItems ?? items.length,
        expiringCount: 0,
        expiredCount: 0,
        lowStockCount: 0,
        storageStateCounts: {
          __typename: 'StorageStateCounts',
          refrigerated: 0,
          frozen: 0,
          ambient: items.length,
          none: 0,
        },
        storageLocationCounts: [],
      },
      itemsConnection: connection(
        'PantryItemConnection',
        'PantryItemEdge',
        items.map(pantryItemNode),
        pantry.totalItems ?? items.length,
      ),
      home: {
        __typename: 'Home',
        id: homeId,
        version: 1,
        storageLocationsConnection: connection(
          'StorageLocationConnection',
          'StorageLocationEdge',
          storageLocations.map(storageLocationNode),
        ),
      },
    },
  };
}

/** The pantry read's variables, as its screen asks: the first page, today. */
export const pantryReadOf = (id: string) => ({
  id,
  itemsFirst: 50,
  storageLocationsFirst: 20,
  today: todayKey(),
});

/** Seeds a pantry as its screen reads it; `data` when a row needs shaping. */
export function seedPantry(
  cache: ApolloCache,
  pantry: PantryFixture,
  data: Unmasked<GetPantryQuery> = pantryData(pantry),
): void {
  seedQuery(cache, {
    query: GetPantryDocument,
    variables: pantryReadOf(pantry.id),
    data,
  });
}

/** A pantry as its screen reads it now; `optimistic: false` is the server's. */
export const readPantry = (cache: ApolloCache, id: string, optimistic = true) =>
  cache.readQuery({
    query: GetPantryDocument,
    variables: pantryReadOf(id),
    optimistic,
  })?.pantry;

/** The pantry's rows, as its screen lists them now. */
export const pantryRows = (cache: ApolloCache, id: string, optimistic = true) =>
  readPantry(cache, id, optimistic)?.itemsConnection.edges.map(
    edge => edge.node,
  ) ?? [];
