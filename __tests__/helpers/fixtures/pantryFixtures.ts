/**
 * A pantry, its stacks and its home's locations as the replica holds them. A
 * suite using them opens the replica (`holdListsInReplica`) and lands them
 * with `landPantry`; each row is completed from the SDL for the feed's
 * selection, so a fixture states only what its test turns on.
 */
import {
  StorageState,
  StorageType,
  SyncScopeKind,
  UnitType,
} from '#graphql/generated/schemaTypes';
import {
  PANTRY_ITEM_BATCH_TABLE,
  PANTRY_ITEM_TABLE,
  type PantryItemBatchRow,
  type PantryItemRow,
} from '#entities/pantryItem/pantryRows.generated';
import { heldReplica } from '#replica/heldReplica';
import { reachOf } from '#replica/localReplica';
import { decodeRow } from '#replica/rowTables';
import { landListSeed } from '../apolloMockProvider';
import { holdScopes } from '../listRowSeed';
import { asAbbreviation, readingAsAbbreviation } from './unitLabels';

export interface PantryItemFixture {
  id: string;
  itemName?: string;
  quantity?: number;
  heldQuantity?: number;
  unit?: Record<string, unknown>;
  displayUnit?: Record<string, unknown>;
  netWeightUnit?: Record<string, unknown>;
  /** Any other column of the row, as the server states it. */
  fields?: Record<string, unknown>;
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
}

const piece = {
  __typename: 'Unit',
  id: 'unit-piece',
  name: 'piece',
  symbol: 'pc',
  type: UnitType.Count,
  displayAsFraction: false,
  commonFractions: null,
};

/** A stack of pieces, undated and stocked, as the feed lands it. */
export function stackRow(pantryId: string, item: PantryItemFixture) {
  const held = item.heldQuantity ?? item.quantity ?? 1;
  const reading = readingAsAbbreviation({
    __typename: 'MeasureReading',
    value: held,
    unitId: piece.id,
    symbol: piece.symbol,
    displayAsFraction: false,
    type: UnitType.Count,
  });
  return {
    __typename: 'PantryItem',
    id: item.id,
    version: 1,
    pantryId,
    itemId: `item-${item.id}`,
    itemName: item.itemName ?? `Item ${item.id}`,
    quantity: item.quantity ?? 1,
    heldQuantity: held,
    stockBreakdown: { __typename: 'StockBreakdown', fullPackages: held },
    displayAmount: {
      __typename: 'DisplayAmount',
      quantity: held,
      localizedSymbol: piece.symbol,
      fraction: null,
      unit: asAbbreviation({
        __typename: 'Unit',
        id: piece.id,
        symbol: piece.symbol,
      }),
    },
    amountLeft: {
      __typename: 'Measure',
      value: held,
      unitId: piece.id,
      metric: reading,
      imperial: reading,
    },
    unit: item.unit ?? asAbbreviation(piece),
    displayUnit: item.displayUnit ?? null,
    consumeUnit: null,
    netWeightUnit: item.netWeightUnit ?? null,
    portionUnit: null,
    remainingNetWeight: null,
    remainingPortions: null,
    activeBatchCount: 0,
    item: { __typename: 'Item', id: `item-${item.id}`, version: 1 },
    storageState: StorageState.Ambient,
    storageLocation: null,
    expiresOn: null,
    expiryKind: null,
    isLowStock: false,
    minQuantity: null,
    createdAt: '2026-01-01',
    updatedAt: '2026-01-01',
    ...item.fields,
  };
}

/**
 * The feed has read `pantry` in full: its row, its stacks and its home's
 * locations, beside the pantries it holds already.
 */
export function landPantry(pantry: PantryFixture): void {
  const homeId = pantry.homeId ?? 'h1';
  landListSeed([
    {
      __typename: 'Pantry',
      id: pantry.id,
      version: pantry.version ?? 1,
      homeId,
      name: pantry.name ?? `Pantry ${pantry.id}`,
      description: pantry.description ?? null,
      isDefault: pantry.isDefault ?? false,
    },
    ...(pantry.items ?? []).map(item => stackRow(pantry.id, item)),
    ...(pantry.storageLocations ?? []).map(location => ({
      __typename: 'StorageLocation',
      id: location.id,
      version: 1,
      homeId,
      name: location.name ?? `Location ${location.id}`,
      type: location.type ?? StorageType.PantryShelf,
      temperature: location.temperature ?? null,
      isDefault: false,
      parentLocation: null,
    })),
  ]);
  const store = heldReplica();
  const held = store ? reachOf(store, SyncScopeKind.Pantry) : null;
  holdScopes(SyncScopeKind.Pantry, [...(held ?? []), pantry.id]);
}

/** A stack's row as the device shows it now, its pending writes included. */
export function heldStack(id: string): PantryItemRow | null {
  const [row] =
    heldReplica()?.read(
      `SELECT * FROM ${PANTRY_ITEM_TABLE.name} WHERE id = ?`,
      [id],
    ) ?? [];
  return row ? decodeRow(PANTRY_ITEM_TABLE, row) : null;
}

/** A batch's row as the device shows it now, its pending writes included. */
export function heldBatch(id: string): PantryItemBatchRow | null {
  const [row] =
    heldReplica()?.read(
      `SELECT * FROM ${PANTRY_ITEM_BATCH_TABLE.name} WHERE id = ?`,
      [id],
    ) ?? [];
  return row ? decodeRow(PANTRY_ITEM_BATCH_TABLE, row) : null;
}

/** The pantry's stacks as the device shows them now, oldest first. */
export const heldStacks = (pantryId: string): PantryItemRow[] =>
  (
    heldReplica()?.read(
      `SELECT * FROM ${PANTRY_ITEM_TABLE.name} WHERE pantryId = ? ORDER BY createdAt, id`,
      [pantryId],
    ) ?? []
  ).map(row => decodeRow(PANTRY_ITEM_TABLE, row));

/** A stack's ranked units, as the server answers them on its row. */
export type RankedUnitFixture = PantryItemRow['consumptionUnits'][number];

/** `stackId`'s row holding these ranked units, as the feed lands it. */
export function landStackUnits(
  stackId: string,
  {
    consumptionUnits = [],
    restockUnits = [],
  }: {
    consumptionUnits?: readonly unknown[];
    restockUnits?: readonly unknown[];
  },
): void {
  landListSeed({
    __typename: 'PantryItem',
    id: stackId,
    consumptionUnits,
    restockUnits,
  });
}
