import { matchesEveryWord } from '#utils/searchUtils';

/**
 * One local list search, matching as `matchesEveryWord` does, so a list finds
 * what the API's search would.
 */
export type Accessor<T> = keyof T | ((item: T) => string | null | undefined);

const read = <T>(item: T, key: Accessor<T>): string | null | undefined => {
  if (typeof key === 'function') return key(item);
  const value = item[key];
  // A non-string field simply does not match, rather than stringifying into
  // something a search term could accidentally hit ("[object Object]").
  return typeof value === 'string' ? value : undefined;
};

/** One item against one term — for a compound filter that has other criteria. */
export function matchesTerm<T>(
  item: T,
  term: string,
  keys: ReadonlyArray<Accessor<T>>,
): boolean {
  return matchesEveryWord(
    keys.map(key => read(item, key)),
    term,
  );
}

/**
 * Items where any accessor contains `term`. An empty term returns the ORIGINAL
 * array — same reference, so a list does not re-render on a cleared search box.
 */
export function filterByTerm<T>(
  items: readonly T[] | null | undefined,
  term: string,
  keys: ReadonlyArray<Accessor<T>>,
): readonly T[] {
  if (!items) return EMPTY;
  const needle = term.trim().toLowerCase();
  if (!needle) return items;
  return items.filter(item => matchesTerm(item, needle, keys));
}

const EMPTY: readonly never[] = [];

/** `filterByTerm` for a render path. The compiler memoizes the result. */
export function useLocalSearch<T>(
  items: readonly T[] | null | undefined,
  term: string,
  keys: ReadonlyArray<Accessor<T>>,
): readonly T[] {
  return filterByTerm(items, term, keys);
}

/** The item IS the string — folder names, tags. */
export const identity = <T>(value: T): T => value;
