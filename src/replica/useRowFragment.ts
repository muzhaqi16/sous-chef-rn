import type {
  ApolloCache,
  MaybeMasked,
  TypedDocumentNode,
  Unmasked,
} from '@apollo/client';
import { useFragment } from '@apollo/client/react';
import {
  Kind,
  type FragmentDefinitionNode,
  type SelectionSetNode,
} from 'graphql';
import { isRecord } from '#utils/isRecord';
import { heldReplica } from './heldReplica';
import type { RowStore } from './rowStore';
import { absentFieldsOf, decodeRow, type RowTable } from './rowTables';
import { useRowRead, useTableRead } from './useLiveRows';

/**
 * The fields `selection` asks for, out of a stored value. A field the value
 * lacks reads as null, or is left out where the read is partial.
 */
export function picked(
  selection: SelectionSetNode,
  value: unknown,
  lacking: 'null' | 'omit' = 'null',
): unknown {
  if (Array.isArray(value)) {
    return value.map(entry => picked(selection, entry, lacking));
  }
  if (!isRecord(value)) return value;
  const out: Record<string, unknown> = {};
  if (typeof value.__typename === 'string') out.__typename = value.__typename;
  for (const node of selection.selections) {
    if (node.kind !== Kind.FIELD) continue;
    const key = node.alias?.value ?? node.name.value;
    const held = value[key];
    if (held === undefined && lacking === 'omit') continue;
    out[key] = node.selectionSet
      ? picked(node.selectionSet, held, lacking)
      : held ?? null;
  }
  return out;
}

export function definitionOf(
  document: TypedDocumentNode<unknown>,
  name: string,
): FragmentDefinitionNode | undefined {
  return document.definitions.find(
    (definition): definition is FragmentDefinitionNode =>
      definition.kind === Kind.FRAGMENT_DEFINITION &&
      definition.name.value === name,
  );
}

/** Whether `row` holds every field `definition` selects: none never filled. */
function holdsWhole(
  row: Record<string, unknown>,
  definition: FragmentDefinitionNode,
): boolean {
  const absent = absentFieldsOf(row);
  return !definition.selectionSet.selections.some(
    node => node.kind === Kind.FIELD && absent.has(node.name.value),
  );
}

export interface RowFragmentOptions<TData> {
  fragment: TypedDocumentNode<TData>;
  fragmentName: string;
  id: string | null;
}

/**
 * A row read by its own fragment: from Apollo's cache, or with the
 * `localReplica` flag on from the replica. The replica holds every field the
 * row's readers select (`listedFragmentsCoverCells.test.ts` holds each read to
 * its table), so a fragment's selection picked out of it is the fragment's
 * whole answer, unless a field it selects was never filled; then the read is
 * partial, as Apollo's is.
 */
export function useRowFragment<TData, TRow>(
  table: RowTable<TRow, unknown>,
  { fragment, fragmentName, id }: RowFragmentOptions<TData>,
): useFragment.Result<TData> {
  const onRows = heldReplica() !== null;
  const apollo = useFragment({
    fragment,
    fragmentName,
    from: !onRows && id ? { __typename: table.typename, id } : null,
  });
  const row = useRowRead(
    heldReplica(),
    table.name,
    onRows ? id : null,
    (store: RowStore, rowId: string) => {
      const [held] = store.read(`SELECT * FROM ${table.name} WHERE id = ?`, [
        rowId,
      ]);
      return held ? decodeRow(table, held) : null;
    },
    null,
  );
  const definition = definitionOf(fragment, fragmentName);
  // With no `from`, Apollo's read is the empty, incomplete one.
  if (!onRows || !isRecord(row) || !definition) return apollo;
  const data = picked(definition.selectionSet, {
    ...row,
    __typename: table.typename,
  });
  const absent = absentFieldsOf(row);
  const lacking = definition.selectionSet.selections.some(
    node => node.kind === Kind.FIELD && absent.has(node.name.value),
  );
  // Picked by the fragment's own selection, so it is the fragment's shape.
  return lacking
    ? {
        data: data as Extract<
          useFragment.Result<TData>,
          { complete: false }
        >['data'],
        dataState: 'partial',
        complete: false,
      }
    : {
        data: data as MaybeMasked<TData>,
        dataState: 'complete',
        complete: true,
      };
}

/**
 * A row by its own fragment outside a render, as a write reads what it builds
 * on: the replica's row while it holds one, else Apollo's cache (optimistic).
 */
export function readRowFragment<TData>(
  cache: ApolloCache,
  table: RowTable<unknown, unknown>,
  { fragment, fragmentName, id }: RowFragmentOptions<TData> & { id: string },
): Unmasked<TData> | null {
  const store = heldReplica();
  const definition = definitionOf(fragment, fragmentName);
  const [held] = store
    ? store.read(`SELECT * FROM ${table.name} WHERE id = ?`, [id])
    : [];
  const row = held ? decodeRow(table, held) : null;
  if (definition && isRecord(row) && holdsWhole(row, definition)) {
    // Picked by the fragment's own selection, so it is the fragment's shape.
    return picked(definition.selectionSet, {
      ...row,
      __typename: table.typename,
    }) as Unmasked<TData>;
  }
  return cache.readFragment<TData>({
    id: cache.identify({ __typename: table.typename, id }),
    fragment,
    fragmentName,
    optimistic: true,
  });
}

/**
 * Rows read by their own fragment, in the order of `ids`, from the replica:
 * `useFragmentList`'s counterpart, null where it holds no such row. Empty
 * with no replica open.
 */
export function useRowFragmentList<TData>(
  table: RowTable<unknown, unknown>,
  {
    fragment,
    fragmentName,
    ids,
  }: Omit<RowFragmentOptions<TData>, 'id'> & { ids: readonly string[] },
): Array<Unmasked<TData> | null> {
  const store = heldReplica();
  return useTableRead<Array<Unmasked<TData> | null>>(
    ids.length > 0 ? store : null,
    table.name,
    `${fragmentName}:${ids.join(',')}`,
    open => {
      const definition = definitionOf(fragment, fragmentName);
      if (!definition) return ids.map(() => null);
      const byId = new Map(
        open
          .read(
            `SELECT * FROM ${table.name} WHERE id IN (SELECT value FROM json_each(?))`,
            [JSON.stringify(ids)],
          )
          .map(row => [String(row.id), decodeRow(table, row)]),
      );
      return ids.map(id => {
        const row = byId.get(id);
        // Picked by the fragment's own selection, so it is the fragment's shape.
        return isRecord(row) && holdsWhole(row, definition)
          ? (picked(definition.selectionSet, {
              ...row,
              __typename: table.typename,
            }) as Unmasked<TData>)
          : null;
      });
    },
    [],
  );
}
