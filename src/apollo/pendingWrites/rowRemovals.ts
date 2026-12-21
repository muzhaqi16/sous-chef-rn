import type { ReplayReconcilerTable } from '#apollo/offlineQueue/types';
import { heldReplica, heldReplicaWrites } from '#replica/heldReplica';
import type { RowStore } from '#replica/rowStore';
import type { RowTable } from '#replica/rowTables';
import type { RowKey, RowMutator, RowRead } from '#replica/rowWrites';
import { inputIdOf } from './inputId';

/** A delete of one row, which its answer names by key alone. */
export const deleteRow = (table: RowTable<unknown, unknown>): RowMutator => ({
  apply: (edit, { variables }) => {
    const id = inputIdOf(variables);
    if (id) edit.remove(table, id);
  },
  removes: ({ variables }) => {
    const id = inputIdOf(variables);
    return id ? [{ table: table.name, id }] : [];
  },
});

/** A parent's children's ids, as the device holds them when the delete is made. */
type ChildIds = { childIds?: readonly string[] };

/**
 * A delete of a parent row and its children: the children's ids are taken as
 * it is made, so the answer, which names only the parent, takes them all away.
 */
export const deleteWithChildren = (
  parent: RowTable<unknown, unknown>,
  child: RowTable<unknown, unknown>,
  childrenOf: (read: RowRead, parentId: string) => string[],
): RowMutator<ChildIds> => ({
  captures: ['childIds'],
  capture: (read, variables) => {
    const id = inputIdOf(variables);
    return id ? { childIds: childrenOf(read, id) } : {};
  },
  apply: (edit, { variables }) => {
    const id = inputIdOf(variables);
    if (!id) return;
    childrenOf(edit, id).forEach(childId => edit.remove(child, childId));
    edit.remove(parent, id);
  },
  removes: ({ variables, inputs: { childIds = [] } }) => {
    const id = inputIdOf(variables);
    if (!id) return [];
    return [
      { table: parent.name, id },
      ...childIds.map(
        (childId): RowKey => ({ table: child.name, id: childId }),
      ),
    ];
  },
});

/** A write on a row the server does not have: the server's copies go too. */
export const settleGone =
  (
    rowsOf: (store: RowStore, id: string) => RowKey[],
  ): ReplayReconcilerTable[string] =>
  (_cache, variables) => {
    const id = inputIdOf(variables);
    const store = heldReplica();
    if (!id || !store) return;
    heldReplicaWrites()?.applyServer({ removed: rowsOf(store, id) });
  };

/** A write on one row, with nothing under it, that the server does not have. */
export const settleGoneRow = (
  table: RowTable<unknown, unknown>,
): ReplayReconcilerTable[string] =>
  settleGone((_store, id) => [{ table: table.name, id }]);
