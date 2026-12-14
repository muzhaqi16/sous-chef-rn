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

/** How one selected field reads from its place in a positional row. */
interface Slot {
  /** Its path joined, as `markAbsent` lists it. */
  name: string;
  parents: readonly string[];
  key: string;
  /** Absent where the column keeps the driver's value as it is. */
  decode: ((raw: unknown) => unknown) | undefined;
  notNull: boolean;
  heldNothing: unknown;
}

const decodes = (column: Column): boolean =>
  column.mapFromDriverValue !== Column.prototype.mapFromDriverValue;

/** Each field's reading, worked out once per query rather than per cell. */
function slotsOf(fields: SelectedFieldsOrdered): Slot[] {
  return fields.map(({ path, field }) => {
    const column = is(field, Column) ? field : undefined;
    return {
      name: path.join('.'),
      parents: path.slice(0, -1),
      key: path[path.length - 1] ?? '',
      decode:
        column && decodes(column)
          ? (raw: unknown) => column.mapFromDriverValue(raw)
          : undefined,
      notNull: column?.notNull ?? false,
      heldNothing: column ? heldNothing(column) : null,
    };
  });
}

/**
 * A positional row as its selection's object, each column decoded by its own
 * mapping (a JSON column parsed, a boolean from 0 or 1). Drizzle keeps its own
 * mapper internal; a computed selection reads as the driver gave it. A non-null
 * column the store holds nothing for (one an app update added) reads as
 * `decodeRow` reads it: its type's default, listed by `absentFieldsOf`.
 */
function mapRow(slots: readonly Slot[], row: unknown[]): unknown {
  const result: Record<string, unknown> = {};
  let absent: Set<string> | undefined;
  for (let index = 0; index < slots.length; index++) {
    const slot = slots[index];
    if (!slot) continue;
    const raw = row[index];
    let value: unknown = null;
    if (raw !== null && raw !== undefined) {
      value = slot.decode ? slot.decode(raw) : raw;
    } else if (slot.notNull) {
      absent ??= new Set();
      absent.add(slot.name);
      value = slot.heldNothing;
    }
    let node = result;
    for (const parent of slot.parents) {
      const next = node[parent];
      const child = isRecord(next) ? next : {};
      node[parent] = child;
      node = child;
    }
    node[slot.key] = value;
  }
  if (absent) markAbsent(result, absent);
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
    if (!fields) return rows;
    const slots = slotsOf(fields);
    return rows.map(row => mapRow(slots, row));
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
    return fields ? mapRow(slotsOf(fields), first) : first;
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
