/**
 * The reference data every account shares, held as the feed holds it once read
 * in full. A test states only what it reads: each row is completed from the
 * SDL as the reference feed answers it. A unit, category or chain a seeded row
 * names is held without this; a test states one here to read it otherwise.
 */
import { SyncScopeKind, UnitType } from '#graphql/generated/schemaTypes';
import type { ServerRow } from '#replica/rowWrites';
import {
  holdScopes,
  landListRows,
  referenceRowTables,
  REFERENCE_SCOPE,
  statedReference,
  withoutNamedReference,
} from '../listRowSeed';
import { completeRow } from '../scopeRowSeed';
import { heldReplicaWrites } from '#replica/heldReplica';
import type { Seed } from './seed';

/** A row as a test states it: its id, and only what the test reads. */
interface Stated {
  readonly id: string;
  readonly [field: string]: unknown;
}

export interface ReferenceSeed {
  limits?: { historyWindowDays?: number; replayWindowDays?: number };
  units?: readonly Stated[];
  currencies?: readonly Stated[];
  /** A category states its `type`, as the app reads it. */
  categories?: readonly Stated[];
  chains?: readonly Stated[];
}

const tableOf = (typename: string): string => {
  const table = referenceRowTables().find(each => each.typename === typename);
  if (!table) throw new Error(`No reference table holds ${typename}`);
  return table.name;
};

/**
 * `seed`'s rows as the reference feed answers them, for a test that writes a
 * store of its own; `theReference` lands them on the device.
 */
export const referenceRows = ({
  limits = {},
  units = [],
  currencies = [],
  categories = [],
  chains = [],
}: ReferenceSeed = {}): ServerRow[] =>
  [
    {
      __typename: 'OfflineLimits',
      id: REFERENCE_SCOPE,
      historyWindowDays: 90,
      replayWindowDays: 7,
      ...limits,
    },
    ...units.map(row => ({ __typename: 'Unit', ...row })),
    ...currencies.map(row => ({ __typename: 'Currency', ...row })),
    ...categories.map(row => ({ __typename: 'Category', ...row })),
    ...chains.map(row => ({ __typename: 'StoreChain', ...row })),
  ].map(row => ({
    table: tableOf(row.__typename),
    row: { ...completeRow('reference', statedReference(row)), id: row.id },
  }));

/** The device holds the reference data, and it holds `seed`'s rows. */
export const theReference = (seed: ReferenceSeed = {}): Seed => ({
  land() {
    // Held first, as the feed writes the position with the rows it lands.
    holdScopes(SyncScopeKind.Reference, [REFERENCE_SCOPE]);
    landListRows(referenceRows(seed));
  },
});

/**
 * `seeds` land ahead of the reference data: a unit, category or chain their
 * rows name is not held until `theReference` lands it.
 */
export const beforeTheReference = (...seeds: readonly Seed[]): Seed => ({
  land() {
    withoutNamedReference(() => {
      for (const seed of seeds) seed.land();
    });
  },
});

/** The id a test's unit goes by: its symbol's. */
export const unitIdOf = (symbol: string): string => `unit-${symbol}`;

/** A unit as a document names it: by id, the reference data holding the rest. */
export const namedUnit = (
  symbol: string,
): { __typename: 'Unit'; id: string } => ({
  __typename: 'Unit',
  id: unitIdOf(symbol),
});

/** A unit of `size` in the unit `of`, or its kind's base unit with neither. */
const measured = (
  symbol: string,
  type: UnitType,
  [size, of]: [number, string] | [] = [],
  over: Record<string, unknown> = {},
) => ({
  id: unitIdOf(symbol),
  symbol,
  type,
  baseUnitId: of === undefined ? null : unitIdOf(of),
  conversionFactor: size ?? 1,
  isCommon: true,
  isMetric: ['g', 'kg', 'mL', 'L'].includes(symbol),
  ...over,
});

/** The device holds the everyday units, with the factors that join them. */
export const theKitchenUnits = (): Seed =>
  theReference({
    units: [
      measured('g', UnitType.Weight),
      measured('kg', UnitType.Weight, [1000, 'g']),
      measured('oz', UnitType.Weight, [28.349523125, 'g']),
      measured('mL', UnitType.Volume),
      measured('L', UnitType.Volume, [1000, 'mL']),
      measured('tbsp', UnitType.Volume, [14.78676478125, 'mL'], {
        isDisplayedAsFraction: true,
        minPrecision: 0.5,
      }),
      measured('cup', UnitType.Volume, [236.5882365, 'mL'], {
        isDisplayedAsFraction: true,
        minPrecision: 0.125,
      }),
      measured('pc', UnitType.Count, [], { hasStandardCountFactor: true }),
      measured('doz', UnitType.Count, [12, 'pc'], {
        hasStandardCountFactor: true,
      }),
      measured('bag', UnitType.Count),
    ],
  });

/** The device holds units read by their symbols, as the builders name them. */
export const theUnits = (...symbols: readonly string[]): Seed =>
  theReference({
    units: symbols.map(symbol => ({ id: unitIdOf(symbol), symbol })),
  });

/** The device does not hold a unit that seeds before this one named. */
export const withoutUnit = (symbol: string): Seed => ({
  land() {
    heldReplicaWrites()?.applyServer({
      removed: [{ table: tableOf('Unit'), id: unitIdOf(symbol) }],
    });
  },
});
