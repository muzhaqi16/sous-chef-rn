// Its own module, not an export from `client.ts`: that file imports the whole
// link chain and the cache persistence, and a constant should not pull them
// into every test that wants it.

import type { ApolloClient } from '@apollo/client';

/**
 * Exported so a test client is built with the SAME behaviour as production. A
 * client constructed without these runs without `errorPolicy: 'all'`, so a
 * failing operation THROWS there while it resolves with `{ data, error }` in
 * the app.
 */
export const APOLLO_DEFAULT_OPTIONS = {
  query: {
    // Cache first, so a one-shot read works offline unless the caller says it
    // needs fresh data; the `satisfies` below holds it.
    fetchPolicy: 'cache-first',
    errorPolicy: 'all', // Return both data and errors for observability
  },
  mutate: {
    errorPolicy: 'all', // Mutations need full error info for handling
  },
  watchQuery: {
    // cache-and-network: Fetch from cache immediately, then update from network
    // Provides instant UI while ensuring data freshness
    fetchPolicy: 'cache-and-network',
    // After first fetch, use cache-first to reduce network calls
    nextFetchPolicy: 'cache-first',
    // One failed field keeps the rest of its answer. A refresh that fails
    // outright would drop the shown data: `heldFieldLink` answers it instead.
    errorPolicy: 'all',
    // Stated, not defaulted: an incomplete cache read yields NO data (not a
    // partial object) and goes to the network, which is why every writer
    // writes the full shape its reader selects. Flipping this to `true` is an
    // architectural change, not a tweak.
    returnPartialData: false,
  },
} satisfies ApolloClient.DefaultOptions.Input & {
  query: { fetchPolicy: 'cache-first'; errorPolicy: 'all' };
};
