import { columnFieldsOf, type RowTable } from './rowTables';
import type { RowMutator } from './rowWrites';
import type { EntityKey } from '#apollo/utils/entityKey';

/**
 * A row's fields as an edit states them, by the row's own names: a name the
 * row lacks does not compile. `columnFieldsOf` keeps each value only where
 * its column holds that kind.
 */
export type RowFieldEdits<TRow> = TRow extends unknown
  ? { readonly [K in keyof TRow]?: unknown }
  : never;

export type EntityFieldsInputs<TRow = Record<string, unknown>> = {
  /** Absent when the device holds no row: the server still takes the write. */
  entity?: EntityKey;
  /** What the row shows meanwhile, in its own field names. */
  fields: RowFieldEdits<TRow>;
  /** The row as the person saw it, for a write that settles its conflicts. */
  baseline?: Readonly<Record<string, unknown>>;
};

/** The columns of each table: a write states those of the one it edits. */
type RowOf<TTable> = TTable extends RowTable<infer TRow, unknown>
  ? TRow
  : never;

/**
 * The row mutator of a field edit: the fields it states, on the row
 * it names, in whichever of `tables` holds that type. Its answer states the
 * row, so nothing is left to settle beyond landing it.
 */
export function entityFieldsMutator<TTable extends RowTable<unknown, object>>(
  tables: readonly TTable[],
): RowMutator<EntityFieldsInputs<RowOf<TTable>>> {
  const byTypename = new Map(tables.map(table => [table.typename, table]));
  return {
    apply: (edit, { inputs: { entity, fields } }) => {
      const table = entity ? byTypename.get(entity.__typename) : undefined;
      if (!entity || !table) return;
      edit.patch(table, entity.id, columnFieldsOf(table, fields));
    },
  };
}
