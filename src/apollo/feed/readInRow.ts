import { heldReplica } from '#replica/heldReplica';
import { readRow, type RowTable } from '#replica/rowTables';
import type { RowStore } from '#replica/rowStore';
import { feedEngine } from './feedEngine';

/**
 * What the person has just come to reach, such as a joined home's pantry: the
 * feed reads it in. Resolves what `read` finds in `tables` once held, or null
 * when the pass ends without it (offline, or a read that failed).
 */
export function readIn<T>(
  tables: readonly string[],
  read: (store: RowStore) => T | null,
): Promise<T | null> {
  const store = heldReplica();
  if (!store) return Promise.resolve(null);
  feedEngine.catchUp();
  const held = read(store);
  if (held !== null) return Promise.resolve(held);
  return new Promise(resolve => {
    const stop = store.watch(tables, () => {
      const found = read(store);
      if (found === null) return;
      stop();
      resolve(found);
    });
    void feedEngine.whenSettled().then(() => {
      stop();
      resolve(read(store));
    });
  });
}

/** `readIn` for one row the person has just come to reach, by its id. */
export const readInRow = <TRow>(
  table: RowTable<TRow, unknown>,
  id: string,
): Promise<TRow | null> =>
  readIn([table.name], store => readRow(store, table, id));
