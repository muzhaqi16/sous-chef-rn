import type { MaybeMasked, TypedDocumentNode } from '@apollo/client';
import { absentFieldsOf } from '#replica/rowTables';
import { useFragment } from '@apollo/client/react';
import {
  Kind,
  type FragmentDefinitionNode,
  type SelectionSetNode,
} from 'graphql';
import { heldListRowStore } from './listRowStore';
import { isRecord } from '#utils/isRecord';
import { useListLine } from './useListLine';

/** The fields `selection` asks for, out of a stored value. */
function picked(selection: SelectionSetNode, value: unknown): unknown {
  if (Array.isArray(value)) return value.map(entry => picked(selection, entry));
  if (!isRecord(value)) return value;
  const out: Record<string, unknown> = {};
  if (typeof value.__typename === 'string') out.__typename = value.__typename;
  for (const node of selection.selections) {
    if (node.kind !== Kind.FIELD) continue;
    const key = node.alias?.value ?? node.name.value;
    const held = value[key];
    out[key] = node.selectionSet
      ? picked(node.selectionSet, held)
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

/**
 * A line read by its own fragment: from Apollo's cache, or with the
 * `listRowStore` flag on from the row store. The store holds every field the
 * line's readers select (its `ShoppingListItemReaders`), so a fragment's
 * selection picked out of it is the fragment's whole answer, unless a field
 * it selects was never filled; then the read is partial, as Apollo's is.
 */
export function useLineFragment<TData>({
  fragment,
  fragmentName,
  id,
}: {
  fragment: TypedDocumentNode<TData>;
  fragmentName: string;
  id: string | null;
}): useFragment.Result<TData> {
  const onRows = heldListRowStore() !== null;
  const apollo = useFragment({
    fragment,
    fragmentName,
    from: !onRows && id ? { __typename: 'ShoppingListItem', id } : null,
  });
  const line = useListLine(onRows ? id : null);
  const definition = definitionOf(fragment, fragmentName);
  // With no `from`, Apollo's read is the empty, incomplete one.
  if (!onRows || !line || !definition) return apollo;
  const data = picked(definition.selectionSet, {
    ...line,
    __typename: 'ShoppingListItem',
  });
  const absent = absentFieldsOf(line);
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
