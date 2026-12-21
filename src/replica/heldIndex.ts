import { scopesReadOf } from './localReplica';
import type { RowStore } from './rowStore';

/** An index the device holds nothing of yet. */
export const NOTHING_HELD: ReadonlyMap<string, never> = new Map<
  string,
  never
>();

/** Whether the feed has read a scope of `kind` in full, or the phone owns its rows. */
export const kindRead = (store: RowStore, kind: string): boolean =>
  store.ownsRows || scopesReadOf(store, kind).size > 0;

/**
 * A read of one table by id, kept per store until the table moves, and empty
 * until the feed has read `kind`: a row names an entry by id, and every reader
 * of one resolves it here.
 */
export function heldIndex<T extends { readonly id: string }>(
  kind: string,
  table: string,
  read: (store: RowStore) => readonly T[],
): (store: RowStore | null) => ReadonlyMap<string, T> {
  const kept = new WeakMap<
    RowStore,
    { at: number; index: ReadonlyMap<string, T> }
  >();
  return store => {
    if (!store) return NOTHING_HELD;
    const at = store.tableVersion(table);
    const held = kept.get(store);
    if (held?.at === at) return held.index;
    const index: ReadonlyMap<string, T> = kindRead(store, kind)
      ? new Map(read(store).map((entry): [string, T] => [entry.id, entry]))
      : NOTHING_HELD;
    kept.set(store, { at, index });
    return index;
  };
}
