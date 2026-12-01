import type { DocumentNode } from '@apollo/client';
import {
  Kind,
  type FragmentDefinitionNode,
  type InlineFragmentNode,
  type SelectionSetNode,
} from 'graphql';
import { isRecord } from '#utils/isRecord';
import { scopeStorage } from '../offline/ApolloCachePersistence';
import type { FeedPosition } from './feedPositions';

// The upgrade's reads of what the build before held in Apollo's persisted
// cache, as the feed's rows. They go with the import, a release on.

/** The fields a selection names, by response key. */
const fieldOf = (selection: SelectionSetNode, key: string) =>
  selection.selections.find(
    node =>
      node.kind === Kind.FIELD &&
      (node.alias?.value ?? node.name.value) === key,
  );

/**
 * A snapshot's row selection for each type, as a fragment of its own with
 * every fragment it spreads, so a cache answers a row in the feed's shape.
 */
export function snapshotRowFragments(
  snapshotDocument: DocumentNode,
  prefix: string,
): {
  document: DocumentNode;
  nameOf: ReadonlyMap<string, string>;
} {
  const [query, ...spread] = snapshotDocument.definitions;
  const snapshot =
    query?.kind === Kind.OPERATION_DEFINITION
      ? fieldOf(query.selectionSet, 'syncSnapshot')
      : undefined;
  const rows =
    snapshot?.kind === Kind.FIELD && snapshot.selectionSet
      ? fieldOf(snapshot.selectionSet, 'rows')
      : undefined;
  const inline =
    rows?.kind === Kind.FIELD && rows.selectionSet
      ? rows.selectionSet.selections.filter(
          (node): node is InlineFragmentNode =>
            node.kind === Kind.INLINE_FRAGMENT && !!node.typeCondition,
        )
      : [];
  const nameOf = new Map<string, string>();
  const own = inline.flatMap((node): FragmentDefinitionNode[] => {
    if (!node.typeCondition) return [];
    const type = node.typeCondition.name.value;
    const name = `${prefix}_${type}`;
    nameOf.set(type, name);
    return [
      {
        kind: Kind.FRAGMENT_DEFINITION,
        name: { kind: Kind.NAME, value: name },
        typeCondition: node.typeCondition,
        selectionSet: node.selectionSet,
      },
    ];
  });
  return {
    document: { kind: Kind.DOCUMENT, definitions: [...own, ...spread] },
    nameOf,
  };
}

/** The scopes of `kind` Apollo's stored positions name, with their positions. */
export function storedPositions(kind: string): [string, FeedPosition][] {
  const text = scopeStorage.readPositions();
  if (!text) return [];
  const stored: unknown = JSON.parse(text);
  if (!Array.isArray(stored)) return [];
  return stored.flatMap((entry: unknown): [string, FeedPosition][] => {
    if (!Array.isArray(entry)) return [];
    const pair: readonly unknown[] = entry;
    const [id, position] = pair;
    return typeof id === 'string' &&
      isRecord(position) &&
      position.kind === kind &&
      typeof position.cursor === 'string'
      ? [
          [
            id,
            {
              kind,
              cursor: position.cursor,
              snapshotAt:
                typeof position.snapshotAt === 'number'
                  ? position.snapshotAt
                  : 0,
            },
          ],
        ]
      : [];
  });
}

/** The ids of `typename` a stored value refers to, at any depth. */
export function refsIn(value: unknown, typename: string, into: Set<string>) {
  if (Array.isArray(value)) {
    value.forEach(entry => refsIn(entry, typename, into));
  } else if (isRecord(value)) {
    const ref = value.__ref;
    if (typeof ref === 'string' && ref.startsWith(`${typename}:`)) {
      into.add(ref.slice(typename.length + 1));
    } else {
      Object.values(value).forEach(entry => refsIn(entry, typename, into));
    }
  }
  return into;
}
