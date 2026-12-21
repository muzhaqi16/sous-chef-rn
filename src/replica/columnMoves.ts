/**
 * A column an update renamed: rows no server can send again keep its value.
 * A phone can update from any earlier version, so an entry is never removed.
 */
export interface ColumnMove {
  table: string;
  from: string;
  to: string;
}

export const COLUMN_MOVES: readonly ColumnMove[] = [];
