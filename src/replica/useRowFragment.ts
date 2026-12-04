import type {
  ApolloCache,
  MaybeMasked,
  TypedDocumentNode,
  Unmasked,
} from '@apollo/client';
import { useFragment } from '@apollo/client/react';
import {
  Kind,
  type FieldNode,
  type FragmentDefinitionNode,
  type NamedTypeNode,
  type SelectionNode,
  type SelectionSetNode,
} from 'graphql';
import fragmentMatcherData from '#graphql/generated/fragmentMatcher.json';
import { isRecord } from '#utils/isRecord';
import { heldReplica } from './heldReplica';
import type { RowStore } from './rowStore';
import { absentFieldsOf, decodeRow, type RowTable } from './rowTables';
import { useRowRead, useTableRead } from './useLiveRows';

const POSSIBLE_TYPES: Readonly<Partial<Record<string, readonly string[]>>> =
  fragmentMatcherData.possibleTypes;

/** Whether a fragment on `condition` applies to a value of `typename`. */
function applies(
  condition: NamedTypeNode | undefined,
  typename: unknown,
): boolean {
  if (!condition || typeof typename !== 'string') return true;
  const name = condition.name.value;
  return name === typename || !!POSSIBLE_TYPES[name]?.includes(typename);
}

/**
 * The fields a selection asks of a value of `typename`, by response key: one
 * selected in several places (a spread among them) merges its sub-selections,
 * as GraphQL collects them.
 */
function collectFields(
  selection: SelectionSetNode,
  typename: unknown,
  into: Map<string, FieldNode[]> = new Map(),
): Map<string, FieldNode[]> {
  for (const node of selection.selections) {
    if (node.kind === Kind.FIELD) {
      const key = node.alias?.value ?? node.name.value;
      into.set(key, [...(into.get(key) ?? []), node]);
    } else if (
      node.kind === Kind.INLINE_FRAGMENT &&
      applies(node.typeCondition, typename)
    ) {
      collectFields(node.selectionSet, typename, into);
    }
  }
  return into;
}

/**
 * The fields `selection` asks for, out of a stored value, the fields of the
 * fragments it spreads included: the row is their only copy. A field the value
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
  for (const [key, nodes] of collectFields(selection, value.__typename)) {
    const held = value[key];
    if (held === undefined && lacking === 'omit') continue;
    const inner = nodes.flatMap(node => node.selectionSet?.selections ?? []);
    out[key] =
      inner.length > 0
        ? picked({ kind: Kind.SELECTION_SET, selections: inner }, held, lacking)
        : held ?? null;
  }
  return out;
}

type Fragments = ReadonlyMap<string, FragmentDefinitionNode>;

/** `selection` with each spread in place as an inline fragment on its type. */
function inlined(
  selection: SelectionSetNode,
  fragments: Fragments,
): SelectionSetNode {
  return {
    ...selection,
    selections: selection.selections.flatMap((node): SelectionNode[] => {
      if (node.kind === Kind.FRAGMENT_SPREAD) {
        const spread = fragments.get(node.name.value);
        return spread
          ? [
              {
                kind: Kind.INLINE_FRAGMENT,
                typeCondition: spread.typeCondition,
                selectionSet: inlined(spread.selectionSet, fragments),
              },
            ]
          : [];
      }
      return node.selectionSet
        ? [{ ...node, selectionSet: inlined(node.selectionSet, fragments) }]
        : [node];
    }),
  };
}

const DEFINITIONS = new WeakMap<
  object,
  Map<string, FragmentDefinitionNode | undefined>
>();

/** The fragment `name` in `document`, its spreads in place. */
export function definitionOf(
  document: TypedDocumentNode<unknown>,
  name: string,
): FragmentDefinitionNode | undefined {
  const byName =
    DEFINITIONS.get(document) ??
    new Map<string, FragmentDefinitionNode | undefined>();
  DEFINITIONS.set(document, byName);
  if (byName.has(name)) return byName.get(name);
  const fragments: Fragments = new Map(
    document.definitions
      .filter(
        (definition): definition is FragmentDefinitionNode =>
          definition.kind === Kind.FRAGMENT_DEFINITION,
      )
      .map(definition => [definition.name.value, definition]),
  );
  const found = fragments.get(name);
  const definition = found && {
    ...found,
    selectionSet: inlined(found.selectionSet, fragments),
  };
  byName.set(name, definition);
  return definition;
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
 * A row read by its own fragment from the replica. It holds every field the
 * row's readers select (`listedFragmentsCoverCells.test.ts` holds each read to
 * its table), so a fragment's selection picked out of it is the fragment's
 * whole answer, unless a field it selects was never filled; then the read is
 * partial, as Apollo's is. With no such row held, it is Apollo's empty read.
 */
export function useHeldRowFragment<TData, TRow>(
  table: RowTable<TRow, unknown>,
  { fragment, fragmentName, id }: RowFragmentOptions<TData>,
): useFragment.Result<TData> {
  const empty = useFragment({ fragment, fragmentName, from: null });
  const row = useRowRead(
    heldReplica(),
    table.name,
    id,
    (store: RowStore, rowId: string) => {
      const [held] = store.read(`SELECT * FROM ${table.name} WHERE id = ?`, [
        rowId,
      ]);
      return held ? decodeRow(table, held) : null;
    },
    null,
  );
  const definition = definitionOf(fragment, fragmentName);
  if (!isRecord(row) || !definition) return empty;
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
 * {@link useHeldRowFragment} while the replica is open, else from Apollo's
 * cache, for a scope Apollo still holds where the replica did not open.
 */
export function useRowFragment<TData, TRow>(
  table: RowTable<TRow, unknown>,
  options: RowFragmentOptions<TData>,
): useFragment.Result<TData> {
  const onRows = heldReplica() !== null;
  const { fragment, fragmentName, id } = options;
  const apollo = useFragment({
    fragment,
    fragmentName,
    from: !onRows && id ? { __typename: table.typename, id } : null,
  });
  const held = useHeldRowFragment(table, {
    ...options,
    id: onRows ? id : null,
  });
  return onRows ? held : apollo;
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
