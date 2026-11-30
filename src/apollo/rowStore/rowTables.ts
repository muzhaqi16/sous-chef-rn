import type { SqlRow, SqlValue } from '#platform/ports';
import { isRecord } from '#utils/isRecord';
import type { Row, RowSchema } from './rowStore';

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
export interface RowTable<TRow> {
  name: string;
  typename: string;
  columns: readonly RowColumn[];
  lifted: readonly LiftedColumn[];
  indexes: readonly (readonly string[])[];
  /**
   * Types only, never set: carries `TRow` to `decodeRow`, as a
   * `TypedDocumentNode` carries its result type in `__apiType`.
   */
  readonly rowType?: (row: SqlRow) => TRow;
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

/** A stored row as its table's row type, lifted columns included. */
export function decodeRow<TRow>(table: RowTable<TRow>, row: SqlRow): TRow {
  const decoded: Record<string, unknown> = {};
  for (const column of [...table.columns, ...table.lifted]) {
    decoded[column.name] = readColumn(column, row[column.name]);
  }
  // `TRow` is generated from the selection the columns are, and each column
  // holds only what `encodeColumns` wrote for its kind.
  return decoded as TRow;
}
