import type { MaybeMasked, TypedDocumentNode } from '@apollo/client';
import { absentFieldsOf, decodeRow, type RowTable } from '#replica/rowTables';
import type { RowStore } from '#replica/rowStore';
import { useRowRead } from '#replica/useLiveRows';
import { useFragment } from '@apollo/client/react';
import {
  Kind,
  type FragmentDefinitionNode,
  type SelectionSetNode,
} from 'graphql';
import { heldReplica } from '#replica/localReplica';
import { isRecord } from '#utils/isRecord';
import {
  SHOPPING_LIST_ITEM_TABLE,
  SHOPPING_LIST_TABLE,
} from './listRows.generated';
import { useListLine } from './useListLine';

/**
 * The fields `selection` asks for, out of a stored value. A field the value
 * lacks reads as null, or is left out where the read is partial.
 */
function picked(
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

function definitionOf(
  document: TypedDocumentNode<unknown>,
  name: string,
): FragmentDefinitionNode | undefined {
  return document.definitions.find(
    (definition): definition is FragmentDefinitionNode =>
      definition.kind === Kind.FRAGMENT_DEFINITION &&
      definition.name.value === name,
  );
}

interface RowFragmentOptions<TData> {
  fragment: TypedDocumentNode<TData>;
  fragmentName: string;
  id: string | null;
}

/**
 * A row read by its own fragment: from Apollo's cache, or with the
 * `localReplica` flag on from the row store. The store holds every field the
 * row's readers select (`listedFragmentsCoverCells.test.ts` holds each read to
 * its table), so a fragment's selection picked out of it is the fragment's
 * whole answer, unless a field it selects was never filled; then the read is
 * partial, as Apollo's is.
 */
function useRowFragment<TData, TRow>(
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

/** A list line read by its own fragment; see `useRowFragment`. */
export const useLineFragment = <TData>(
  options: RowFragmentOptions<TData>,
): useFragment.Result<TData> =>
  useRowFragment(SHOPPING_LIST_ITEM_TABLE, options);

/** A list read by its own fragment; see `useRowFragment`. */
export const useListFragment = <TData>(
  options: RowFragmentOptions<TData>,
): useFragment.Result<TData> => useRowFragment(SHOPPING_LIST_TABLE, options);

/**
 * What the line's row holds of a fragment wider than it (a detail screen's),
 * as a partial read: the rest is left out, never read as null. Null with no
 * replica open, or no such line held.
 */
export function useLinePartial<TData>({
  fragment,
  fragmentName,
  id,
}: RowFragmentOptions<TData>):
  | Extract<useFragment.Result<TData>, { complete: false }>['data']
  | null {
  const line = useListLine(heldReplica() ? id : null);
  const definition = definitionOf(fragment, fragmentName);
  if (!line || !definition) return null;
  // Picked by the fragment's own selection, so it is the fragment's shape.
  return picked(
    definition.selectionSet,
    { ...line, __typename: 'ShoppingListItem' },
    'omit',
  ) as Extract<useFragment.Result<TData>, { complete: false }>['data'];
}
