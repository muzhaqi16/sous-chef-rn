import { useSyncExternalStore } from 'react';
import type { RowStore } from './rowStore';

interface CachedRead {
  at: number;
  value: unknown;
}

/** Each store's reads by key, kept while a mounted reader watches the key. */
const byStore = new WeakMap<
  RowStore,
  { values: Map<string, CachedRead>; readers: Map<string, number> }
>();

function readsOf(store: RowStore) {
  let reads = byStore.get(store);
  if (!reads) {
    reads = { values: new Map(), readers: new Map() };
    byStore.set(store, reads);
  }
  return reads;
}

/**
 * `read`'s value for `key`, read again only once `at` has moved. `read` gets
 * the value it gave last, so it can hand back what did not change.
 */
function cached<T>(
  store: RowStore,
  key: string,
  at: number,
  read: (previous: T | undefined) => T,
): T {
  const { values } = readsOf(store);
  // Stored by this function under `key`, whose readers all read one type.
  const entry = values.get(key) as { at: number; value: T } | undefined;
  if (entry?.at === at) return entry.value;
  const value = read(entry?.value);
  values.set(key, { at, value });
  return value;
}

/** A reader of `key` while `watch` runs: the key's value goes with its last one. */
function counted(
  store: RowStore,
  key: string,
  watch: () => () => void,
): () => void {
  const { values, readers } = readsOf(store);
  readers.set(key, (readers.get(key) ?? 0) + 1);
  const stop = watch();
  return () => {
    stop();
    const left = (readers.get(key) ?? 1) - 1;
    if (left > 0) {
      readers.set(key, left);
      return;
    }
    readers.delete(key);
    values.delete(key);
  };
}

/** @internal How many reads `store` keeps, which its mounted readers bound. */
export const keptReadsOf = (store: RowStore): number =>
  byStore.get(store)?.values.size ?? 0;

const unsubscribed = () => () => {};

/**
 * A read of `table` (or of several) that renders again only after a
 * transaction touched one. `key` names the read; `none` is what it gives with
 * no store open. `read` gets its last value, to keep what an unrelated change
 * left as it was.
 */
export function useTableRead<T>(
  store: RowStore | null,
  table: string | readonly string[],
  key: string,
  read: (store: RowStore, previous: T | undefined) => T,
  none: T,
): T {
  const tables = typeof table === 'string' ? [table] : table;
  const name = `${tables.join('+')}:${key}`;
  return useSyncExternalStore(
    store
      ? listener => counted(store, name, () => store.watch(tables, listener))
      : unsubscribed,
    () =>
      store
        ? cached(
            store,
            name,
            // Each table's version only grows, so their sum moves with any of them.
            tables.reduce((sum, each) => sum + store.tableVersion(each), 0),
            previous => read(store, previous),
          )
        : none,
  );
}

/**
 * A read of one row that renders again only when that row changed. `key`
 * names the read: two reads of one row can give different values.
 */
export function useRowRead<T>(
  store: RowStore | null,
  table: string,
  id: string | null,
  key: string,
  read: (store: RowStore, id: string) => T,
  none: T,
): T {
  const name = `${table}#${id ?? ''}:${key}`;
  return useSyncExternalStore(
    store && id
      ? listener =>
          counted(store, name, () =>
            store.watch([table], changes => {
              if (changes.some(change => change.ids.has(id))) listener();
            }),
          )
      : unsubscribed,
    () =>
      store && id
        ? cached(store, name, store.rowVersion(table, id), () =>
            read(store, id),
          )
        : none,
  );
}
