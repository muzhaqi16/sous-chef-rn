import { useApolloClient, useQuery } from '@apollo/client/react';
import type { MockDataFor, MockFor } from '#/test-utils/apolloMockProvider';
import {
  recordMock,
  renderHookWithApollo,
  seedCache,
} from '#/test-utils/apolloMockProvider';
import { drained, drainTimers } from '#/test-utils/drainTimers';
import {
  GetHomesDocument,
  JoinHomeByCodeDocument,
} from '#operations/home/home.generated';
import { useJoinHomeByCode } from '../useJoinHomeByCode';
import { feedEngine } from '#apollo/feed/feedEngine';
import { REPLICA_SCOPES } from '#apollo/feed/feedRegistry';
import { ROW_MUTATORS } from '#apollo/pendingWrites/localWriteRegistry';
import { endReplicaProcess, openReplica } from '#replica/localReplica';
import { resetSessionScopedStores } from '#store/sessionScopedStores';
import { ErrorCode } from '#graphql/generated/schemaTypes';
import { t } from '#i18n';

type HomesData = MockDataFor<typeof GetHomesDocument>;
type HomeEdgeData = NonNullable<
  NonNullable<
    NonNullable<NonNullable<HomesData['me']>['homesConnection']>['edges']
  >[number]
>;

const homeEdge = (id: string): HomeEdgeData => ({
  __typename: 'HomeEdge',
  cursor: id,
  node: { __typename: 'Home', id, name: `Home ${id}` },
});

const homesMock = (ids: string[]): MockFor<typeof GetHomesDocument> => ({
  request: { query: GetHomesDocument, variables: () => true },
  result: {
    data: {
      me: {
        __typename: 'User',
        id: 'user-1',
        homesConnection: {
          __typename: 'HomeConnection',
          edges: ids.map(homeEdge),
        },
      },
    },
  },
});

/** The rest of the node is completed from the SDL. */
type JoinedHome = { __typename: 'Home'; id: string; name: string } | null;

const joinMock = (
  home: JoinedHome = null,
  landingListId: string | null = null,
) =>
  recordMock(JoinHomeByCodeDocument, {
    data: {
      joinHomeByCode: {
        __typename: 'JoinHomeByCodePayload',
        membership: {
          __typename: 'Membership',
          id: 'member-2',
          homeId: 'home-2',
        },
        home,
        landingShoppingList: landingListId
          ? { __typename: 'ShoppingList', id: landingListId }
          : null,
      },
    },
  });

const failingHomesMock = (): MockFor<typeof GetHomesDocument> => ({
  request: { query: GetHomesDocument, variables: () => true },
  error: new Error('network down'),
});

const cachedHomeIds = (cache: ReturnType<typeof seedCache>) =>
  cache
    .readQuery({ query: GetHomesDocument })
    ?.me?.homesConnection.edges.map(edge => edge.node.id);

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

describe('useJoinHomeByCode', () => {
  // The join's own answer carries the home, so no second read can fail it.
  it('puts the joined home in the list from its own answer, with the list read failing', async () => {
    const join = joinMock({ __typename: 'Home', id: 'home-2', name: 'Shared' });
    const cache = seedCache([]);
    const { result } = renderHookWithApollo(
      () => ({
        client: useApolloClient(),
        join: useJoinHomeByCode({ code: '', skip: true }),
      }),
      {
        cache,
        operationMocks: [homesMock(['home-1']), join.mock, failingHomesMock()],
      },
    );
    await drained(() =>
      result.current.client.query({ query: GetHomesDocument }),
    );

    let outcome: Awaited<
      ReturnType<typeof result.current.join.joinHome>
    > | null = null;
    outcome = await drained(() => result.current.join.joinHome('ABCD'));

    expect(outcome).toEqual({
      joined: true,
      homeId: 'home-2',
      homeKnown: true,
      landingListId: null,
    });
    expect(cachedHomeIds(cache)).toEqual(['home-1', 'home-2']);
  });

  it('reports the home unknown when the answer has none and the list read fails', async () => {
    const join = joinMock();
    const { result } = renderHookWithApollo(
      () => useJoinHomeByCode({ code: '', skip: true }),
      {
        cache: seedCache([]),
        operationMocks: [join.mock, failingHomesMock()],
      },
    );

    let outcome: Awaited<ReturnType<typeof result.current.joinHome>> | null =
      null;
    outcome = await drained(() => result.current.joinHome('ABCD'));

    expect(outcome).toEqual({
      joined: true,
      homeId: 'home-2',
      homeKnown: false,
      landingListId: null,
    });
  });

  // Without a home in the answer, the list is read before the caller selects.
  it('has the joined home in the homes list when it reports joined', async () => {
    const join = joinMock();
    const cache = seedCache([]);
    const { result } = renderHookWithApollo(
      () => {
        const homes = useQuery(GetHomesDocument);
        return {
          homeIds: homes.data?.me?.homesConnection.edges.map(
            edge => edge.node.id,
          ),
          join: useJoinHomeByCode({ code: '', skip: true }),
        };
      },
      {
        cache,
        operationMocks: [
          homesMock(['home-1']),
          join.mock,
          homesMock(['home-1', 'home-2']),
        ],
      },
    );
    await drainTimers();
    expect(result.current.homeIds).toEqual(['home-1']);

    let cachedWhenJoined: string[] | undefined;
    await drained(async () => {
      const outcome = await result.current.join.joinHome('ABCD');
      expect(outcome).toEqual({
        joined: true,
        homeId: 'home-2',
        homeKnown: true,
        landingListId: null,
      });
      cachedWhenJoined = cache
        .readQuery({ query: GetHomesDocument })
        ?.me?.homesConnection.edges.map(edge => edge.node.id);
    });

    expect(cachedWhenJoined).toEqual(['home-1', 'home-2']);
  });
  // Nothing watches the homes list while the join screen is on top, and a
  // refetch re-runs only watched queries.
  it('loads the joined home into the cached list when no screen watches it', async () => {
    const join = joinMock();
    const cache = seedCache([]);
    const { result } = renderHookWithApollo(
      () => ({
        client: useApolloClient(),
        join: useJoinHomeByCode({ code: '', skip: true }),
      }),
      {
        cache,
        operationMocks: [
          homesMock(['home-1']),
          join.mock,
          homesMock(['home-1', 'home-2']),
        ],
      },
    );
    // Cached by a one-off read, so no observer is left watching it.
    await drained(() =>
      result.current.client.query({ query: GetHomesDocument }),
    );

    await drained(() => result.current.join.joinHome('ABCD'));

    expect(cachedHomeIds(cache)).toEqual(['home-1', 'home-2']);
  });
});

// A code never undoes a removal: the person is told why, in the app's words,
// and where to turn.
it('sends the list a join link names, and answers the one the server opens', async () => {
  const join = joinMock(
    { __typename: 'Home', id: 'home-2', name: 'Home 2' },
    'list-7',
  );
  const { result } = renderHookWithApollo(
    () => useJoinHomeByCode({ code: '', skip: true }),
    { cache: seedCache([]), operationMocks: [join.mock] },
  );

  const outcome = await drained(() =>
    result.current.joinHome('ABCD', 'list-7'),
  );

  expect(join.fired).toEqual([
    { input: { joinCode: 'ABCD', landingShoppingListId: 'list-7' } },
  ]);
  expect(outcome).toMatchObject({ joined: true, landingListId: 'list-7' });
});

it('tells a removed member to ask for an invite back', async () => {
  const refused = recordMock(JoinHomeByCodeDocument, {
    data: {
      joinHomeByCode: {
        __typename: 'ForbiddenError',
        code: ErrorCode.HomeMembershipRemoved,
        message: 'You cannot rejoin this home',
      },
    },
  });
  const { result } = renderHookWithApollo(
    () => useJoinHomeByCode({ code: '', skip: true }),
    { operationMocks: [refused.mock] },
  );

  let outcome: Awaited<ReturnType<typeof result.current.joinHome>> | undefined;
  outcome = await drained(() => result.current.joinHome('ABC123'));

  expect(outcome).toEqual({
    joined: false,
    body: t('errors.codes.homeMembershipRemoved'),
  });
});

describe('with the replica open', () => {
  afterEach(() => {
    resetSessionScopedStores();
    endReplicaProcess();
    jest.restoreAllMocks();
  });

  // The feed brings the joined home's rows; a read of the list would land
  // only in Apollo's cache, which the replica's screens do not read.
  it('asks the feed for a joined home the answer did not carry, not the network', async () => {
    openReplica(REPLICA_SCOPES, ROW_MUTATORS);
    const catchUp = jest.spyOn(feedEngine, 'catchUp');
    const join = joinMock();
    const { result } = renderHookWithApollo(
      () => useJoinHomeByCode({ code: '', skip: true }),
      { cache: seedCache([]), operationMocks: [join.mock] },
    );

    const outcome = await drained(() => result.current.joinHome('ABCD'));

    expect(outcome).toEqual({
      joined: true,
      homeId: 'home-2',
      homeKnown: true,
      landingListId: null,
    });
    expect(catchUp).toHaveBeenCalled();
  });
});
