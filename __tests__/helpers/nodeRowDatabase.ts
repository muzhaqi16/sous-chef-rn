import type { DatabaseSync } from 'node:sqlite';
import type {
  RowDatabase,
  SqlConnection,
  SqlRow,
  SqlValue,
} from '#platform/ports';

/**
 * The device's SQLite databases, in memory through Node's own driver, so a test
 * runs the SQL the device runs. A database outlives its connection, as a file
 * does, so a "restart" opens what was written; `remove` deletes it.
 *
 * Loaded through `process.getBuiltinModule`: Jest's resolver does not know the
 * prefix-only `node:sqlite`.
 */
export function createNodeRowDatabase(): RowDatabase & {
  /** What `name` holds, for a test that checks a session end left nothing. */
  holds(name: string): boolean;
} {
  const files = new Map<string, DatabaseSync>();

  const fileFor = (name: string): DatabaseSync => {
    const held = files.get(name);
    if (held) return held;
    const sqlite = process.getBuiltinModule('node:sqlite');
    const created = new sqlite.DatabaseSync(':memory:');
    files.set(name, created);
    return created;
  };

  const connect = (name: string): SqlConnection => {
    const file = fileFor(name);
    let open = true;
    return {
      run(sql: string, params: readonly SqlValue[] = []): SqlRow[] {
        if (!open) throw new Error(`The connection to ${name} is closed`);
        const statement = file.prepare(sql);
        if (statement.columns().length === 0) {
          statement.run(...params);
          return [];
        }
        return statement.all(...params) as SqlRow[];
      },
      runRaw(sql: string, params: readonly SqlValue[] = []): SqlValue[][] {
        if (!open) throw new Error(`The connection to ${name} is closed`);
        const statement = file.prepare(sql);
        statement.setReturnArrays(true);
        return statement.all(...params) as unknown as SqlValue[][];
      },
      close() {
        open = false;
      },
    };
  };

  return {
    open: name => ({ connection: connect(name), opening: 'opened' }),
    remove: name => {
      files.get(name)?.close();
      files.delete(name);
    },
    holds: name => files.has(name),
  };
}
