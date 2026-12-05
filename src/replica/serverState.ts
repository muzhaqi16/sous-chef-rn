import { isRecord } from '#utils/isRecord';
import type { RowStore } from './rowStore';
import type { RowKey } from './rowWrites';

/**
 * Where the server's copy of these rows stands, as one key: each row's version
 * as the server last stated it, read from the shadow where a pending write
 * holds the row. A local write leaves it as it was; a feed page or a write's
 * answer landing one of the rows moves it. Null when the server holds none.
 */
export function serverStateOf(
  store: RowStore,
  keys: readonly RowKey[],
): string | null {
  const byTable = new Map<string, string[]>();
  for (const { table, id } of keys) {
    byTable.set(table, [...(byTable.get(table) ?? []), id]);
  }
  const stated: string[] = [];
  for (const [table, ids] of byTable) {
    const list = JSON.stringify(ids);
    const shadowed = new Map(
      store
        .read(
          'SELECT id, row FROM row_shadow WHERE table_name = ? AND id IN (SELECT value FROM json_each(?))',
          [table, list],
        )
        .map(({ id, row }) => [String(id), row]),
    );
    for (const [id, row] of shadowed) {
      // A NULL shadow is a row the server does not hold yet.
      if (typeof row !== 'string') continue;
      const copy: unknown = JSON.parse(row);
      stated.push(`${table}:${id}:${versionOf(copy)}`);
    }
    for (const row of store.read(
      `SELECT * FROM ${table} WHERE id IN (SELECT value FROM json_each(?))`,
      [list],
    )) {
      const id = String(row.id);
      if (!shadowed.has(id)) stated.push(`${table}:${id}:${versionOf(row)}`);
    }
  }
  return stated.length > 0 ? stated.sort().join('|') : null;
}

const versionOf = (row: unknown): string =>
  isRecord(row) && typeof row.version === 'number' ? String(row.version) : '';
