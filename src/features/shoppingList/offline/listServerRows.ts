import type { ServerRow } from '#replica/rowWrites';
import { isRecord } from '#utils/isRecord';
import { LIST_ROW_TABLES } from './listRows.generated';

const TABLE_OF = new Map<string, string>(
  LIST_ROW_TABLES.map(table => [table.typename, table.name]),
);

/** The feed's rows, each in its table; an entry of no list table is left out. */
export function serverRowsOf(entries: unknown): ServerRow[] {
  if (!Array.isArray(entries)) return [];
  return entries.flatMap((entry: unknown) => {
    if (!isRecord(entry)) return [];
    const table = TABLE_OF.get(String(entry.__typename));
    const id = typeof entry.id === 'string' ? entry.id : null;
    return table && id ? [{ table, row: { ...entry, id } }] : [];
  });
}
