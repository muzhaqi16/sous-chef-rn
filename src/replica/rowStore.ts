import { requirePlatform } from '#platform/install';
import type {
  RowDatabaseOpening,
  SqlConnection,
  SqlRow,
  SqlValue,
} from '#platform/ports';

/** A column a table holds besides `id`, with its SQL type. */
export interface ColumnSchema {
  name: string;
  type: string;
}

/** One table as the store must hold it. */
export interface TableSchema {
  name: string;
  columns: readonly ColumnSchema[];
  /** What its rows hold, what a JSON column nests included. */
  shape: string;
  /** Statements that make its indexes, when missing. */
  indexes: readonly string[];
  /** A row an earlier shape held, as this one holds it. */
  carry: (row: SqlRow) => Row;
}

/** A feed kind, and every table its scopes' rows are in. */
export interface ScopeSchema {
  kind: string;
  /** The first is the scope's own: its rows are what the person reaches. */
  tables: readonly string[];
}

/** What a store holds: each table is brought to its definition on open. */
export interface RowSchema {
  tables: readonly TableSchema[];
  scopes?: readonly ScopeSchema[];
}

/** The table a read of the reach watches: each reach read writes it. */
export const REACH_TABLE = 'reach_read';

/**
 * The store's own tables: the server's copy of a row a pending write touched,
 * how far each scope has been read (with the feed kind it belongs to), how far
 * one was read before an update emptied a table of its kind, and the tables
 * that update left such a scope whole in, the
 * removals kept against older reads, the rows whose server copy already holds a
 * pending write, and the scopes the server last said the person reaches, with
 * when it said so for each kind.
 */
interface KernelTable {
  table: string;
  /** The column naming what a row belongs to: a table, or a kind. */
  of: 'table_name' | 'kind' | 'id';
}

const KERNEL_TABLES: readonly KernelTable[] = [
  { table: 'row_shadow', of: 'table_name' },
  { table: 'sync_cursor', of: 'kind' },
  { table: 'lapsed_cursor', of: 'kind' },
  { table: 'kept_table', of: 'kind' },
  { table: 'row_tombstone', of: 'table_name' },
  { table: 'row_reached', of: 'table_name' },
  { table: 'scope_reach', of: 'kind' },
  { table: REACH_TABLE, of: 'id' },
];

/** What a session end keeps: the scopes of kinds no account owns, and their tables. */
export interface KeptAcrossSessions {
  kinds: readonly string[];
  tables: readonly string[];
}

const NOTHING_KEPT: KeptAcrossSessions = { kinds: [], tables: [] };
const KERNEL_SCHEMA = [
  'CREATE TABLE IF NOT EXISTS row_shadow (table_name TEXT NOT NULL, id TEXT NOT NULL, row TEXT, PRIMARY KEY (table_name, id))',
  'CREATE TABLE IF NOT EXISTS sync_cursor (scope_id TEXT PRIMARY KEY, kind TEXT NOT NULL, cursor TEXT, snapshot_at INTEGER)',
  'CREATE TABLE IF NOT EXISTS lapsed_cursor (scope_id TEXT PRIMARY KEY, kind TEXT NOT NULL, cursor TEXT)',
  'CREATE TABLE IF NOT EXISTS kept_table (scope_id TEXT NOT NULL, kind TEXT NOT NULL, table_name TEXT NOT NULL, PRIMARY KEY (scope_id, table_name))',
  'CREATE TABLE IF NOT EXISTS row_tombstone (table_name TEXT NOT NULL, id TEXT NOT NULL, removed_at INTEGER NOT NULL, PRIMARY KEY (table_name, id))',
  'CREATE TABLE IF NOT EXISTS row_reached (write_id TEXT NOT NULL, table_name TEXT NOT NULL, id TEXT NOT NULL, reached_at INTEGER NOT NULL, PRIMARY KEY (write_id, table_name, id))',
  'CREATE TABLE IF NOT EXISTS scope_reach (id TEXT PRIMARY KEY, kind TEXT NOT NULL)',
  'CREATE TABLE IF NOT EXISTS reach_read (id TEXT PRIMARY KEY, read_at INTEGER NOT NULL)',
  'CREATE TABLE IF NOT EXISTS row_table_shape (table_name TEXT PRIMARY KEY, shape TEXT NOT NULL)',
];

const columnsOf = (values: Readonly<Record<string, SqlValue>>) =>
  Object.keys(values);

const createStatement = (name: string, columns: readonly ColumnSchema[]) =>
  `CREATE TABLE ${name} (id TEXT PRIMARY KEY${columns
    .map(column => `, ${column.name} ${column.type}`)
    .join('')})`;

/** Writes the whole row, replacing any held under its id. */
function putRow(connection: SqlConnection, table: string, row: Row): void {
  const columns = columnsOf(row);
  connection.run(
    `INSERT OR REPLACE INTO ${table} (${columns.join(', ')}) VALUES (${columns
      .map(() => '?')
      .join(', ')})`,
    columns.map(column => row[column] ?? null),
  );
}

/** Runs `work` as one transaction: all of it lands or none of it. */
function atomically(connection: SqlConnection, work: () => void): void {
  connection.run('BEGIN');
  try {
    work();
    connection.run('COMMIT');
  } catch (error) {
    connection.run('ROLLBACK');
    throw error;
  }
}

/**
 * Brings one table to its definition; true where that left it without rows it
 * should hold. A table that was not there, or whose rows hold another shape or
 * one no record names, starts empty, its shadows gone, as the server sends its
 * rows again and the queue's restore applies its writes over them; rows that
 * are the only copy (`ownsRows`) are carried over instead.
 */
function holdTable(
  connection: SqlConnection,
  table: TableSchema,
  ownsRows: boolean,
): boolean {
  const exists = connection.run(`PRAGMA table_info(${table.name})`).length > 0;
  const [recorded] = connection.run(
    'SELECT shape FROM row_table_shape WHERE table_name = ?',
    [table.name],
  );
  if (exists && recorded?.shape === table.shape) return false;
  const carried =
    exists && ownsRows
      ? connection.run(`SELECT * FROM ${table.name}`).map(table.carry)
      : [];
  connection.run(`DROP TABLE IF EXISTS ${table.name}`);
  connection.run('DELETE FROM row_shadow WHERE table_name = ?', [table.name]);
  connection.run(createStatement(table.name, table.columns));
  for (const row of carried) putRow(connection, table.name, row);
  connection.run(
    'INSERT OR REPLACE INTO row_table_shape (table_name, shape) VALUES (?, ?)',
    [table.name, table.shape],
  );
  return true;
}

/**
 * A scope's position covers every table of its kind, so a scope of a kind with
 * a table in `emptied` is read in full again. Kept until then: where it had
 * been read to, and the tables it is still whole in, which show what they hold.
 */
function lapseCursors(
  connection: SqlConnection,
  scopes: readonly ScopeSchema[],
  emptied: ReadonlySet<string>,
): void {
  const isKept = (table: string) => !emptied.has(table);
  const lapsing = scopes.filter(({ tables }) => !tables.every(isKept));
  for (const { kind, tables } of lapsing) {
    for (const table of tables.filter(isKept)) {
      connection.run(
        'INSERT OR REPLACE INTO kept_table (scope_id, kind, table_name) SELECT scope_id, kind, ? FROM sync_cursor WHERE kind = ?',
        [table, kind],
      );
    }
  }
  connection.run(
    'DELETE FROM kept_table WHERE table_name IN (SELECT value FROM json_each(?))',
    [JSON.stringify([...emptied])],
  );
  const whole = JSON.stringify(
    scopes.filter(scope => !lapsing.includes(scope)).map(({ kind }) => kind),
  );
  connection.run(
    'INSERT OR REPLACE INTO lapsed_cursor (scope_id, kind, cursor) SELECT scope_id, kind, cursor FROM sync_cursor WHERE kind NOT IN (SELECT value FROM json_each(?))',
    [whole],
  );
  connection.run(
    'DELETE FROM sync_cursor WHERE kind NOT IN (SELECT value FROM json_each(?))',
    [whole],
  );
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

/**
 * Rows the device holds, in a SQLite database the host opens. Table and column
 * names come from the store's own schema, never from input; every value is
 * bound.
 */
export class RowStore {
  private owned: boolean;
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
    ownsRows: boolean,
    private readonly roots: readonly string[],
  ) {
    this.owned = ownsRows;
  }

  /**
   * Its rows are the only copy: no server holds them, so each kind is held
   * whole as it stands, and none of them may be dropped for a fresh one.
   */
  get ownsRows(): boolean {
    return this.owned;
  }

  /** Whose the rows are has changed: every read of what is held runs again. */
  setOwnsRows(ownsRows: boolean): void {
    if (ownsRows === this.owned) return;
    this.owned = ownsRows;
    const tables = this.read(
      "SELECT name FROM sqlite_master WHERE type = 'table'",
    ).map(({ name }) => String(name));
    this.notify(new Map(tables.map(table => [table, new Set<string>()])));
  }

  /**
   * Opens `name` with each table brought to its definition, its rows kept while
   * their shape holds, so an update leaves an offline person rows to read. A
   * new table, or one that changed shape (unless `ownsRows`), starts empty, and
   * the positions of its kinds lapse with it, in one transaction: a position
   * left over an emptied table would read it as holding nothing for good.
   * A deleted row is overwritten, so an emptied store leaves none in the file.
   */
  static open(
    name: string,
    schema: RowSchema,
    { ownsRows = false }: { ownsRows?: boolean } = {},
  ): RowStore {
    const { connection, opening } = requirePlatform('rowDatabase').open(name, {
      onlyCopy: ownsRows,
    });
    const { tables, scopes = [] } = schema;
    let migrated = false;
    try {
      connection.run('PRAGMA secure_delete = ON');
      atomically(connection, () => {
        const [existing] = connection.run(
          'SELECT count(*) AS tables FROM sqlite_master',
        );
        for (const statement of KERNEL_SCHEMA) connection.run(statement);
        const emptied = new Set<string>();
        for (const table of tables) {
          if (holdTable(connection, table, ownsRows)) emptied.add(table.name);
          for (const statement of table.indexes) connection.run(statement);
        }
        migrated = existing?.tables !== 0 && emptied.size > 0;
        if (migrated) lapseCursors(connection, scopes, emptied);
      });
    } catch (error) {
      connection.close();
      throw error;
    }
    return new RowStore(
      connection,
      opening,
      migrated,
      ownsRows,
      scopes.flatMap(({ tables: [root] }) => (root ? [root] : [])),
    );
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
    const touch = (table: string, id?: string) => {
      const ids = touched.get(table) ?? new Set<string>();
      if (id !== undefined) ids.add(id);
      touched.set(table, ids);
    };
    const run = (sql: string, params: readonly SqlValue[] = []) =>
      this.connection.run(sql, params);
    // With no server to say what the person reaches, the scopes held say it: a
    // new one, or one gone, moves it, and an edit of one does not.
    const touchReach = (table: string, id: string, whenHeld: boolean) => {
      if (!this.owned || !this.roots.includes(table)) return;
      const held = run(`SELECT 1 FROM ${table} WHERE id = ?`, [id]).length > 0;
      if (held === whenHeld) touch(REACH_TABLE);
    };
    const writer: RowWriter = {
      put: (table, row) => {
        touchReach(table, row.id, false);
        putRow(this.connection, table, row);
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
        touchReach(table, id, true);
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
