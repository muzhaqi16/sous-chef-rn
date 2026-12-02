import type { ApolloCache } from '@apollo/client';
import type { Query } from '#graphql/generated/schemaTypes';

/**
 * The signed-in user's cache id, which `ROOT_QUERY.me` points at once a read of
 * `me` has landed; the caller's own collections live on that record. Undefined
 * before one. `cache.modify` reads here: returning `existing` writes nothing.
 */
export function meCacheId(cache: ApolloCache): string | undefined {
  let id: string | undefined;
  cache.modify<Pick<Query, 'me'>>({
    id: 'ROOT_QUERY',
    fields: {
      me: (existing, { isReference }) => {
        if (isReference(existing)) id = existing.__ref;
        return existing;
      },
    },
  });
  return id;
}
