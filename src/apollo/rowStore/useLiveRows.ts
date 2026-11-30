import { useSyncExternalStore } from 'react';
import type { RowStore } from './rowStore';

const reads = new WeakMap<
  RowStore,
  Map<string, { at: number; value: unknown }>
>();

/** `read`'s value for `key`, read again only once `at` has moved. */
function cached<T>(store: RowStore, key: string, at: number, read: () => T): T {
  const held =
    reads.get(store) ?? new Map<string, { at: number; value: unknown }>();
  reads.set(store, held);
  const entry = held.get(key);
  // Stored by this function under `key`, which only one reader uses.
  if (entry?.at === at) return entry.value as T;
  const value = read();
  held.set(key, { at, value });
  return value;
}

const unsubscribed = () => () => {};

/**
 * A read of `table` that renders again only after a transaction touched it.
 * `key` names the read; `none` is what it gives with no store open.
 */
export function useTableRead<T>(
  store: RowStore | null,
  table: string,
  key: string,
  read: (store: RowStore) => T,
  none: T,
): T {
  return useSyncExternalStore(
    store ? listener => store.watch([table], listener) : unsubscribed,
    () =>
      store
        ? cached(store, `${table}:${key}`, store.tableVersion(table), () =>
            read(store),
          )
        : none,
  );
}

/** A read of one row that renders again only when that row changed. */
export function useRowRead<T>(
  store: RowStore | null,
  table: string,
  id: string | null,
  read: (store: RowStore, id: string) => T,
  none: T,
): T {
  return useSyncExternalStore(
    store && id
      ? listener =>
          store.watch([table], changes => {
            if (changes.some(change => change.ids.has(id))) listener();
          })
      : unsubscribed,
    () =>
      store && id
        ? cached(store, `${table}#${id}`, store.rowVersion(table, id), () =>
            read(store, id),
          )
        : none,
  );
}
