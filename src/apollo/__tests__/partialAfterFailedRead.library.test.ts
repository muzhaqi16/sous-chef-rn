/**
 * Under `returnPartialData: false`, a read that fails while a local write's
 * optimistic layer lands is never handed the cache's partial row. 4.3.0 hands it
 * over as `dataState: 'partial'` (apollographql/apollo-client#13406), which a
 * screen reads as complete, so `@apollo/client` stays at 4.2.12 until this passes
 * on a newer version (docs/development.md § Pinned dependencies).
 */
import {
  ApolloClient,
  ApolloLink,
  Observable,
  gql,
  type TypedDocumentNode,
} from '@apollo/client';
import { makeCache } from '#apollo/cache';
import { APOLLO_DEFAULT_OPTIONS } from '#apollo/defaultOptions';
import { seedQuery } from '#/test-utils/apolloMockProvider';

interface ProbePantry {
  __typename: 'ProbePantry';
  id: string;
  name: string;
}

const ROW: TypedDocumentNode<{ probePantry: ProbePantry | null }> = gql`
  query PartialRaceRow {
    probePantry(id: "1") {
      id
      name
    }
  }
`;

const FULL: TypedDocumentNode<{
  probePantry: (ProbePantry & { stats: { total: number } }) | null;
}> = gql`
  query PartialRaceFull {
    probePantry(id: "1") {
      id
      name
      stats {
        total
      }
    }
  }
`;

const pantry = (name: string): ProbePantry => ({
  __typename: 'ProbePantry',
  id: '1',
  name,
});

it('keeps a failed read empty when a local write lands while it is out', async () => {
  // The read fails as an offline miss does: once the layer is on, never before.
  const read: { layered: boolean; fail?: () => void } = { layered: false };
  const link = new ApolloLink(
    () =>
      new Observable(observer => {
        const fail = () => observer.error(new Error('offline'));
        if (read.layered) fail();
        else read.fail = fail;
      }),
  );
  const cache = makeCache();
  seedQuery(cache, { query: ROW, data: { probePantry: pantry('Kitchen') } });
  const client = new ApolloClient({
    cache,
    link,
    defaultOptions: APOLLO_DEFAULT_OPTIONS,
  });

  const states: string[] = [];
  let errored = false;
  const full = client.watchQuery({ query: FULL }).subscribe(result => {
    states.push(result.dataState);
    if (result.error) errored = true;
  });
  // Subscribed second, so Apollo re-reads it after the failed read: once it
  // shows the layer, the failed read's re-read has run.
  const { promise: rowShowsLayer, resolve } = Promise.withResolvers<void>();
  const row = client
    .watchQuery({
      query: ROW,
      fetchPolicy: 'cache-only',
      nextFetchPolicy: 'cache-only',
    })
    .subscribe(result => {
      if (result.data?.probePantry?.name === 'Pantry') resolve();
    });

  cache.recordOptimisticTransaction(layer => {
    seedQuery(layer, { query: ROW, data: { probePantry: pantry('Pantry') } });
  }, 'local-write');
  read.layered = true;
  read.fail?.();
  await rowShowsLayer;
  full.unsubscribe();
  row.unsubscribe();

  expect(errored).toBe(true);
  expect(states).not.toContain('partial');
});
