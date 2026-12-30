/**
 * A column an update renamed: rows no server can send again keep its value.
 * With `to: null` it is dropped, value and all, so only for a column no version
 * of the app or the API ever filled. A phone can update from any earlier
 * version, so an entry is never removed.
 */
export interface ColumnMove {
  table: string;
  from: string;
  to: string | null;
}

export const COLUMN_MOVES: readonly ColumnMove[] = [
  { table: 'shopping_list', from: 'basedOnTemplate', to: null },
];
