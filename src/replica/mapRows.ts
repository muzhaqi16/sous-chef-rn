/** A list read's values, with the row each was mapped from. */
export interface MappedRows<T> {
  readonly values: readonly T[];
  readonly from: ReadonlyMap<
    string,
    { readonly row: string; readonly value: T }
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
 * of the table renders no cell over this one again.
 */
export function mapRows<TRow extends { id: string }, T>(
  rows: readonly TRow[],
  previous: MappedRows<T> | undefined,
  map: (row: TRow) => T,
): MappedRows<T> {
  const from = new Map<string, { row: string; value: T }>();
  const values = rows.map(row => {
    const json = JSON.stringify(row);
    const kept = previous?.from.get(row.id);
    const value = kept && kept.row === json ? kept.value : map(row);
    from.set(row.id, { row: json, value });
    return value;
  });
  if (
    previous &&
    previous.values.length === values.length &&
    previous.values.every((value, index) => value === values[index])
  ) {
    return previous;
  }
  return { values, from };
}
