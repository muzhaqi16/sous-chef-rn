/**
 * Shared utilities for home management hooks
 */

import type { ApolloCache } from '@apollo/client';
import { createAddToMeConnectionUpdater } from '#apollo/utils/cacheUpdaters';
import { meCacheId } from '#apollo/utils/meCacheId';

// Cache updater utilities for homes
// The connection write identifies the row by `__typename`.
export const addToHomesCache = createAddToMeConnectionUpdater<{
  __typename: 'Home';
  id: string;
}>('homesConnection', 'Home');

/**
 * Whether the server's homes list (`me.homesConnection`) is cached: `modify`
 * visits only a stored field.
 */
export function holdsHomesList(cache: ApolloCache): boolean {
  const id = meCacheId(cache);
  if (!id) return false;
  let held = false;
  cache.modify({
    id,
    fields: {
      homesConnection: (existing: unknown) => {
        held = true;
        return existing;
      },
    },
  });
  return held;
}
