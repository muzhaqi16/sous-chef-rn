import { gql, type StoreObject } from '@apollo/client';
import type { DocumentNode } from 'graphql';

/** A normalized entity, intersected with `StoreObject` to satisfy `cache.identify`. */
export type FieldsEntityRef = StoreObject & {
  __typename: string;
  id: string;
};

/**
 * The runtime fragment for one (type, field-shape) pair, memoized. Content varies
 * per call site, so a FIXED fragment name makes graphql-tag warn per shape and
 * grow a module-scope cache that never hits; the name is derived from the content.
 */
const fieldsFragments = new Map<string, DocumentNode>();

export function fieldsFragment(
  typename: string,
  selections: string,
): DocumentNode {
  const shapeKey = `${typename}:${selections}`;
  const memo = fieldsFragments.get(shapeKey);
  if (memo) return memo;

  const built = gql`
      fragment Fields_${typename}_${shapeHash(shapeKey)} on ${typename} {
        __typename
        ${selections}
      }
    `;
  fieldsFragments.set(shapeKey, built);
  return built;
}

/**
 * A short, stable digest of a field shape — djb2 in base-36, so the result is
 * name-safe. Only needs uniqueness per shape within one process.
 */
function shapeHash(input: string): string {
  let hash = 5381;
  for (let i = 0; i < input.length; i++) {
    hash = ((hash << 5) + hash + input.charCodeAt(i)) | 0;
  }
  return (hash >>> 0).toString(36);
}
