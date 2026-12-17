import type { StrictTypedTypePolicies } from '#graphql/generated/typePolicies.generated';

/**
 * A page is read once and evicted once applied, so these never become rows of
 * their own, and a replacing merge leaves one answer pinning what it names.
 */
export const feedTypePolicies: StrictTypedTypePolicies = {
  Query: {
    fields: {
      syncChanges: { keyArgs: false, merge: false },
      syncSnapshots: { keyArgs: false, merge: false },
    },
  },
  SyncScope: { keyFields: false },
  SyncScopeSnapshot: { keyFields: false },
  SyncRemoval: { keyFields: false },
};
