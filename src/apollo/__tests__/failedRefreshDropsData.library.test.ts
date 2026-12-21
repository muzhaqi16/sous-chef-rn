/**
 * What a failed refresh leaves a watched query showing. Under this app's
 * `errorPolicy: 'all'` Apollo takes away the data the cache still holds; under
 * `'none'` it keeps it. So `createHeldFieldLink` answers a failed read with the
 * held copy, and the error beside it.
 */
import {
  ApolloClient,
  ApolloLink,
  Observable,
  gql,
  type ErrorPolicy,
  type TypedDocumentNode,
} from '@apollo/client';
import { makeCache } from '#apollo/cache';
import { APOLLO_DEFAULT_OPTIONS } from '#apollo/defaultOptions';
import { seedQuery } from '#/test-utils/apolloMockProvider';

interface ProbeUsage {
  probeUsage: { __typename: 'ProbeUsage'; id: string; used: number } | null;
}

const USAGE: TypedDocumentNode<ProbeUsage> = gql`
  query FailedRefreshUsage {
    probeUsage {
      id
      used
    }
  }
`;

const HELD: ProbeUsage = {
  probeUsage: { __typename: 'ProbeUsage', id: 'usage-1', used: 3 },
};

// Each a moment later, as a network fails: a link failing at once would have
// Apollo hand over the held data and the failure as one result.
const noAnswer = () =>
  new Observable<ApolloLink.Result>(observer => {
    queueMicrotask(() => observer.error(new Error('offline')));
  });

const nullAnswer = () =>
  new Observable<ApolloLink.Result>(observer => {
    queueMicrotask(() => {
      observer.next({ data: null, errors: [{ message: 'Server fault' }] });
      observer.complete();
    });
  });

/** The held data on screen, then what is there once asking again has failed. */
async function afterFailing(
  errorPolicy: ErrorPolicy,
  fails: () => Observable<ApolloLink.Result>,
  asked: 'refresh' | 'refetch',
) {
  const cache = makeCache();
  seedQuery(cache, { query: USAGE, data: HELD });
  const client = new ApolloClient({
    cache,
    link: new ApolloLink(fails),
    defaultOptions: APOLLO_DEFAULT_OPTIONS,
  });
  const query = client.watchQuery({
    query: USAGE,
    errorPolicy,
    fetchPolicy: asked === 'refresh' ? 'cache-and-network' : 'cache-first',
  });
  const shown: unknown[] = [];
  const { promise: failed, resolve } = Promise.withResolvers<void>();
  const watching = query.subscribe(({ data, error }) => {
    shown.push(data ?? null);
    if (error) resolve();
  });
  // A failed `refetch` rejects under 'none' and resolves under 'all'.
  if (asked === 'refetch') await query.refetch().catch(() => null);
  await failed;
  watching.unsubscribe();
  return { first: shown[0], last: shown.at(-1) };
}

describe.each([
  ['a refresh that gets no answer', 'refresh', noAnswer],
  ['a refresh answered with an error and no data', 'refresh', nullAnswer],
  ['a refetch that gets no answer', 'refetch', noAnswer],
  ['a refetch answered with an error and no data', 'refetch', nullAnswer],
] as const)('%s', (_failure, asked, fails) => {
  it("takes the data off the screen under errorPolicy 'all'", async () => {
    expect(await afterFailing('all', fails, asked)).toEqual({
      first: HELD,
      last: null,
    });
  });

  it("keeps the data on the screen under errorPolicy 'none'", async () => {
    expect(await afterFailing('none', fails, asked)).toEqual({
      first: HELD,
      last: HELD,
    });
  });
});
