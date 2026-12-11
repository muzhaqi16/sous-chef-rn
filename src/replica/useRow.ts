import { heldReplica } from './heldReplica';
import type { RowStore } from './rowStore';
import { absentFieldsOf, decodeRow, readRow, type RowTable } from './rowTables';
import { useRowRead, useTableRead } from './useLiveRows';

/**
 * A row the device holds all of. A column an app update added reads as not
 * held until the feed reads the row again (`RowStore.open` clears positions).
 */
const whole = <TRow extends object>(row: TRow | null): TRow | null =>
  row && absentFieldsOf(row).size === 0 ? row : null;

const NONE: never[] = [];

/** Row `id` of `table`, live; null until the device holds all of it. */
export function useRow<TRow extends object>(
  table: RowTable<TRow, unknown>,
  id: string | null,
): TRow | null {
  return useRowRead(
    heldReplica(),
    table.name,
    id,
    'whole',
    (store: RowStore, rowId: string) => whole(readRow(store, table, rowId)),
    null,
  );
}

/** Rows of `table` in the order of `ids`, live; null where one is not held whole. */
export function useRows<TRow extends object>(
  table: RowTable<TRow, unknown>,
  ids: readonly string[],
): Array<TRow | null> {
  return useTableRead<Array<TRow | null>>(
    ids.length > 0 ? heldReplica() : null,
    table.name,
    `rows:${ids.join(',')}`,
    store => {
      const byId = new Map(
        store
          .read(
            `SELECT * FROM ${table.name} WHERE id IN (SELECT value FROM json_each(?))`,
            [JSON.stringify(ids)],
          )
          .map(row => [String(row.id), decodeRow(table, row)]),
      );
      return ids.map(id => whole(byId.get(id) ?? null));
    },
    NONE,
  );
}

/** Row `id` of `table` outside a render, as a write reads what it builds on. */
export function heldRow<TRow extends object>(
  table: RowTable<TRow, unknown>,
  id: string,
): TRow | null {
  const store = heldReplica();
  return store ? whole(readRow(store, table, id)) : null;
}
