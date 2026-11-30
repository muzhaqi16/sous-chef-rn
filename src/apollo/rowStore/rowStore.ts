import { requirePlatform } from '#platform/install';
import type { SqlConnection, SqlRow, SqlValue } from '#platform/ports';
import { markDuration } from '#utils/measureMarks';

/** What a store holds, at a version a change to any table moves. */
export interface RowSchema {
  version: number;
  /** The tables `statements` make, dropped when the version moves. */
  tables: readonly string[];
  statements: readonly string[];
}

/**
 * The store's own tables: the server's copy of a row a pending write touched,
 * and how far each scope has been read.
 */
const KERNEL_TABLES = ['row_shadow', 'sync_cursor'];
const KERNEL_SCHEMA = [
  'CREATE TABLE IF NOT EXISTS row_shadow (table_name TEXT NOT NULL, id TEXT NOT NULL, row TEXT, PRIMARY KEY (table_name, id))',
  'CREATE TABLE IF NOT EXISTS sync_cursor (scope_id TEXT PRIMARY KEY, cursor TEXT, snapshot_at INTEGER)',
];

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

  private constructor(private readonly connection: SqlConnection) {}

  /**
   * Opens `name` at `schema`'s version; null where the host cannot open an
   * encrypted database. Its rows are a copy of the server's, so a database
   * made for another version drops them, with their shadows and positions,
   * and the next pass reads them again. A deleted row is overwritten, so
   * emptying the store leaves none of it in the file.
   */
  static open(name: string, schema: RowSchema): RowStore | null {
    const connecting = performance.now();
    const connection = requirePlatform('rowDatabase').open(name);
    markDuration('rowStoreConnect', performance.now() - connecting);
    if (!connection) return null;
    connection.run('PRAGMA secure_delete = ON');
    const [held] = connection.run('PRAGMA user_version');
    if (held?.user_version !== schema.version) {
      for (const table of [...schema.tables, ...KERNEL_TABLES]) {
        connection.run(`DROP TABLE IF EXISTS ${table}`);
      }
      connection.run(`PRAGMA user_version = ${schema.version}`);
    }
    for (const statement of [...KERNEL_SCHEMA, ...schema.statements]) {
      connection.run(statement);
    }
    return new RowStore(connection);
  }

  read(sql: string, params: readonly SqlValue[] = []): SqlRow[] {
    return this.connection.run(sql, params);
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
   * one transaction: watchers hear of each row that went.
   */
  empty(tables: readonly string[]): void {
    this.transaction(tx => {
      for (const table of tables) {
        for (const { id } of tx.read(`SELECT id FROM ${table}`)) {
          tx.remove(table, String(id));
        }
      }
      for (const table of KERNEL_TABLES) tx.read(`DELETE FROM ${table}`);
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
