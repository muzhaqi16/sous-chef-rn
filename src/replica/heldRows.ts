import type { RowStore } from './rowStore';
import type { RowTable } from './rowTables';
import type { RowKey } from './rowWrites';

/**
 * The rows `table` holds whose `column` is one of `parents`, with the rows a
 * pending write took away whose server copy the shadow keeps there.
 */
export function heldUnder(
  store: RowStore,
  table: string,
  column: string,
  parents: readonly string[],
): RowKey[] {
  const ids = JSON.stringify(parents);
  const held = store
    .read(
      `SELECT id FROM ${table} WHERE ${column} IN (SELECT value FROM json_each(?))`,
      [ids],
    )
    .map(({ id }) => String(id));
  const shadowed = store
    .read(
      `SELECT id FROM row_shadow WHERE table_name = ? AND json_extract(row, '$.${column}') IN (SELECT value FROM json_each(?))`,
      [table, ids],
    )
    .map(({ id }) => String(id));
  return [...new Set([...held, ...shadowed])].map(id => ({ table, id }));
}

/**
 * Every row `tables` hold, with the rows a pending write took away whose
 * server copy the shadow keeps: a scope that is the whole of its tables.
 */
export function heldIn(
  store: RowStore,
  tables: readonly RowTable<unknown, unknown>[],
): RowKey[] {
  return tables.flatMap(({ name: table }) => {
    const held = store
      .read(`SELECT id FROM ${table}`)
      .map(({ id }) => String(id));
    const shadowed = store
      .read('SELECT id FROM row_shadow WHERE table_name = ?', [table])
      .map(({ id }) => String(id));
    return [...new Set([...held, ...shadowed])].map(id => ({ table, id }));
  });
}

/** Whether the device holds a copy of the row, a pending write's shadow included. */
export function isHeld(store: RowStore, { table, id }: RowKey): boolean {
  return (
    store.read(`SELECT id FROM ${table} WHERE id = ?`, [id]).length > 0 ||
    store.read('SELECT id FROM row_shadow WHERE table_name = ? AND id = ?', [
      table,
      id,
    ]).length > 0
  );
}
