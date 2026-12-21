import type { LocalInputs } from './pendingWrite';
import type { RowTable } from './rowTables';
import type { RowMutator, RowRead } from './rowWrites';

/** A row of a kind that has one default. */
interface DefaultFields {
  id: string;
  isDefault: boolean;
}

type DisplacedInputs = {
  /** The rows that held the default as the write was made. */
  displaced?: string[];
};

/**
 * `mutator`'s write, taking the default from the rows of `table` that hold it.
 * `rivalsOf` names them for a write that makes its row the default, and none
 * for any other.
 */
export function takingDefault<TInputs extends LocalInputs & DisplacedInputs>(
  table: RowTable<unknown, DefaultFields>,
  rivalsOf: (
    read: RowRead,
    inputs: Partial<TInputs>,
  ) => readonly { readonly id: string }[],
  mutator: RowMutator<TInputs>,
): RowMutator<TInputs> {
  return {
    ...mutator,
    captures: [...(mutator.captures ?? []), 'displaced'],
    capture: (read, variables, context) => {
      const captured: Partial<TInputs> =
        mutator.capture?.(read, variables, context) ?? {};
      return {
        ...captured,
        displaced: rivalsOf(read, context.given).map(({ id }) => id),
      };
    },
    apply: (edit, write) => {
      for (const { id } of rivalsOf(edit, write.inputs)) {
        edit.patch(table, id, { isDefault: false });
      }
      mutator.apply(edit, write);
    },
    // Its answer states the row it made the default, not the ones it displaced.
    commit: (read, write, data) => [
      ...(mutator.commit?.(read, write, data) ?? []),
      ...(write.inputs.displaced ?? []).map(id => ({
        table: table.name,
        row: { id, isDefault: false },
      })),
    ],
  };
}
