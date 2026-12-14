/** A list read's values, with the row each was mapped from. */
export interface MappedRows<T> {
  readonly values: readonly T[];
  /** What the values were mapped against beside their rows. */
  readonly over?: unknown;
  readonly from: ReadonlyMap<
    string,
    { readonly row: string; readonly value: T | null }
  >;
}

/** No rows read. */
export const NO_MAPPED_ROWS: MappedRows<never> = {
  values: [],
  from: new Map(),
};

/**
 * `rows` as the app's values. A row equal to the one `previous` mapped keeps
 * its value, and an unchanged list keeps `previous`, so a change to another row
 * of the table renders no cell over this one again. `over` is what `map` reads
 * beside the row (the reference data a row names by id): a new one maps every
 * row again. A row `map` gives null for is left out.
 */
export function mapRows<TRow extends { id: string }, T>(
  rows: readonly TRow[],
  previous: MappedRows<T> | undefined,
  map: (row: TRow) => T | null,
  over?: unknown,
): MappedRows<T> {
  const from = new Map<string, { row: string; value: T | null }>();
  const kept = previous?.over === over ? previous : undefined;
  const values: T[] = [];
  for (const row of rows) {
    const json = JSON.stringify(row);
    const keptRow = kept?.from.get(row.id);
    const value = keptRow && keptRow.row === json ? keptRow.value : map(row);
    from.set(row.id, { row: json, value });
    if (value !== null) values.push(value);
  }
  if (
    kept &&
    kept.values.length === values.length &&
    kept.values.every((value, index) => value === values[index])
  ) {
    return kept;
  }
  return { values, from, over };
}
