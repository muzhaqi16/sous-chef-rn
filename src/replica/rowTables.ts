import type { SqlRow, SqlValue } from '#platform/ports';
import { isRecord } from '#utils/isRecord';
import type { ColumnMove } from './columnMoves';
import type { Row, RowSchema, RowStore, TableSchema } from './rowStore';

/** How a column holds its field: a leaf as itself, anything nested as JSON. */
export type ColumnKind = 'text' | 'integer' | 'real' | 'boolean' | 'json';

export interface RowColumn {
  /** The field's response key, as the documents select it. */
  name: string;
  kind: ColumnKind;
  /** A leaf the schema lets be null reads back as null when empty. */
  nullable?: boolean;
}

/** A column copied out of a nested field, so a query can filter or sort on it. */
export interface LiftedColumn extends RowColumn {
  path: readonly string[];
}

/**
 * One table, as `scripts/generate-row-tables.mjs` derives it from a document;
 * `TRow` is the row type generated from the same selection.
 */
export interface RowTable<TRow, TFields = TRow> {
  name: string;
  typename: string;
  /**
   * A hash of what its rows hold, what a JSON column nests included: a store
   * holding another shape starts the table empty.
   */
  shape: string;
  columns: readonly RowColumn[];
  lifted: readonly LiftedColumn[];
  indexes: readonly (readonly string[])[];
  /**
   * Held only where the person reaches it, or made only by its own feed
   * (`reach`, `feedMade` in `replicaScopes.mjs`): an answer makes such a row
   * only where it states it whole or a write made it.
   */
  partial?: true;
  /**
   * Set where any change of a row raises its version by one: the columns that
   * name the rows whose versions rise with it (`raises` in `replicaScopes.mjs`).
   */
  raises?: readonly string[];
  /** What a create completes a row from (`RowDefaults`); none where only the server makes one. */
  defaults?: { fields: TFields; records: object; nested?: object };
  /**
   * Types only, never set: carries `TRow` to `decodeRow`, as a
   * `TypedDocumentNode` carries its result type in `__apiType`.
   */
  readonly rowType?: (row: SqlRow) => TRow;
  /** Types only, never set: the answer's shape, lifted columns left out. */
  readonly fieldsType?: () => TFields;
}

/** Whether a generated query table selects exactly its row type. */
export type RowsMatch<TSelected, TRow> = (<T>() => T extends TSelected
  ? 1
  : 2) extends <T>() => T extends TRow ? 1 : 2
  ? true
  : false;

/** Compiles only for `true`: a generated file's checks stand on it. */
export type Holds<T extends true> = T;

const SQL_TYPE: Record<ColumnKind, string> = {
  text: 'TEXT',
  integer: 'INTEGER',
  real: 'REAL',
  boolean: 'INTEGER',
  json: 'TEXT',
};

/** What the store must hold for `table`: its columns and indexes. */
function tableSchemaOf<TRow>(
  table: RowTable<TRow, unknown>,
  moves: readonly ColumnMove[],
): TableSchema {
  return {
    name: table.name,
    shape: table.shape,
    carry: row => carriedRow(table, moves, row),
    columns: [...table.columns, ...table.lifted]
      .filter(column => column.name !== 'id')
      .map(column => ({ name: column.name, type: SQL_TYPE[column.kind] })),
    indexes: table.indexes.map(
      indexed =>
        `CREATE INDEX IF NOT EXISTS ${table.name}_${indexed.join('_')} ON ${
          table.name
        } (${indexed.join(', ')})`,
    ),
  };
}

/** The schema a store of `tables` opens with; `moves` names its renamed columns. */
export function schemaOf(
  tables: readonly RowTable<unknown, unknown>[],
  moves: readonly ColumnMove[] = [],
): RowSchema {
  return { tables: tables.map(table => tableSchemaOf(table, moves)) };
}

/** Whether `value` is what a column of `kind` holds, null aside. */
function holdsKind(kind: ColumnKind, value: unknown): boolean {
  switch (kind) {
    case 'text':
      return typeof value === 'string';
    case 'integer':
      return Number.isInteger(value);
    case 'real':
      return typeof value === 'number';
    case 'boolean':
      return typeof value === 'boolean';
    case 'json':
      return typeof value === 'object' && value !== null;
  }
}

/**
 * The entries of `fields` that are `table`'s own columns, each of its column's
 * kind, and null only where the column allows it; the rest are left out. For
 * a write whose fields arrive untyped, as a field edit's do.
 */
export function columnFieldsOf<TRow, TFields>(
  table: RowTable<TRow, TFields>,
  fields: object,
): Partial<TFields> {
  const columns = new Map(table.columns.map(column => [column.name, column]));
  const kept: Record<string, unknown> = {};
  for (const name of Object.keys(fields)) {
    const value: unknown = Reflect.get(fields, name);
    const column = columns.get(name);
    if (!column || name === 'id') continue;
    const holds =
      value === null ? column.nullable === true : holdsKind(column.kind, value);
    if (holds) kept[name] = value;
  }
  // Each kept entry is one of the table's columns, holding its kind.
  return kept as Partial<TFields>;
}

function sqlValueOf(kind: ColumnKind, value: unknown): SqlValue {
  if (value === undefined || value === null) return null;
  switch (kind) {
    case 'json':
      return JSON.stringify(value);
    case 'boolean':
      return value === true ? 1 : 0;
    case 'integer':
    case 'real':
      return typeof value === 'number' ? value : null;
    case 'text':
      if (typeof value === 'string') return value;
      return typeof value === 'number' ? String(value) : null;
    default:
      return null;
  }
}

function valueAt(source: unknown, path: readonly string[]): unknown {
  let value: unknown = source;
  for (const key of path) {
    if (!isRecord(value)) return undefined;
    value = value[key];
  }
  return value;
}

/**
 * The columns `fields` sets, in the GraphQL shape a document answers or a
 * mutator writes. A field the table does not hold is left out; a lifted column
 * follows the field it is copied from.
 */
export function encodeColumns<TRow>(
  table: RowTable<TRow, unknown>,
  fields: Readonly<Record<string, unknown>>,
): Record<string, SqlValue> {
  const columns: Record<string, SqlValue> = {};
  for (const column of table.columns) {
    if (column.name in fields) {
      columns[column.name] = sqlValueOf(column.kind, fields[column.name]);
    }
  }
  for (const column of table.lifted) {
    const [root] = column.path;
    if (root !== undefined && root in fields) {
      columns[column.name] = sqlValueOf(
        column.kind,
        valueAt(fields, column.path),
      );
    }
  }
  return columns;
}

/** `stated`, over the held copy of the same record; any other value replaces. */
function joinedOver(held: unknown, stated: unknown): unknown {
  if (!isRecord(held) || !isRecord(stated)) return stated;
  if (typeof stated.id !== 'string' || held.id !== stated.id) return stated;
  const joined = { ...held };
  for (const [field, value] of Object.entries(stated)) {
    joined[field] = joinedOver(held[field], value);
  }
  return joined;
}

/**
 * `row`, each record with an id in its JSON columns joined over the held copy:
 * an answer states only what it selects, as a review's author states two of a
 * profile's fields.
 */
export function joinHeldRecords(
  table: RowTable<unknown, unknown>,
  held: SqlRow | null,
  row: Readonly<Record<string, unknown>>,
): Record<string, unknown> {
  const joined = { ...row };
  for (const { name, kind } of table.columns) {
    const cell = held?.[name];
    if (kind !== 'json' || typeof cell !== 'string' || !(name in row)) continue;
    joined[name] = joinedOver(JSON.parse(cell), row[name]);
  }
  return joined;
}

/** A whole row from an object the server answered. */
export function encodeRow<TRow>(
  table: RowTable<TRow, unknown>,
  object: Readonly<Record<string, unknown>> & { id: string },
): Row {
  return { ...encodeColumns(table, object), id: object.id };
}

/** One column, read back as the kind `encodeColumns` wrote it as. */
function readColumn(column: RowColumn, value: SqlValue | undefined): unknown {
  if (column.kind === 'json') {
    return JSON.parse(typeof value === 'string' ? value : 'null');
  }
  if (value === null || value === undefined) {
    if (column.nullable) return null;
  }
  switch (column.kind) {
    case 'boolean':
      return value === 1 || value === '1';
    case 'integer':
    case 'real':
      return typeof value === 'number' ? value : Number(value ?? 0);
    case 'text':
      return typeof value === 'string' ? value : String(value ?? '');
    default:
      return null;
  }
}

/** The column of an older `row` that holds what `name` does now. */
function columnHeldAs(
  row: SqlRow,
  name: string,
  moves: readonly ColumnMove[],
): string | null {
  if (name in row) return name;
  for (const { from } of moves.filter(({ to }) => to === name)) {
    const held = columnHeldAs(row, from, moves);
    if (held !== null) return held;
  }
  return null;
}

/** A stored value as `kind` reads it; undefined where it was written as another. */
function storedAs(kind: ColumnKind, value: SqlValue): unknown {
  if (kind === 'boolean') {
    return value === 1 || value === 0 ? value === 1 : undefined;
  }
  let read: unknown = value;
  if (kind === 'json') {
    try {
      read = JSON.parse(String(value));
    } catch {
      return undefined;
    }
  }
  return holdsKind(kind, read) ? read : undefined;
}

type TableDefaults = RowTable<unknown, unknown>['defaults'];

/** What column `name` starts at in a row the device makes. */
const restingAt = (defaults: TableDefaults, name: string): unknown =>
  isRecord(defaults?.fields) ? defaults.fields[name] : undefined;

/** The record a field that rests at null or empty holds once stated, by its path. */
const recordAt = (defaults: TableDefaults, path: string): unknown =>
  defaults &&
  (Reflect.get(defaults.records, path) ??
    (defaults.nested && Reflect.get(defaults.nested, path)));

/**
 * `held` at `path`, with each field it does not state added at any depth: from
 * `resting` where that is a record, else, a list's entries too, from the one
 * the table names for the path.
 */
function completedAt(
  defaults: TableDefaults,
  path: string,
  held: unknown,
  resting?: unknown,
): unknown {
  if (Array.isArray(held)) {
    return held.map((each: unknown) => completedAt(defaults, path, each));
  }
  if (!isRecord(held)) return held;
  const named = isRecord(resting) ? resting : recordAt(defaults, path);
  const base = isRecord(named) ? named : {};
  const completed: Record<string, unknown> = { ...base, ...held };
  for (const key of Object.keys(held)) {
    completed[key] = completedAt(
      defaults,
      `${path}.${key}`,
      held[key],
      base[key],
    );
  }
  return completed;
}

/** `held`, as column `name` of `table` holds it, whole. */
const completedColumn = (
  { defaults }: RowTable<unknown, unknown>,
  name: string,
  held: unknown,
): unknown => completedAt(defaults, name, held, restingAt(defaults, name));

/**
 * A row an earlier version stored, as `table` holds it now: each value it held
 * stays, and what is new starts at the table's default. Lifted columns are
 * copied again, as the field they follow may have moved.
 */
function carriedRow(
  table: RowTable<unknown, unknown>,
  moves: readonly ColumnMove[],
  row: SqlRow,
): Row {
  const ofTable = moves.filter(move => move.table === table.name);
  const carried: Record<string, unknown> = {};
  for (const { name, kind, nullable } of table.columns) {
    const source = columnHeldAs(row, name, ofTable);
    const value = source === null ? undefined : row[source];
    if (value === null && nullable) {
      carried[name] = null;
      continue;
    }
    const held =
      value === null || value === undefined ? undefined : storedAs(kind, value);
    carried[name] =
      held === undefined
        ? restingAt(table.defaults, name)
        : completedColumn(table, name, held);
  }
  return encodeRow(table, { ...carried, id: String(row.id) });
}

/**
 * `encodeColumns` for a write of the device's. One an earlier version queued
 * kept copies of its rows, so what they lack starts at the table's default.
 */
export function encodeWritten<TRow>(
  table: RowTable<TRow, unknown>,
  fields: Readonly<Record<string, unknown>>,
): Record<string, SqlValue> {
  const whole: Record<string, unknown> = {};
  for (const { name } of table.columns) {
    if (name in fields)
      whole[name] = completedColumn(table, name, fields[name]);
  }
  return encodeColumns(table, whole);
}

/** `encodeWritten` for a whole row: a column it does not state is at its default too. */
export function encodeWrittenRow<TRow>(
  table: RowTable<TRow, unknown>,
  row: Readonly<Record<string, unknown>> & { id: string },
): Row {
  const resting = table.defaults?.fields;
  return {
    ...encodeWritten(table, { ...(isRecord(resting) && resting), ...row }),
    id: row.id,
  };
}

const absentByRow = new WeakMap<object, ReadonlySet<string>>();
const NONE_ABSENT: ReadonlySet<string> = new Set();

/**
 * The fields a decoded row's store held nothing for, where its type allows no
 * null, such as a column an app update added before the row was read in full.
 * The row carries its type's default there; a read that needs the field is
 * not complete.
 */
export const absentFieldsOf = (row: object): ReadonlySet<string> =>
  absentByRow.get(row) ?? NONE_ABSENT;

/** Records what `absentFieldsOf` gives for a row just read. */
export function markAbsent(row: object, fields: ReadonlySet<string>): void {
  if (fields.size > 0) absentByRow.set(row, fields);
}

/** Row `id` of `table` as the store holds it; null when it holds none. */
export function readRow<TRow>(
  store: RowStore,
  table: RowTable<TRow, unknown>,
  id: string,
): TRow | null {
  const [row] = store.read(`SELECT * FROM ${table.name} WHERE id = ?`, [id]);
  return row ? decodeRow(table, row) : null;
}

/** Every row `table` holds, as stored. */
export function storedRows(
  store: RowStore,
  table: RowTable<unknown, unknown>,
): SqlRow[] {
  return store.read(`SELECT * FROM ${table.name}`);
}

/** A stored row as its table's row type, lifted columns included. */
export function decodeRow<TRow>(
  table: RowTable<TRow, unknown>,
  row: SqlRow,
): TRow {
  const decoded: Record<string, unknown> = {};
  const absent = new Set<string>();
  for (const column of [...table.columns, ...table.lifted]) {
    const value = row[column.name];
    if ((value === null || value === undefined) && !column.nullable) {
      absent.add(column.name);
    }
    decoded[column.name] = readColumn(column, value);
  }
  markAbsent(decoded, absent);
  // `TRow` is generated from the selection the columns are, and each column
  // holds only what `encodeColumns` wrote for its kind.
  return decoded as TRow;
}
