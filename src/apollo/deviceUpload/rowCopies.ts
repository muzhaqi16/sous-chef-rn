import { sha256 } from 'js-sha256';
import type { SqlRow, SqlValue } from '#platform/ports';
import type { RowTable } from '#replica/rowTables';
import { isRecord } from '#utils/isRecord';

type AnyTable = RowTable<unknown, unknown>;

/** A row with the ids it holds changed for a copy's. */
export type CopyRow = (table: AnyTable, row: SqlRow) => SqlRow;

/** The food a row names under an id the phone gave it. */
function foodIdOf({ itemId, item }: SqlRow): unknown {
  if (itemId) return itemId;
  const food: unknown = typeof item === 'string' ? JSON.parse(item) : null;
  return isRecord(food) ? food.id : null;
}

/**
 * Copies the phone's rows under new ids: every id the phone gave a row or a
 * food, wherever a row names it. The same upload gives the same ids in every
 * run, so a resend still names the row it sent. What the server gave its id,
 * such as a unit, keeps it.
 */
export function copiesFor(uploadId: string, held: readonly SqlRow[]): CopyRow {
  const copies = new Map<unknown, string>();
  for (const id of held.flatMap(row => [row.id, foodIdOf(row)])) {
    // A CUID2's shape, which the API holds an id to.
    if (typeof id !== 'string' || !id) continue;
    copies.set(id, `c${sha256(`${uploadId}:${id}`).slice(0, 23)}`);
  }
  const copied = (value: unknown): unknown => copies.get(value) ?? value;

  return (table, row) => {
    const nested = new Set(
      [...table.columns, ...table.lifted]
        .filter(({ kind }) => kind === 'json')
        .map(({ name }) => name),
    );
    const copyOf = (name: string, value: SqlValue): SqlValue =>
      nested.has(name) && typeof value === 'string'
        ? JSON.stringify(JSON.parse(value), (_key, part: unknown) =>
            copied(part),
          )
        : copies.get(value) ?? value;
    return Object.fromEntries(
      Object.entries(row).map(([name, value]) => [name, copyOf(name, value)]),
    );
  };
}
