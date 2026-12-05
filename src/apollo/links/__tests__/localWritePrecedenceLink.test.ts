import { ApolloClient, ApolloLink, Observable, gql } from '@apollo/client';
import type { DocumentNode } from 'graphql';
import { makeCache } from '#apollo/cache';
import { APOLLO_DEFAULT_OPTIONS } from '#apollo/defaultOptions';
import {
  recordMock,
  seedQuery,
  testMockLink,
  type MockDataFor,
} from '#/test-utils/apolloMockProvider';
import { operationLog } from '#/test-utils/operationLog';
import { operationNameOf } from '#apollo/utils/documentOperation';
import { cacheShows, withDeadline } from '#/test-utils/cacheWaits';
import { ErrorCode, ErrorDisposition } from '#graphql/generated/schemaTypes';
import { HomeInviteSurfaceDocument } from '#features/home/components/useHomeInviteSurface.generated';
import { UpdateHomeDocument } from '#operations/home/home.generated';
import type { EntityFieldsInputs } from '#replica/entityFieldsMutator';
import { pendingWritesOf } from '#apollo/pendingWrites/pendingWrites';
import { readFenceOf } from '#apollo/pendingWrites/readFence';
import { settleMutation } from '#apollo/utils/settleMutation';
import { createAnswerOrderingLink } from '../answerOrderingLink';
import { createLocalWritePrecedenceLink } from '../localWritePrecedenceLink';

type Surface = MockDataFor<typeof HomeInviteSurfaceDocument>;

const JOIN = {
  joinCode: 'JOIN-1',
  joinLink: { __typename: 'ShareLink', universal: 'https://example.com/j/1' },
} as const;

/** A home's invite surface as the server reads it, its join link open or not. */
const surface = (
  allowJoinCode: boolean,
  id = 'home-1',
  version = 1,
): Surface => ({
  home: {
    __typename: 'Home',
    id,
    version,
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

const closed = surface(false);
const opened = surface(true);
const otherHome = surface(true, 'home-2');

/** One task: Apollo tells its watchers of a cache write a task after it. */
const nextTask = () =>
  new Promise<void>(resolve => {
    setImmediate(resolve);
  });

type Read = { home?: { allowJoinCode?: boolean | null } | null } | null;
const joinOpenIn = (read: Read | undefined) =>
  read?.home?.allowJoinCode ?? undefined;

type OpenAnswer = MockDataFor<typeof UpdateHomeDocument>;
/** The server's answer to opening the link: the home, numbered one newer. */
const openAnswer = (allowJoinCode = true): OpenAnswer => ({
  updateHome: {
    __typename: 'UpdateHomePayload',
    home: {
      __typename: 'Home',
      id: 'home-1',
      version: 2,
      allowJoinCode,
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
});

const seed = (cache: ReturnType<typeof makeCache>, data: Surface) =>
  seedQuery(cache, {
    query: HomeInviteSurfaceDocument,
    variables: { homeId: data.home?.id ?? 'home-1' },
    data,
  });

const readSurface = (cache: ReturnType<typeof makeCache>, homeId: string) =>
  cache.readQuery({
    query: HomeInviteSurfaceDocument,
    variables: { homeId },
    optimistic: true,
  }) ?? undefined;

/**
 * A home's invite surface open from the cache, its refresh held with
 * `refreshed`, behind this link. A `cache-first` home has no cached surface,
 * for the fallback.
 */
function open({
  refreshed = closed,
  initial = closed,
  answer = openAnswer(),
  answerHeld = false,
  rereads = [] as Surface[],
  homeId = 'home-1',
  watchNow = true,
  refreshError = undefined as Error | undefined,
} = {}) {
  const refresh = recordMock(HomeInviteSurfaceDocument, {
    ...(refreshError ? { error: refreshError } : { data: refreshed }),
    held: true,
    maxUsageCount: 1,
  });
  const reasks = rereads.map(data =>
    recordMock(HomeInviteSurfaceDocument, { data, maxUsageCount: 1 }),
  );
  const openMock = recordMock(UpdateHomeDocument, {
    data: answer,
    held: answerHeld,
  });
  const cache = makeCache();
  seed(cache, initial);
  const log = operationLog();
  /** Each operation the link passes on, as the rest of the chain sees it. */
  const forwarded: Array<{ name: string | undefined }> = [];
  const client = new ApolloClient({
    cache,
    link: ApolloLink.from([
      new ApolloLink((operation, forward) => {
        if (
          operation.operationName !== operationNameOf(HomeInviteSurfaceDocument)
        ) {
          return forward(operation);
        }
        return new Observable(observer => {
          const subscription = forward(operation).subscribe({
            next: value => observer.next(value),
            error: error => observer.error(error),
            complete: () => {
              completed += 1;
              observer.complete();
            },
          });
          return () => subscription.unsubscribe();
        });
      }),
      createLocalWritePrecedenceLink(),
      // As the app's chain has it: a late read never replaces the newer row.
      createAnswerOrderingLink(),
      new ApolloLink((operation, forward) => {
        forwarded.push({ name: operation.operationName });
        return forward(operation);
      }),
      log.link,
      testMockLink([refresh.mock, ...reasks.map(r => r.mock), openMock.mock]),
    ]),
    defaultOptions: APOLLO_DEFAULT_OPTIONS,
  });
  const delivered: Array<boolean | undefined> = [];
  const failures: unknown[] = [];
  let completed = 0;
  const onDelivery = new Set<() => void>();
  let subscription: { unsubscribe: () => void } | undefined;
  const watch = () => {
    subscription = client
      .watchQuery({
        query: HomeInviteSurfaceDocument,
        variables: { homeId },
        fetchPolicy: 'cache-and-network',
      })
      .subscribe({
        next: result => {
          delivered.push(joinOpenIn(result.data));
          onDelivery.forEach(check => check());
        },
        error: error => failures.push(error),
      });
  };
  if (watchNow) watch();
  return {
    watch,
    log,
    cache,
    refresh,
    reasks,
    openMock,
    forwarded,
    delivered,
    failures,
    completed: () => completed,
    cached: (home = 'home-1') => readSurface(cache, home),
    /** Resolves once the watcher's latest delivery shows joining as `allowed`. */
    delivers: (allowed: boolean) =>
      withDeadline(
        done => {
          const check = () => {
            if (delivered.at(-1) === allowed) done();
          };
          onDelivery.add(check);
          check();
          return () => onDelivery.delete(check);
        },
        () => `the watcher last delivered ${String(delivered.at(-1))}`,
      ),
    /**
     * Resolves once the surface `home` holds satisfies `ok`, then a task more
     * for its watcher. A refused write's layer gives way only when layers rebuild.
     */
    settlesTo: async (
      ok: (read: Read | undefined) => boolean,
      home = 'home-1',
    ) => {
      await cacheShows(
        cache,
        { query: HomeInviteSurfaceDocument, variables: { homeId: home } },
        () => readSurface(cache, home),
        ok,
      );
      await nextTask();
    },
    /** Opening the join link as `useUpdateHomeFields` sends it. */
    openLink: () => {
      const inputs: EntityFieldsInputs = {
        entity: { __typename: 'Home', id: 'home-1' },
        fields: { allowJoinCode: true },
      };
      return pendingWritesOf(cache).send(
        UpdateHomeDocument,
        { input: { id: 'home-1', allowJoinCode: true, version: 1 } },
        write =>
          settleMutation(
            () => client.mutate({ mutation: UpdateHomeDocument, ...write }),
            {
              document: UpdateHomeDocument,
              fallback: 'Refused',
              present: 'none',
            },
          ),
        inputs,
      );
    },
    close: () => subscription?.unsubscribe(),
  };
}

const openWithRefreshInFlight = async (
  options?: Parameters<typeof open>[0],
) => {
  const surfaceRead = open(options);
  await surfaceRead.log.requested(HomeInviteSurfaceDocument);
  expect(surfaceRead.refresh.fired).toHaveLength(1);
  return surfaceRead;
};

describe('localWritePrecedenceLink', () => {
  it('shows an opened link at once while the refresh is in flight', async () => {
    const screen = await openWithRefreshInFlight({ answerHeld: true });

    const sent = screen.openLink();
    await screen.log.requested(UpdateHomeDocument);
    await nextTask();

    expect(screen.delivered.at(-1)).toBe(true);
    expect(screen.completed()).toBe(1);
    expect(readFenceOf(screen.cache).isClear).toBe(false);
    screen.openMock.release();
    await sent;
    screen.refresh.release();
    await screen.log.answered(HomeInviteSurfaceDocument);
    expect(readFenceOf(screen.cache).isClear).toBe(true);
    screen.close();
  });

  it('keeps the opened link when the refresh answers after the write’s answer', async () => {
    const screen = await openWithRefreshInFlight();
    const sent = screen.openLink();
    // The refresh is still in flight when the write is answered.
    await screen.log.answered(UpdateHomeDocument);
    expect(screen.openMock.fired).toHaveLength(1);

    const written = jest.spyOn(screen.cache, 'writeQuery');
    screen.refresh.release();
    await screen.log.answered(HomeInviteSurfaceDocument);
    await sent;

    // The late read lands, with the newer row laid over it.
    expect(written).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          home: expect.objectContaining({ version: 2, allowJoinCode: true }),
        }),
      }),
    );
    expect(joinOpenIn(screen.cached())).toBe(true);
    expect(screen.delivered.at(-1)).toBe(true);
    screen.close();
  });

  it('keeps the opened link when the refresh answers before the write’s answer', async () => {
    const screen = await openWithRefreshInFlight({ answerHeld: true });
    const sent = screen.openLink();
    await screen.log.requested(UpdateHomeDocument);

    screen.refresh.release();
    await screen.log.answered(HomeInviteSurfaceDocument);
    await nextTask();
    expect(screen.delivered.at(-1)).toBe(true);

    screen.openMock.release();
    await sent;
    expect(joinOpenIn(screen.cached())).toBe(true);
    expect(screen.delivered.at(-1)).toBe(true);
    screen.close();
  });

  it('ends on the server’s state when the write is refused and undone', async () => {
    const screen = await openWithRefreshInFlight({
      answer: {
        updateHome: {
          __typename: 'ValidationError',
          code: ErrorCode.ValidationFailed,
          disposition: ErrorDisposition.Fail,
          message: 'The join link is closed',
          issues: [{ path: 'allowJoinCode' }],
        },
      },
    });
    await screen.openLink();

    screen.refresh.release();
    await screen.log.answered(HomeInviteSurfaceDocument);
    await screen.settlesTo(read => joinOpenIn(read) === false);

    await screen.delivers(false);
    screen.close();
  });

  it('leaves a read alone when the write did not change its data', async () => {
    const screen = await openWithRefreshInFlight({
      initial: opened,
      refreshed: opened,
    });

    await screen.openLink();
    await nextTask();
    expect(screen.completed()).toBe(0);

    screen.refresh.release();
    await screen.log.answered(HomeInviteSurfaceDocument);

    expect(screen.completed()).toBe(1);
    await screen.settlesTo(read => joinOpenIn(read) === true);
    screen.close();
  });

  it('keeps showing a write the queue holds, and its late read never replaces it', async () => {
    const screen = await openWithRefreshInFlight({
      answer: { updateHome: null },
    });
    await screen.openLink();

    screen.refresh.release();
    await screen.log.answered(HomeInviteSurfaceDocument);
    await nextTask();

    expect(joinOpenIn(screen.cached())).toBe(true);
    expect(screen.delivered.at(-1)).toBe(true);
    screen.close();
  });

  it('leaves a read that starts after the write alone', async () => {
    // Another member closes the link again once the write is answered.
    const screen = open({
      watchNow: false,
      refreshed: surface(false, 'home-1', 3),
    });
    await screen.openLink();
    // The screen opens after the write was sent, so its refresh is not caught.
    screen.watch();
    await screen.log.requested(HomeInviteSurfaceDocument);
    expect(screen.refresh.fired).toHaveLength(1);
    expect(screen.completed()).toBe(0);

    screen.refresh.release();
    await screen.log.answered(HomeInviteSurfaceDocument);
    expect(screen.completed()).toBe(1);
    await screen.settlesTo(read => joinOpenIn(read) === false);

    // Not caught: its answer is delivered as usual.
    await screen.delivers(false);
    screen.close();
  });

  it('sends nothing more for a write with no read loading', async () => {
    const screen = open({
      watchNow: false,
      rereads: [opened],
    });
    await screen.openLink();

    expect(joinOpenIn(screen.cached())).toBe(true);
    expect(screen.forwarded.map(op => op.name)).toEqual(['UpdateHome']);
  });

  it('lets a read the cache cannot answer land as the server sends it, sent once', async () => {
    const screen = await openWithRefreshInFlight({
      homeId: 'home-2',
      refreshed: otherHome,
      rereads: [otherHome],
    });
    await screen.openLink();
    await nextTask();
    expect(screen.completed()).toBe(0);

    screen.refresh.release();
    await screen.log.answered(HomeInviteSurfaceDocument);
    await nextTask();
    expect(screen.completed()).toBe(1);

    expect(screen.reasks[0]?.fired).toHaveLength(0);
    expect(screen.cached('home-2')?.home?.id).toBe('home-2');
    screen.close();
  });

  it('releases the fence when a caught read fails after its early answer', async () => {
    const screen = await openWithRefreshInFlight({
      refreshError: new Error('refresh failed'),
    });
    await screen.openLink();
    await nextTask();
    expect(screen.completed()).toBe(1);
    expect(readFenceOf(screen.cache).isClear).toBe(false);

    screen.refresh.release();
    await screen.log.answered(HomeInviteSurfaceDocument);

    expect(readFenceOf(screen.cache).isClear).toBe(true);
    expect(screen.failures).toEqual([]);
    screen.close();
  });

  it('releases the fence when a read closes before answering', async () => {
    const screen = await openWithRefreshInFlight();
    expect(readFenceOf(screen.cache).isClear).toBe(false);

    screen.close();

    expect(readFenceOf(screen.cache).isClear).toBe(true);
    expect(screen.completed()).toBe(0);
  });

  it('lets a page loading during a write land as the server sends it', async () => {
    const page = recordMock(HomeInviteSurfaceDocument, {
      data: {
        home: {
          __typename: 'Home',
          id: 'home-1',
          version: 1,
          allowJoinCode: false,
          joinCode: 'SERVER-CODE',
          joinLink: JOIN.joinLink,
          invitesConnection: surface(false).home?.invitesConnection,
        },
      },
      held: true,
      maxUsageCount: 1,
    });
    const openMock = recordMock(UpdateHomeDocument, { data: openAnswer() });
    const cache = makeCache();
    seed(cache, closed);
    const log = operationLog();
    const client = new ApolloClient({
      cache,
      link: ApolloLink.from([
        createLocalWritePrecedenceLink(),
        log.link,
        testMockLink([page.mock, openMock.mock]),
      ]),
      defaultOptions: APOLLO_DEFAULT_OPTIONS,
    });
    let served: string | null | undefined;
    // As `fetchPage` sends one: its own no-cache request, marked.
    const loading = client
      .query({
        query: HomeInviteSurfaceDocument,
        variables: { homeId: 'home-1' },
        fetchPolicy: 'no-cache',
        context: { page: true, oneShot: true },
      })
      .then(({ data }) => {
        served = data?.home?.joinCode;
      });
    await log.requested(HomeInviteSurfaceDocument);
    expect(page.fired).toHaveLength(1);

    seed(cache, opened);
    await client.mutate({
      mutation: UpdateHomeDocument,
      variables: {
        input: { id: 'home-1', allowJoinCode: true, version: 1 },
      },
      context: { localFirst: true },
    });
    page.release();
    await loading;
    expect(readFenceOf(cache).isClear).toBe(false);
    await readFenceOf(cache).passed();
    expect(readFenceOf(cache).isClear).toBe(true);

    // The server's page, not what the cache had merged.
    expect(served).toBe('SERVER-CODE');
    expect(joinOpenIn(readSurface(cache, 'home-1'))).toBe(true);
  });

  it('gives a one-shot read the server’s answer, whatever a write changes', async () => {
    const read = recordMock(HomeInviteSurfaceDocument, {
      data: {
        home: {
          __typename: 'Home',
          id: 'home-1',
          version: 1,
          allowJoinCode: false,
          joinCode: 'SERVER-CODE',
          joinLink: JOIN.joinLink,
          invitesConnection: surface(false).home?.invitesConnection,
        },
      },
      held: true,
      maxUsageCount: 1,
    });
    const openMock = recordMock(UpdateHomeDocument, { data: openAnswer() });
    const cache = makeCache();
    seed(cache, closed);
    const log = operationLog();
    const client = new ApolloClient({
      cache,
      link: ApolloLink.from([
        createLocalWritePrecedenceLink(),
        log.link,
        testMockLink([read.mock, openMock.mock]),
      ]),
      defaultOptions: APOLLO_DEFAULT_OPTIONS,
    });
    let answer: string | null | undefined;
    // No `context`: the client's default marks every `client.query`.
    const asking = client
      .query({
        query: HomeInviteSurfaceDocument,
        variables: { homeId: 'home-1' },
        fetchPolicy: 'network-only',
      })
      .then(({ data }) => {
        answer = data?.home?.joinCode;
      });
    await log.requested(HomeInviteSurfaceDocument);
    expect(read.fired).toHaveLength(1);

    seed(cache, opened);
    await client.mutate({
      mutation: UpdateHomeDocument,
      variables: {
        input: { id: 'home-1', allowJoinCode: true, version: 1 },
      },
      context: { localFirst: true },
    });
    expect(answer).toBeUndefined();

    read.release();
    await asking;

    expect(answer).toBe('SERVER-CODE');
  });

  it('passes a deferred read through untouched', async () => {
    const answer = { data: { me: { __typename: 'User', id: 'u1' } } };
    const deferred = gql`
      query DeferredMe {
        me {
          id
          ... @defer {
            email
          }
        }
      }
    `;

    const { forwarded, results } = await passThrough(deferred, answer);

    expect(forwarded).toEqual(['DeferredMe']);
    expect(results).toEqual([answer]);
  });

  it('passes a subscription through untouched', async () => {
    const answer = { data: { ping: 'pong' } };
    const ping = gql`
      subscription Ping {
        ping
      }
    `;

    const { forwarded, results } = await passThrough(ping, answer);

    expect(forwarded).toEqual(['Ping']);
    expect(results).toEqual([answer]);
  });
});

/** Runs one operation through the link alone, answered once by `answer`. */
async function passThrough(query: DocumentNode, answer: ApolloLink.Result) {
  const forwarded: string[] = [];
  const terminal = new ApolloLink(operation => {
    forwarded.push(operation.operationName ?? '');
    return new Observable(observer => {
      observer.next(answer);
      observer.complete();
    });
  });
  const results: unknown[] = [];
  await new Promise<void>((resolve, reject) => {
    ApolloLink.execute(
      ApolloLink.from([createLocalWritePrecedenceLink(), terminal]),
      { query },
      {
        client: new ApolloClient({
          cache: makeCache(),
          link: terminal,
          defaultOptions: APOLLO_DEFAULT_OPTIONS,
        }),
      },
    ).subscribe({
      next: value => results.push(value),
      error: reject,
      complete: resolve,
    });
  });
  return { forwarded, results };
}
