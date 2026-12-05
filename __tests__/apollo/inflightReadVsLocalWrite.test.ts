import { ApolloClient, ApolloLink, Observable } from '@apollo/client';
import { makeCache } from '#apollo/cache';
import { APOLLO_DEFAULT_OPTIONS } from '#apollo/defaultOptions';
import { operationNameOf } from '#apollo/utils/documentOperation';
import {
  recordMock,
  seedQuery,
  testMockLink,
  type MockDataFor,
} from '#/test-utils/apolloMockProvider';
import { drainTimers } from '#/test-utils/drainTimers';
import { HomeInviteSurfaceDocument } from '#features/home/components/useHomeInviteSurface.generated';
import { UpdateHomeDocument } from '#operations/home/home.generated';

/**
 * With no link of ours: what a `cache-and-network`
 * watcher shows while its read is in flight, and what that read's late answer
 * does to a newer write. `localWritePrecedenceLink` rests on it.
 */

type Surface = MockDataFor<typeof HomeInviteSurfaceDocument>;

const JOIN = {
  joinCode: 'JOIN-1',
  joinLink: { __typename: 'ShareLink', universal: 'https://example.com/j/1' },
} as const;

/** A home's invite surface as the server reads it, its join link open or not. */
const surface = (allowJoinCode: boolean): Surface => ({
  home: {
    __typename: 'Home',
    id: 'home-1',
    version: 1,
    allowJoinCode,
    ...JOIN,
    invitesConnection: {
      __typename: 'HomeInviteConnection',
      edges: [],
      totalCount: 0,
      pageInfo: { __typename: 'PageInfo', hasNextPage: false, endCursor: null },
    },
  },
});

const VARIABLES = { homeId: 'home-1' };

type Read = { home?: { allowJoinCode?: boolean | null } | null } | null;
const joinOpenIn = (read: Read | undefined) =>
  read?.home?.allowJoinCode ?? undefined;

/** The surface open from the cache, its refresh held, with the link closed. */
function openWithRefreshHeld(extraLinks: ApolloLink[] = []) {
  const refresh = recordMock(HomeInviteSurfaceDocument, {
    data: surface(false),
    held: true,
  });
  const opening = recordMock(UpdateHomeDocument, {
    data: {
      updateHome: {
        __typename: 'UpdateHomePayload',
        home: {
          __typename: 'Home',
          id: 'home-1',
          version: 1,
          allowJoinCode: true,
          ...JOIN,
          name: 'Our place',
          description: null,
          isPublic: false,
          maxMembers: null,
          currency: 'USD',
          timezone: 'America/New_York',
          createdAt: '2026-10-01T10:00:00.000Z',
          updatedAt: '2026-10-01T10:00:00.000Z',
        },
      },
    },
  });
  const cache = makeCache();
  const seed = (data: Surface) =>
    seedQuery(cache, {
      query: HomeInviteSurfaceDocument,
      variables: VARIABLES,
      data,
    });
  seed(surface(false));
  const client = new ApolloClient({
    cache,
    link: ApolloLink.from([
      ...extraLinks,
      testMockLink([refresh.mock, opening.mock]),
    ]),
    defaultOptions: APOLLO_DEFAULT_OPTIONS,
  });
  const delivered: Array<boolean | undefined> = [];
  const watcher = client.watchQuery({
    query: HomeInviteSurfaceDocument,
    variables: VARIABLES,
    fetchPolicy: 'cache-and-network',
  });
  const subscription = watcher.subscribe(result => {
    delivered.push(joinOpenIn(result.data));
  });
  return {
    cache,
    client,
    refresh,
    delivered,
    cached: () =>
      joinOpenIn(
        cache.readQuery({
          query: HomeInviteSurfaceDocument,
          variables: VARIABLES,
          optimistic: true,
        }),
      ),
    openLocally: () => seed(surface(true)),
    close: () => subscription.unsubscribe(),
  };
}

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

describe('a read in flight against a newer local write (Apollo 4.2.12)', () => {
  it('hides the write and the server’s answer to it, then overwrites both', async () => {
    const screen = openWithRefreshHeld();
    await drainTimers();
    expect(screen.refresh.fired).toHaveLength(1);
    expect(screen.delivered).toEqual([false]);

    screen.openLocally();
    await drainTimers();
    // The cache holds the write; the watcher delivers nothing while its read is out.
    expect(screen.cached()).toBe(true);
    expect(screen.delivered).toEqual([false]);

    const opened = screen.client.mutate({
      mutation: UpdateHomeDocument,
      variables: {
        input: { id: 'home-1', allowJoinCode: true, version: 1 },
      },
    });
    await drainTimers();
    await opened;
    // The server's answer to the write is not delivered either.
    expect(screen.cached()).toBe(true);
    expect(screen.delivered).toEqual([false]);

    screen.refresh.release();
    await drainTimers();
    // The late answer, from before the write, is written last.
    expect(screen.cached()).toBe(false);
    expect(screen.delivered).toEqual([false, false]);
    screen.close();
  });

  it('delivers at once when the read in flight is answered from the cache, and drops its late answer', async () => {
    const answers: Array<() => void> = [];
    const answerFromCache = new ApolloLink((operation, forward) => {
      if (
        operation.operationName !== operationNameOf(HomeInviteSurfaceDocument)
      ) {
        return forward(operation);
      }
      return new Observable(observer => {
        let answered = false;
        const network = forward(operation).subscribe({
          next: value => {
            if (!answered) observer.next(value);
          },
          error: (error: unknown) => {
            if (!answered) observer.error(error);
          },
          complete: () => {
            if (!answered) observer.complete();
          },
        });
        answers.push(() => {
          const { result } = screen.cache.diff<Record<string, unknown>>({
            query: operation.query,
            variables: operation.variables,
            returnPartialData: false,
            optimistic: false,
          });
          // Emitted while the subscriber is open: closing the network first
          // closes it, and the watcher never hears the answer.
          answered = true;
          observer.next({ data: result });
          observer.complete();
        });
        return () => network.unsubscribe();
      });
    });
    const screen = openWithRefreshHeld([answerFromCache]);
    await drainTimers();
    expect(screen.refresh.fired).toHaveLength(1);
    screen.openLocally();
    await drainTimers();
    expect(screen.delivered).toEqual([false]);

    answers[0]?.();
    await drainTimers();
    expect(screen.delivered).toEqual([false, true]);

    screen.refresh.release();
    await drainTimers();
    expect(screen.cached()).toBe(true);
    expect(screen.delivered).toEqual([false, true]);
    screen.close();
  });
});
