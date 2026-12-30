import { asc, inArray } from 'drizzle-orm';
import type { Measure, MeasureReadingShape } from '#domain/measure';
import type { Unit } from '#domain/reference';
import { SyncScopeKind, UnitRole } from '#graphql/generated/schemaTypes';
import { heldIndex, kindRead, NOTHING_HELD } from '#replica/heldIndex';
import { heldReplica } from '#replica/heldReplica';
import { rowDb } from '#replica/rowDb';
import type { RowStore } from '#replica/rowStore';
import type { RowRead } from '#replica/rowWrites';
import { useTableRead } from '#replica/useLiveRows';
import { UNIT_TABLE, unitRows, type UnitRow } from './unitRows.generated';

/** The reference data's units by id; empty until it is held. */
export type UnitIndex = ReadonlyMap<string, Unit>;

const unitOf = ({ minPrecision, unitRole, ...unit }: UnitRow): Unit => ({
  ...unit,
  isContainer: unitRole === UnitRole.Container,
  step: minPrecision,
});

/**
 * The unit a row names before the server states one, its table's default:
 * read as a bare count, with no symbol to show.
 */
const UNSTATED_UNIT: Unit = {
  id: '',
  name: '',
  symbol: '',
  type: 'COUNT',
  isCommon: false,
  isMetric: false,
  sortOrder: 0,
  isDisplayedAsFraction: false,
  commonFractions: null,
  conversionFactor: 1,
  baseUnitId: null,
  hasStandardCountFactor: false,
  isContainer: false,
  step: 1,
};

/**
 * The unit a row is in: the held one, the unstated one until the server
 * states it, or null while the device lacks it.
 */
export const unitOfRow = (
  units: UnitIndex,
  ref: { readonly id: string },
): Unit | null =>
  ref.id === UNSTATED_UNIT.id ? UNSTATED_UNIT : units.get(ref.id) ?? null;

/** The held unit an amount is in; null for no amount, or a unit the device lacks. */
export const unitOfAmount = (
  units: UnitIndex,
  amount: { readonly unitId: string } | null | undefined,
): Unit | null => (amount ? units.get(amount.unitId) ?? null : null);

interface Figure {
  readonly value: number;
  readonly unitId: string;
}

/**
 * One system's reading of a figure, its unit's symbol and notation the held
 * unit's: an empty symbol until the device holds it.
 */
export const readingIn = (
  units: UnitIndex,
  { value, unitId }: Figure,
): MeasureReadingShape & { unitId: string } => {
  const unit = units.get(unitId);
  return {
    value,
    unitId,
    symbol: unit?.symbol ?? '',
    isDisplayedAsFraction: unit?.isDisplayedAsFraction ?? null,
    type: unit?.type ?? null,
  };
};

/** A figure with the server's readings in both systems, each unit the held one by id. */
export const measureIn = (
  units: UnitIndex,
  {
    value,
    unitId,
    metric,
    imperial,
  }: Figure & { readonly metric: Figure; readonly imperial: Figure },
): Measure => ({
  value,
  unitId,
  metric: readingIn(units, metric),
  imperial: readingIn(units, imperial),
});

/** A unit as a row names it: by id, the reference data holding the rest. */
export const unitRef = (id: string): { __typename: 'Unit'; id: string } => ({
  __typename: 'Unit',
  id,
});

/** A figure as a row holds it: its value, in the unit it names by id. */
export const figureIn = (
  value: number,
  unitId: string,
): { __typename: 'Quantity'; value: number; unitId: string } => ({
  __typename: 'Quantity',
  value,
  unitId,
});

/** The units by id, inside a read already open on the replica or with none. */
export const unitIndexIn = heldIndex(
  SyncScopeKind.Reference,
  UNIT_TABLE.name,
  store => rowDb(store).select().from(unitRows).all().map(unitOf),
);

/** The units `ids` name, or every one, as a row write reads them over the rows. */
export const unitsReadIn = (
  read: Pick<RowRead, 'select'>,
  ids?: readonly string[],
): UnitIndex =>
  new Map(
    read
      .select(unitRows, ids && inArray(unitRows.id, [...ids]))
      .map(row => [row.id, unitOf(row)]),
  );

const unitsIn = (store: RowStore): readonly Unit[] | null =>
  kindRead(store, SyncScopeKind.Reference, UNIT_TABLE.name)
    ? rowDb(store)
        .select()
        .from(unitRows)
        .orderBy(asc(unitRows.sortOrder), asc(unitRows.name))
        .all()
        .map(unitOf)
    : null;

/** The units by id, live; empty until the reference data is held. */
export const useUnitIndex = (): UnitIndex =>
  useTableRead(
    heldReplica(),
    UNIT_TABLE.name,
    'unitIndex',
    unitIndexIn,
    NOTHING_HELD,
  );

/** Every unit, in the server's order; null until the reference data is held. */
export const useUnits = (): readonly Unit[] | null =>
  useTableRead(heldReplica(), UNIT_TABLE.name, 'units', unitsIn, null);
