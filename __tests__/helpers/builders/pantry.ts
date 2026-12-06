/**
 * Pantries, their items and batches in the app's terms. A test states only
 * what it turns on; a stack is counted in pieces, a batch starts active,
 * sealed and unpriced, and every other field is the server's, completed from
 * the SDL.
 */
import type { UnitType } from '#domain/measure';
import type { BatchStatus } from '#entities/pantryItem/domain/pantryItem';
import { landListSeed } from '../apolloMockProvider';
import { landPantry } from '../fixtures/pantryFixtures';
import { asAbbreviation } from '../fixtures/unitLabels';
import type { Seed } from './seed';

/** A unit as a test names it; a count unless it says otherwise. */
export interface UnitSeed {
  symbol: string;
  type?: UnitType;
}

/** A count multiple of another unit: a dozen is twelve pieces. */
export interface CountedUnitSeed extends UnitSeed {
  of: string;
  factor: number;
  fractions?: readonly number[];
}

export interface PantryItemBatchSeed {
  id: string;
  batchNumber?: number;
  quantity?: number;
  status?: BatchStatus;
  expiresOn?: string | null;
  depletedAt?: string | null;
  isOpened?: boolean;
}

export interface PantryItemSeed {
  id: string;
  name?: string;
  quantity?: number;
  unit?: UnitSeed;
  displayUnit?: CountedUnitSeed;
  netWeightUnit?: UnitSeed;
  batches?: readonly PantryItemBatchSeed[];
}

export interface PantrySeed {
  id: string;
  name?: string;
  homeId?: string;
  items?: readonly PantryItemSeed[];
}

export const aPantryItemBatch = (
  batch: PantryItemBatchSeed,
): PantryItemBatchSeed => batch;

export const aPantryItem = (item: PantryItemSeed): PantryItemSeed => item;

const unitRow = ({ symbol, type = 'COUNT' }: UnitSeed) =>
  asAbbreviation({
    __typename: 'Unit',
    id: `unit-${symbol}`,
    name: symbol,
    symbol,
    type,
    displayAsFraction: false,
    commonFractions: null,
  });

const countedUnitRow = ({
  of,
  factor,
  fractions,
  ...unit
}: CountedUnitSeed) => ({
  ...unitRow(unit),
  hasStandardCountFactor: true,
  baseUnitId: `unit-${of}`,
  conversionFactor: factor,
  commonFractions: fractions ?? null,
});

/** A pantry the device holds whole, with its items and their batches. */
export const aPantry = ({
  id,
  name,
  homeId,
  items = [],
}: PantrySeed): Seed => ({
  land() {
    landPantry({
      id,
      name,
      homeId,
      items: items.map(item => ({
        id: item.id,
        itemName: item.name,
        quantity: item.quantity,
        unit: item.unit && unitRow(item.unit),
        displayUnit: item.displayUnit && countedUnitRow(item.displayUnit),
        netWeightUnit: item.netWeightUnit && unitRow(item.netWeightUnit),
      })),
    });
    landListSeed(
      items.flatMap(item =>
        (item.batches ?? []).map(batch => ({
          __typename: 'PantryItemBatch',
          pantryItemId: item.id,
          status: 'ACTIVE',
          isOpened: false,
          costPerUnit: null,
          totalCost: null,
          ...batch,
        })),
      ),
    );
  },
});
