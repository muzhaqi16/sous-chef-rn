/**
 * Typed, synchronous Drizzle queries over the device's rows. Screens read rows
 * while rendering, and Drizzle's op-sqlite driver is async only, so the store
 * has its own session on Drizzle's `sqlite-core` driver classes, as Drizzle's
 * expo-sqlite driver and PowerSync's driver are built. Writes stay the
 * kernel's (`RowStore.transaction`). Probe: `rowDb.library.test.ts`.
 */
import {
  Column,
  entityKind,
  fillPlaceholders,
  is,
  type Query,
} from 'drizzle-orm';
import {
  BaseSQLiteDatabase,
  SQLitePreparedQuery,
  SQLiteSession,
  SQLiteSyncDialect,
  type PreparedQueryConfig,
  type SelectedFieldsOrdered,
  type SQLiteExecuteMethod,
} from 'drizzle-orm/sqlite-core';
import type { SqlValue } from '#platform/ports';
import { isRecord } from '#utils/isRecord';
import type { RowStore } from './rowStore';
import { markAbsent } from './rowTables';

type SyncQuery = PreparedQueryConfig & { type: 'sync' };
type ResultMapper = (rows: unknown[][]) => unknown;

/** Values bind as text, numbers or null, as the store holds them. */
const bindable = (values: unknown[]): SqlValue[] =>
  values.map(value => {
    if (value === null || value === undefined) return null;
    if (typeof value === 'string' || typeof value === 'number') return value;
    if (typeof value === 'boolean') return value ? 1 : 0;
    throw new Error(`The row store cannot bind ${typeof value}`);
  });

/** What a column the schema makes non-null reads as while the store holds none. */
function heldNothing({ dataType }: Column): unknown {
  if (dataType === 'string') return '';
  if (dataType === 'number') return 0;
  if (dataType === 'boolean') return false;
  return null;
}

/**
 * A positional row as its selection's object, each column decoded by its own
 * mapping (a JSON column parsed, a boolean from 0 or 1). Drizzle keeps its own
 * mapper internal; a computed selection reads as the driver gave it. A non-null
 * column the store holds nothing for (one an app update added) reads as
 * `decodeRow` reads it: its type's default, listed by `absentFieldsOf`.
 */
function mapRow(fields: SelectedFieldsOrdered, row: unknown[]): unknown {
  const result: Record<string, unknown> = {};
  const absent = new Set<string>();
  fields.forEach(({ path, field }, index) => {
    const raw = row[index];
    let value: unknown = raw ?? null;
    if (is(field, Column)) {
      if (raw !== null && raw !== undefined) {
        value = field.mapFromDriverValue(raw);
      } else if (field.notNull) {
        absent.add(path.join('.'));
        value = heldNothing(field);
      }
    }
    let node = result;
    path.forEach((key, depth) => {
      if (depth === path.length - 1) {
        node[key] = value;
        return;
      }
      const next = node[key];
      const child = isRecord(next) ? next : {};
      node[key] = child;
      node = child;
    });
  });
  markAbsent(result, absent);
  return result;
}

class RowPreparedQuery extends SQLitePreparedQuery<SyncQuery> {
  static override readonly [entityKind]: string = 'RowPreparedQuery';

  constructor(
    private readonly store: RowStore,
    query: Query,
    executeMethod: SQLiteExecuteMethod,
    private readonly fields: SelectedFieldsOrdered | undefined,
    private readonly customResultMapper: ResultMapper | undefined,
  ) {
    super('sync', executeMethod, query);
  }

  private params(placeholders?: Record<string, unknown>): SqlValue[] {
    return bindable(fillPlaceholders(this.query.params, placeholders ?? {}));
  }

  run(placeholders?: Record<string, unknown>): void {
    this.store.read(this.query.sql, this.params(placeholders));
  }

  all(placeholders?: Record<string, unknown>): unknown {
    const { fields, customResultMapper } = this;
    if (!fields && !customResultMapper) {
      return this.store.read(this.query.sql, this.params(placeholders));
    }
    const rows = this.values(placeholders);
    if (customResultMapper) return customResultMapper(rows);
    return fields ? rows.map(row => mapRow(fields, row)) : rows;
  }

  get(placeholders?: Record<string, unknown>): unknown {
    const { fields, customResultMapper } = this;
    if (!fields && !customResultMapper) {
      const [first] = this.store.read(
        this.query.sql,
        this.params(placeholders),
      );
      return first;
    }
    const rows = this.values(placeholders);
    const [first] = rows;
    if (!first) return undefined;
    if (customResultMapper) return customResultMapper(rows);
    return fields ? mapRow(fields, first) : first;
  }

  values(placeholders?: Record<string, unknown>): unknown[][] {
    return this.store.readValues(this.query.sql, this.params(placeholders));
  }
}

class RowSession extends SQLiteSession<
  'sync',
  void,
  Record<string, never>,
  Record<string, never>
> {
  static override readonly [entityKind]: string = 'RowSession';

  constructor(private readonly store: RowStore, dialect: SQLiteSyncDialect) {
    super(dialect);
  }

  prepareQuery(
    query: Query,
    fields: SelectedFieldsOrdered | undefined,
    executeMethod: SQLiteExecuteMethod,
    _isResponseInArrayMode: boolean,
    customResultMapper?: ResultMapper,
  ): RowPreparedQuery {
    return new RowPreparedQuery(
      this.store,
      query,
      executeMethod,
      fields,
      customResultMapper,
    );
  }

  transaction<T>(): T {
    throw new Error('Rows are written through RowStore.transaction');
  }
}

export type RowDb = BaseSQLiteDatabase<'sync', void>;

const databases = new WeakMap<RowStore, RowDb>();

/** Drizzle over `store`, one per open store. */
export function rowDb(store: RowStore): RowDb {
  const held = databases.get(store);
  if (held) return held;
  const dialect = new SQLiteSyncDialect();
  const db: RowDb = new BaseSQLiteDatabase(
    'sync',
    dialect,
    new RowSession(store, dialect),
    undefined,
  );
  databases.set(store, db);
  return db;
}
