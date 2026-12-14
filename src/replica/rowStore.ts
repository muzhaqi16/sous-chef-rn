import { requirePlatform } from '#platform/install';
import type {
  RowDatabaseOpening,
  SqlConnection,
  SqlRow,
  SqlValue,
} from '#platform/ports';
import { isRecord } from '#utils/isRecord';

/** A column a table holds besides `id`, with its SQL type. */
export interface ColumnSchema {
  name: string;
  type: string;
}

/** One table as the store must hold it. */
export interface TableSchema {
  name: string;
  columns: readonly ColumnSchema[];
  /** Statements that make its indexes, when missing. */
  indexes: readonly string[];
}

/** What a store holds: each table is brought to its definition on open. */
export interface RowSchema {
  tables: readonly TableSchema[];
}

/**
 * The store's own tables: the server's copy of a row a pending write touched,
 * how far each scope has been read (with the feed kind it belongs to), the
 * removals kept against older reads, and the scopes the server last said the
 * person reaches, with when it said so for each kind.
 */
interface KernelTable {
  table: string;
  /** The column naming what a row belongs to: a table, or a kind. */
  of: 'table_name' | 'kind' | 'id';
}

const KERNEL_TABLES: readonly KernelTable[] = [
  { table: 'row_shadow', of: 'table_name' },
  { table: 'sync_cursor', of: 'kind' },
  { table: 'row_tombstone', of: 'table_name' },
  { table: 'scope_reach', of: 'kind' },
  { table: 'reach_read', of: 'id' },
];

/** What a session end keeps: the scopes of kinds no account owns, and their tables. */
export interface KeptAcrossSessions {
  kinds: readonly string[];
  tables: readonly string[];
}

const NOTHING_KEPT: KeptAcrossSessions = { kinds: [], tables: [] };
const KERNEL_SCHEMA = [
  'CREATE TABLE IF NOT EXISTS row_shadow (table_name TEXT NOT NULL, id TEXT NOT NULL, row TEXT, PRIMARY KEY (table_name, id))',
  'CREATE TABLE IF NOT EXISTS sync_cursor (scope_id TEXT PRIMARY KEY, kind TEXT NOT NULL, cursor TEXT, snapshot_at INTEGER, language TEXT)',
  'CREATE TABLE IF NOT EXISTS row_tombstone (table_name TEXT NOT NULL, id TEXT NOT NULL, removed_at INTEGER NOT NULL, PRIMARY KEY (table_name, id))',
  'CREATE TABLE IF NOT EXISTS scope_reach (id TEXT PRIMARY KEY, kind TEXT NOT NULL)',
  'CREATE TABLE IF NOT EXISTS reach_read (id TEXT PRIMARY KEY, read_at INTEGER NOT NULL)',
];

/** Kernel columns a store made before them lacks: added empty, in place. */
const KERNEL_COLUMNS_ADDED: readonly {
  table: string;
  column: string;
  type: string;
}[] = [{ table: 'sync_cursor', column: 'language', type: 'TEXT' }];

function addKernelColumns(connection: SqlConnection): void {
  for (const { table, column, type } of KERNEL_COLUMNS_ADDED) {
    const held = connection.run(`PRAGMA table_info(${table})`);
    if (!held.some(({ name }) => name === column)) {
      connection.run(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
    }
  }
}

const createStatement = (name: string, columns: readonly ColumnSchema[]) =>
  `CREATE TABLE ${name} (id TEXT PRIMARY KEY${columns
    .map(column => `, ${column.name} ${column.type}`)
    .join('')})`;

/**
 * Brings one table to its definition, keeping its rows: a new column is added
 * in place, and a column removed or retyped rebuilds the table with the
 * columns that kept their type. A rebuilt table's shadows go, so each
 * shadowed row first goes back to the server's copy (or away, where the
 * server held none): the queue's restore applies its writes again. `made`
 * when it was not there, `changed` when it held rows and had to change.
 */
function holdTable(
  connection: SqlConnection,
  table: TableSchema,
): 'made' | 'changed' | 'kept' {
  const held = new Map(
    connection
      .run(`PRAGMA table_info(${table.name})`)
      .map(column => [String(column.name), String(column.type)]),
  );
  if (held.size === 0) {
    connection.run(createStatement(table.name, table.columns));
    return 'made';
  }
  const kept = (name: string, type: string) =>
    name === 'id' ||
    table.columns.some(column => column.name === name && column.type === type);
  if ([...held].every(([name, type]) => kept(name, type))) {
    const added = table.columns.filter(column => !held.has(column.name));
    for (const column of added) {
      connection.run(
        `ALTER TABLE ${table.name} ADD COLUMN ${column.name} ${column.type}`,
      );
    }
    return added.length > 0 ? 'changed' : 'kept';
  }
  const shared = [
    'id',
    ...table.columns
      .filter(column => held.get(column.name) === column.type)
      .map(column => column.name),
  ].join(', ');
  const next = `${table.name}__next`;
  connection.run('BEGIN');
  try {
    restoreShadowed(connection, table.name, held);
    connection.run(`DROP TABLE IF EXISTS ${next}`);
    connection.run(createStatement(next, table.columns));
    connection.run(
      `INSERT INTO ${next} (${shared}) SELECT ${shared} FROM ${table.name}`,
    );
    connection.run(`DROP TABLE ${table.name}`);
    connection.run(`ALTER TABLE ${next} RENAME TO ${table.name}`);
    connection.run('DELETE FROM row_shadow WHERE table_name = ?', [table.name]);
    connection.run('COMMIT');
  } catch (error) {
    connection.run('ROLLBACK');
    throw error;
  }
  return 'changed';
}

const sqlValueOf = (value: unknown): SqlValue =>
  typeof value === 'string' || typeof value === 'number' ? value : null;

/** Each row a pending write changed, put back to the server's copy it shadows. */
function restoreShadowed(
  connection: SqlConnection,
  table: string,
  held: ReadonlyMap<string, string>,
): void {
  const shadows = connection.run(
    'SELECT id, row FROM row_shadow WHERE table_name = ?',
    [table],
  );
  for (const { id, row } of shadows) {
    if (typeof row !== 'string') {
      connection.run(`DELETE FROM ${table} WHERE id = ?`, [String(id)]);
      continue;
    }
    const saved: unknown = JSON.parse(row);
    if (!isRecord(saved)) continue;
    // The shadow was written at the held definition, so its columns are held.
    const columns = Object.keys(saved).filter(
      name => name !== 'id' && held.has(name),
    );
    connection.run(
      `INSERT OR REPLACE INTO ${table} (id${columns
        .map(name => `, ${name}`)
        .join('')}) VALUES (?${columns.map(() => ', ?').join('')})`,
      [String(id), ...columns.map(name => sqlValueOf(saved[name]))],
    );
  }
}

/** A table's row by column; `id` is every table's key. */
export type Row = Readonly<Record<string, SqlValue>> & { readonly id: string };

/** The rows one transaction touched in one table. */
export interface RowChange {
  table: string;
  ids: ReadonlySet<string>;
}

export type RowListener = (changes: readonly RowChange[]) => void;

/**
 * What a transaction writes through. Every write names its row, so the store
 * knows what a transaction touched: a watcher hears of exactly those rows.
 */
export interface RowWriter {
  /** Writes the whole row, replacing any held under its id. */
  put(table: string, row: Row): void;
  /** Writes some columns of a held row. */
  patch(
    table: string,
    id: string,
    columns: Readonly<Record<string, SqlValue>>,
  ): void;
  remove(table: string, id: string): void;
  read(sql: string, params?: readonly SqlValue[]): SqlRow[];
}

const columnsOf = (values: Readonly<Record<string, SqlValue>>) =>
  Object.keys(values);

/**
 * Rows the device holds, in a SQLite database the host opens. Table and column
 * names come from the store's own schema, never from input; every value is
 * bound.
 */
export class RowStore {
  private readonly listeners = new Map<RowListener, ReadonlySet<string>>();
  /** How many committed transactions touched each table, and each row. */
  private readonly tableChanges = new Map<string, number>();
  private readonly rowChanges = new Map<string, number>();

  private constructor(
    private readonly connection: SqlConnection,
    /** How the host opened the database, for the launch to report. */
    readonly opening: RowDatabaseOpening,
    /** Whether a table holding rows was brought to a new definition. */
    readonly migrated: boolean,
    /** Whether this open made the database: it held no table before. */
    readonly created: boolean,
  ) {}

  /**
   * Opens `name` with each table brought to its definition, its rows kept: an
   * app update must not leave an offline person with nothing. A table that
   * changed, or one new to a store held before, reads in full once the server
   * is reachable, as every position is dropped: a scope's position never
   * covered the rows of a table it did not have. A deleted row is overwritten, so emptying the store leaves none
   * of it in the file.
   */
  static open(name: string, schema: RowSchema): RowStore {
    const { connection, opening } = requirePlatform('rowDatabase').open(name);
    let changed = false;
    let created = false;
    try {
      connection.run('PRAGMA secure_delete = ON');
      const [existing] = connection.run(
        'SELECT count(*) AS tables FROM sqlite_master',
      );
      created = existing?.tables === 0;
      for (const statement of KERNEL_SCHEMA) connection.run(statement);
      addKernelColumns(connection);
      for (const table of schema.tables) {
        const held = holdTable(connection, table);
        changed =
          held === 'changed' || (held === 'made' && !created) || changed;
        for (const statement of table.indexes) connection.run(statement);
      }
      if (changed) connection.run('DELETE FROM sync_cursor');
    } catch (error) {
      connection.close();
      throw error;
    }
    return new RowStore(connection, opening, changed, created);
  }

  read(sql: string, params: readonly SqlValue[] = []): SqlRow[] {
    return this.connection.run(sql, params);
  }

  /** `read`, each row as its values in column order, for `rowDb`. */
  readValues(sql: string, params: readonly SqlValue[] = []): SqlValue[][] {
    return this.connection.runRaw(sql, params);
  }

  /**
   * How many bytes the database takes: its pages, at their size. SQLCipher
   * answers the page size as text (`PRAGMA page_size` even as
   * `cipher_page_size`), so SQL multiplies, which reads both.
   */
  bytes(): number {
    const [size] = this.read(
      'SELECT pages.page_count * sizes.page_size AS bytes FROM pragma_page_count() AS pages, pragma_page_size() AS sizes',
    );
    return typeof size?.bytes === 'number' ? size.bytes : 0;
  }

  /**
   * Runs `write` as one transaction: all of it lands or none of it. Watchers
   * hear of what it touched once it has committed, never of a rolled-back one.
   */
  transaction(write: (writer: RowWriter) => void): void {
    const touched = new Map<string, Set<string>>();
    const touch = (table: string, id: string) => {
      const ids = touched.get(table) ?? new Set<string>();
      ids.add(id);
      touched.set(table, ids);
    };
    const run = (sql: string, params: readonly SqlValue[] = []) =>
      this.connection.run(sql, params);
    const writer: RowWriter = {
      put(table, row) {
        const columns = columnsOf(row);
        run(
          `INSERT OR REPLACE INTO ${table} (${columns.join(
            ', ',
          )}) VALUES (${columns.map(() => '?').join(', ')})`,
          columns.map(column => row[column] ?? null),
        );
        touch(table, row.id);
      },
      patch(table, id, values) {
        const columns = columnsOf(values);
        if (columns.length === 0) return;
        run(
          `UPDATE ${table} SET ${columns
            .map(column => `${column} = ?`)
            .join(', ')} WHERE id = ?`,
          [...columns.map(column => values[column] ?? null), id],
        );
        touch(table, id);
      },
      remove(table, id) {
        run(`DELETE FROM ${table} WHERE id = ?`, [id]);
        touch(table, id);
      },
      read: run,
    };

    run('BEGIN');
    let committed = false;
    try {
      write(writer);
      run('COMMIT');
      committed = true;
    } finally {
      if (!committed) run('ROLLBACK');
    }
    this.notify(touched);
  }

  /**
   * Empties `tables`, and the shadows and positions kept beside their rows, in
   * one transaction: watchers hear of each row that went. What `keep` names
   * stays, its positions with it.
   */
  empty(tables: readonly string[], keep = NOTHING_KEPT): void {
    this.transaction(tx => {
      for (const table of tables) {
        if (keep.tables.includes(table)) continue;
        for (const { id } of tx.read(`SELECT id FROM ${table}`)) {
          tx.remove(table, String(id));
        }
      }
      for (const { table, of } of KERNEL_TABLES) {
        const kept = of === 'table_name' ? keep.tables : keep.kinds;
        tx.read(
          `DELETE FROM ${table} WHERE ${of} NOT IN (SELECT value FROM json_each(?))`,
          [JSON.stringify(kept)],
        );
      }
    });
  }

  /** Hears of every committed transaction that touched one of `tables`. */
  watch(tables: readonly string[], listener: RowListener): () => void {
    this.listeners.set(listener, new Set(tables));
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** Moves whenever a committed transaction touches `table`. */
  tableVersion(table: string): number {
    return this.tableChanges.get(table) ?? 0;
  }

  /** Moves whenever a committed transaction touches this one row. */
  rowVersion(table: string, id: string): number {
    return this.rowChanges.get(`${table}\u0000${id}`) ?? 0;
  }

  close(): void {
    this.listeners.clear();
    this.connection.close();
  }

  private notify(touched: ReadonlyMap<string, ReadonlySet<string>>): void {
    if (touched.size === 0) return;
    for (const [table, ids] of touched) {
      this.tableChanges.set(table, this.tableVersion(table) + 1);
      for (const id of ids) {
        const key = `${table}\u0000${id}`;
        this.rowChanges.set(key, (this.rowChanges.get(key) ?? 0) + 1);
      }
    }
    for (const [listener, tables] of [...this.listeners]) {
      const changes = [...touched]
        .filter(([table]) => tables.has(table))
        .map(([table, ids]) => ({ table, ids }));
      if (changes.length > 0) listener(changes);
    }
  }
}
