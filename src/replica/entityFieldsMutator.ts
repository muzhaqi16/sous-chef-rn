import { columnFieldsOf, type RowTable } from './rowTables';
import type { RowMutator } from './rowWrites';

export type EntityFieldsInputs = {
  /** Absent when the cache holds no row: the server still takes the write. */
  entity?: { __typename: string; id: string };
  /** What the row shows meanwhile, in its own field names. */
  fields: Readonly<Record<string, unknown>>;
  /** The row as the person saw it, for a write that settles its conflicts. */
  baseline?: Readonly<Record<string, unknown>>;
};

/**
 * The row mutator of an `entityFields` write: the fields it states, on the row
 * it names, in whichever of `tables` holds that type. Its answer states the
 * row, so nothing is left to settle beyond landing it.
 */
export function entityFieldsMutator(
  tables: readonly RowTable<unknown, unknown>[],
): RowMutator<EntityFieldsInputs> {
  const byTypename = new Map(tables.map(table => [table.typename, table]));
  return {
    apply: (edit, { inputs: { entity, fields } }) => {
      const table = entity ? byTypename.get(entity.__typename) : undefined;
      if (!entity || !table) return;
      edit.patch(table, entity.id, columnFieldsOf(table, fields));
    },
  };
}
