import type { ApolloCache, TypedDocumentNode, Unmasked } from '@apollo/client';
import {
  Kind,
  OperationTypeNode,
  type DocumentNode,
  type FragmentDefinitionNode,
} from 'graphql';
import { isRecord } from '#utils/isRecord';

const QUERIES = new WeakMap<DocumentNode, DocumentNode | null>();

/** A fragment document as a query spreading its first fragment, which `diff` reads at an entity. */
function queryOf(fragment: DocumentNode): DocumentNode | null {
  const known = QUERIES.get(fragment);
  if (known !== undefined) return known;
  const [main] = fragment.definitions.filter(
    (definition): definition is FragmentDefinitionNode =>
      definition.kind === Kind.FRAGMENT_DEFINITION,
  );
  const query: DocumentNode | null = main
    ? {
        kind: Kind.DOCUMENT,
        definitions: [
          {
            kind: Kind.OPERATION_DEFINITION,
            operation: OperationTypeNode.QUERY,
            selectionSet: {
              kind: Kind.SELECTION_SET,
              selections: [{ kind: Kind.FRAGMENT_SPREAD, name: main.name }],
            },
          },
          ...fragment.definitions,
        ],
      }
    : null;
  QUERIES.set(fragment, query);
  return query;
}

/** The entity a record names; a stand-in (`id: ''`) names none. */
const entityOf = (record: unknown) =>
  isRecord(record) &&
  typeof record.__typename === 'string' &&
  typeof record.id === 'string' &&
  record.id !== ''
    ? { __typename: record.__typename, id: record.id }
    : null;

const versionOf = (record: unknown): number =>
  isRecord(record) && typeof record.version === 'number' ? record.version : 0;

/**
 * `neutral`, with each field Apollo's cache holds whole on the entity it names
 * in its place, unless its copy is the older of the two. A field held only in
 * part keeps its neutral value, so a row never takes a part of one.
 */
export function cachedRecord<TData>(
  cache: ApolloCache,
  fragment: TypedDocumentNode<TData, unknown>,
  neutral: Unmasked<TData>,
): Unmasked<TData> {
  const entity = entityOf(neutral);
  const id = entity ? cache.identify(entity) : undefined;
  const query = queryOf(fragment);
  const held = id
    ? cache.readFragment({ id, fragment, returnPartialData: true })
    : null;
  if (!id || !query || !held) return neutral;
  const absent = cache.diff({
    id,
    query,
    returnPartialData: true,
    optimistic: false,
  }).missing?.missing;
  if (typeof absent === 'string') return neutral;
  const whole: Partial<Unmasked<TData>> = { ...held };
  if (absent && isRecord(whole)) {
    for (const key of Object.keys(absent)) Reflect.deleteProperty(whole, key);
  }
  const merged = { ...neutral, ...whole };
  return versionOf(merged) < versionOf(neutral) ? neutral : merged;
}
