/**
 * Under `returnPartialData: false`, a read that fails while another answer
 * lands is never handed the cache's partial row, which a screen would read as
 * complete. From 4.3.0 an optimistic layer landing does hand it over
 * (apollographql/apollo-client#13406); no write here makes one.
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

it('keeps a failed read empty when an answer lands while it is out', async () => {
  // The read fails as an offline miss does: once the answer is in, never before.
  const read: { landed: boolean; fail?: () => void } = { landed: false };
  const link = new ApolloLink(
    () =>
      new Observable(observer => {
        const fail = () => observer.error(new Error('offline'));
        if (read.landed) fail();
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
  // shows the answer, the failed read's re-read has run.
  const { promise: rowShowsAnswer, resolve } = Promise.withResolvers<void>();
  const row = client
    .watchQuery({
      query: ROW,
      fetchPolicy: 'cache-only',
      nextFetchPolicy: 'cache-only',
    })
    .subscribe(result => {
      if (result.data?.probePantry?.name === 'Pantry') resolve();
    });

  seedQuery(cache, { query: ROW, data: { probePantry: pantry('Pantry') } });
  read.landed = true;
  read.fail?.();
  await rowShowsAnswer;
  full.unsubscribe();
  row.unsubscribe();

  expect(errored).toBe(true);
  expect(states).not.toContain('partial');
});
