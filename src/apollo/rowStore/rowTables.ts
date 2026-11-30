import type { SqlRow, SqlValue } from '#platform/ports';
import { isRecord } from '#utils/isRecord';
import type { Row, RowSchema } from './rowStore';

/** How a column holds its field: a leaf as itself, anything nested as JSON. */
export type ColumnKind = 'text' | 'integer' | 'real' | 'boolean' | 'json';

export interface RowColumn {
  /** The field's response key, as the documents select it. */
  name: string;
  kind: ColumnKind;
}

/** A column copied out of a nested field, so a query can filter or sort on it. */
export interface LiftedColumn extends RowColumn {
  path: readonly string[];
}

/** One table, as `scripts/generate-row-tables.mjs` derives it from a document. */
export interface RowTable<TRow> {
  name: string;
  typename: string;
  columns: readonly RowColumn[];
  lifted: readonly LiftedColumn[];
  indexes: readonly (readonly string[])[];
  decode: (row: SqlRow) => TRow;
}

const SQL_TYPE: Record<ColumnKind, string> = {
  text: 'TEXT',
  integer: 'INTEGER',
  real: 'REAL',
  boolean: 'INTEGER',
  json: 'TEXT',
};

/** The statements that make `table` and its indexes, if they are missing. */
export function ddlOf<TRow>(table: RowTable<TRow>): string[] {
  const columns = [...table.columns, ...table.lifted]
    .filter(column => column.name !== 'id')
    .map(column => `${column.name} ${SQL_TYPE[column.kind]}`);
  return [
    `CREATE TABLE IF NOT EXISTS ${table.name} (id TEXT PRIMARY KEY${columns
      .map(column => `, ${column}`)
      .join('')})`,
    ...table.indexes.map(
      indexed =>
        `CREATE INDEX IF NOT EXISTS ${table.name}_${indexed.join('_')} ON ${
          table.name
        } (${indexed.join(', ')})`,
    ),
  ];
}

/** The schema a store of `tables` opens at. */
export function schemaOf(
  version: number,
  tables: readonly RowTable<unknown>[],
): RowSchema {
  return {
    version,
    tables: tables.map(table => table.name),
    statements: tables.flatMap(table => ddlOf(table)),
  };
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
  table: RowTable<TRow>,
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

/** A whole row from an object the server answered. */
export function encodeRow<TRow>(
  table: RowTable<TRow>,
  object: Readonly<Record<string, unknown>> & { id: string },
): Row {
  return { ...encodeColumns(table, object), id: object.id };
}

// Readers the generated decoders use. A column only ever holds what
// `encodeColumns` wrote for its kind, so each reads back the same kind.

export const textOf = (value: SqlValue | undefined): string =>
  typeof value === 'string' ? value : String(value ?? '');

export const maybeTextOf = (value: SqlValue | undefined): string | null =>
  value === null || value === undefined ? null : textOf(value);

export const numberOf = (value: SqlValue | undefined): number =>
  typeof value === 'number' ? value : Number(value ?? 0);

export const maybeNumberOf = (value: SqlValue | undefined): number | null =>
  value === null || value === undefined ? null : numberOf(value);

export const booleanOf = (value: SqlValue | undefined): boolean =>
  value === 1 || value === '1';

export const maybeBooleanOf = (value: SqlValue | undefined): boolean | null =>
  value === null || value === undefined ? null : booleanOf(value);

/** A nested field, read back as the generated type its column was written from. */
export function jsonOf<T>(value: SqlValue | undefined): T {
  // The column holds `JSON.stringify` of a value of this very type.
  return JSON.parse(typeof value === 'string' ? value : 'null') as T;
}

/** An enum column, read back as its enum: it was written from one. */
export function enumOf<T extends string>(value: SqlValue | undefined): T {
  return textOf(value) as T;
}

export function maybeEnumOf<T extends string>(
  value: SqlValue | undefined,
): T | null {
  return value === null || value === undefined ? null : enumOf<T>(value);
}
