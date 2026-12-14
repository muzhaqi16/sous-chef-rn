import { isRecord } from '#utils/isRecord';
import type { SqlRow } from '#platform/ports';
import type { RowStore } from './rowStore';
import { decodeRow, type RowTable } from './rowTables';
import type { RowKey } from './rowWrites';

/**
 * One row as the server last stated it: its shadow while a pending write
 * holds it, else the row held. Null where the server holds none, a create the
 * server has not taken included.
 */
export function serverRowOf<TRow>(
  store: RowStore,
  table: RowTable<TRow, unknown>,
  id: string,
): TRow | null {
  const [shadow] = store.read(
    'SELECT row FROM row_shadow WHERE table_name = ? AND id = ?',
    [table.name, id],
  );
  if (shadow) {
    return typeof shadow.row === 'string'
      ? decodeRow(table, { ...(JSON.parse(shadow.row) as SqlRow), id })
      : null;
  }
  const [held] = store.read(`SELECT * FROM ${table.name} WHERE id = ?`, [id]);
  return held ? decodeRow(table, held) : null;
}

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
