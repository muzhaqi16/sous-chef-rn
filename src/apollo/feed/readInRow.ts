import { heldReplica } from '#replica/heldReplica';
import { readRow, type RowTable } from '#replica/rowTables';
import { feedEngine } from './feedEngine';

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
  const held = readRow(store, table, id);
  if (held) return Promise.resolve(held);
  return new Promise(resolve => {
    const stop = store.watch([table.name], () => {
      const row = readRow(store, table, id);
      if (!row) return;
      stop();
      resolve(row);
    });
    void feedEngine.whenSettled().then(() => {
      stop();
      resolve(readRow(store, table, id));
    });
  });
}
