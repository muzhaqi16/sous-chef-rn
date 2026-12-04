import { heldReplica } from '#replica/heldReplica';
import type { RowStore } from '#replica/rowStore';
import { decodeRow, type RowTable } from '#replica/rowTables';
import { feedEngine } from './feedEngine';

const heldRow = <TRow>(
  store: RowStore,
  table: RowTable<TRow, unknown>,
  id: string,
): TRow | null => {
  const [row] = store.read(`SELECT * FROM ${table.name} WHERE id = ?`, [id]);
  return row ? decodeRow(table, row) : null;
};

/**
 * A row the person has just come to reach, such as a joined home or list: the
 * feed reads it in. Resolves the row once held, or null when the pass ends
 * without it (offline, or a read that failed).
 */
export function readInRow<TRow>(
  table: RowTable<TRow, unknown>,
  id: string,
): Promise<TRow | null> {
  const store = heldReplica();
  if (!store) return Promise.resolve(null);
  feedEngine.catchUp();
  const held = heldRow(store, table, id);
  if (held) return Promise.resolve(held);
  return new Promise(resolve => {
    const stop = store.watch([table.name], () => {
      const row = heldRow(store, table, id);
      if (!row) return;
      stop();
      resolve(row);
    });
    void feedEngine.whenSettled().then(() => {
      stop();
      resolve(heldRow(store, table, id));
    });
  });
}
