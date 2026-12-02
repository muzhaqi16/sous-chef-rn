import { GraphQLError } from 'graphql';
import type { MockDataFor } from '#/test-utils/apolloMockProvider';
import {
  recordMock,
  renderHookWithApollo,
  type MockedResponse,
} from '#/test-utils/apolloMockProvider';
import { drained, drainTimers } from '#/test-utils/drainTimers';
import { GetHomesDocument } from '#operations/home/home.generated';
import { Telemetry } from '#services/telemetry';
import { MembershipRole } from '#graphql/generated/schemaTypes';
import { useHomeQuery } from '../useHomeQuery';

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

beforeEach(() => {
  jest.clearAllMocks();
});

type HomeFixture = {
  id: string;
  name?: string;
  isDefault?: boolean;
  version?: number;
  pantriesTotalCount?: number;
  membersTotalCount?: number;
  pantries?: Array<{ id: string; name?: string; isDefault?: boolean }>;
};

type HomeNode = NonNullable<
  NonNullable<
    NonNullable<MockDataFor<typeof GetHomesDocument>['me']>['homesConnection']
  >['edges']
>[number]['node'];

function homeNode(h: HomeFixture): HomeNode {
  return {
    __typename: 'Home',
    id: h.id,
    name: h.name ?? `Home ${h.id}`,
    isDefault: h.isDefault ?? false,
    version: h.version ?? 1,
    myMembership: {
      __typename: 'Membership',
      id: `mm-${h.id}`,
      role: MembershipRole.Owner,
      canManageHome: true,
      canViewPantry: true,
      canEditPantry: true,
      canAddItems: true,
      canRemoveItems: true,
      canInviteOthers: true,
    },
    pantriesConnection: {
      __typename: 'PantryConnection',
      totalCount: h.pantriesTotalCount ?? h.pantries?.length ?? 0,
      edges: (h.pantries ?? []).map(p => ({
        __typename: 'PantryEdge',
        node: {
          __typename: 'Pantry',
          id: p.id,
          name: p.name ?? `Pantry ${p.id}`,
          isDefault: p.isDefault ?? false,
        },
      })),
    },
    membersConnection: {
      __typename: 'MembershipConnection',
      totalCount: h.membersTotalCount ?? 0,
      edges: [],
    },
    invitesConnection: {
      __typename: 'HomeInviteConnection',
      totalCount: 0,
      edges: [],
    },
  };
}

function homesMock(homes: HomeFixture[] | null): MockedResponse {
  const data: MockDataFor<typeof GetHomesDocument> = {
    me: homes
      ? {
          __typename: 'User',
          id: 'user-1',
          homesConnection: {
            __typename: 'HomeConnection',
            edges: homes.map((h, i) => ({
              __typename: 'HomeEdge',
              cursor: `c${i}`,
              node: homeNode(h),
            })),
            pageInfo: {
              __typename: 'PageInfo',
              hasNextPage: false,
              endCursor: null,
            },
            totalCount: homes.length,
          },
        }
      : null,
  };
  return recordMock(GetHomesDocument, {
    data,
  }).mock;
}

function errorMock(message: string): MockedResponse {
  return recordMock(GetHomesDocument, {
    error: new Error(message),
  }).mock;
}

describe('useHomeQuery', () => {
  it('returns empty state when no data', async () => {
    const { result } = renderHookWithApollo(() => useHomeQuery(), {
      operationMocks: [homesMock(null)],
    });
    await drainTimers();
    expect(result.current.loading).toBe(false);
    expect(result.current.homes).toEqual([]);
    expect(result.current.remoteDefaultHomeId).toBeNull();
  });

  it('has a result once an empty home list has resolved', async () => {
    const { result } = renderHookWithApollo(() => useHomeQuery(), {
      operationMocks: [homesMock([])],
    });
    expect(result.current.hasResult).toBe(false);

    // A response carrying zero homes is still a response — the screen must
    // settle to its empty list rather than an error.
    await drainTimers();
    expect(result.current.loading).toBe(false);
    expect(result.current.homes).toEqual([]);
    expect(result.current.hasResult).toBe(true);
  });

  it('returns homes from query data', async () => {
    const homes: HomeFixture[] = [
      { id: 'home-1', isDefault: true },
      { id: 'home-2', isDefault: false },
    ];
    const { result } = renderHookWithApollo(() => useHomeQuery(), {
      operationMocks: [homesMock(homes)],
    });
    await drainTimers();
    expect(result.current.homes).toHaveLength(2);
  });

  it('derives remoteDefaultHomeId from isDefault field', async () => {
    const homes: HomeFixture[] = [
      { id: 'home-1', isDefault: false },
      { id: 'home-2', isDefault: true },
    ];
    const { result } = renderHookWithApollo(() => useHomeQuery(), {
      operationMocks: [homesMock(homes)],
    });
    await drainTimers();
    expect(result.current.remoteDefaultHomeId).toBe('home-2');
  });

  it('returns null remoteDefaultHomeId when no home is default', async () => {
    const homes: HomeFixture[] = [{ id: 'home-1', isDefault: false }];
    const { result } = renderHookWithApollo(() => useHomeQuery(), {
      operationMocks: [homesMock(homes)],
    });
    await drainTimers();
    expect(result.current.homes).toHaveLength(1);
    expect(result.current.remoteDefaultHomeId).toBeNull();
  });

  it('computes stats correctly', async () => {
    const homes: HomeFixture[] = [
      {
        id: 'home-1',
        isDefault: true,
        pantriesTotalCount: 2,
        membersTotalCount: 1,
      },
      {
        id: 'home-2',
        isDefault: false,
        pantriesTotalCount: 1,
        membersTotalCount: 2,
      },
    ];
    const { result } = renderHookWithApollo(() => useHomeQuery(), {
      operationMocks: [homesMock(homes)],
    });
    await drainTimers();
    expect(result.current.stats.totalHomes).toBe(2);
    expect(result.current.stats.totalMembers).toBe(3);
    expect(result.current.stats.totalPantries).toBe(3);
  });

  it('reports loading false after settle', async () => {
    const { result } = renderHookWithApollo(() => useHomeQuery(), {
      operationMocks: [homesMock(null)],
    });
    await drainTimers();
    expect(result.current.loading).toBe(false);
  });

  it('has no result when the first read fails', async () => {
    const { result } = renderHookWithApollo(() => useHomeQuery(), {
      operationMocks: [errorMock('Query failed')],
    });
    await drainTimers();
    expect(result.current.loading).toBe(false);
    expect(result.current.homes).toEqual([]);
    expect(result.current.hasResult).toBe(false);
  });

  // One home the server cannot resolve nulls the whole answer up to `me`:
  // `data` comes back defined with no homes, which must read as a failure,
  // never as 0 homes.
  it('has no result when the server answers with errors and no homes', async () => {
    const { mock } = recordMock(GetHomesDocument, { data: { me: null } });
    const { result } = renderHookWithApollo(() => useHomeQuery(), {
      operationMocks: [
        {
          ...mock,
          result: {
            data: null,
            errors: [
              new GraphQLError("Home with ID 'h-gone' not found", {
                path: [
                  'me',
                  'homesConnection',
                  'edges',
                  0,
                  'node',
                  'membersConnection',
                ],
                extensions: { code: 'NOT_FOUND' },
              }),
            ],
          },
        },
      ],
    });
    await drainTimers();

    expect(result.current.loading).toBe(false);
    expect(result.current.homes).toEqual([]);
    expect(result.current.hasResult).toBe(false);
  });

  it('logs a read that fails, and keeps the homes it held', async () => {
    const { result } = renderHookWithApollo(() => useHomeQuery(), {
      operationMocks: [
        { ...homesMock([{ id: 'home-1' }]), maxUsageCount: 1 },
        errorMock('network down'),
      ],
    });

    await drainTimers();
    expect(result.current.homes).toHaveLength(1);
    expect(Telemetry.error).not.toHaveBeenCalled();

    await drained(() => result.current.refetch());
    expect(Telemetry.error).toHaveBeenCalledWith(
      'Apollo query error: GetHomes',
      expect.objectContaining({ error_message: 'network down' }),
    );
    expect(result.current.homes).toHaveLength(1);
    expect(result.current.hasResult).toBe(true);
  });

  it('provides a refetch function', async () => {
    const { result } = renderHookWithApollo(() => useHomeQuery(), {
      operationMocks: [homesMock(null), homesMock(null)],
    });
    await drainTimers();
    expect(result.current.loading).toBe(false);
    expect(typeof result.current.refetch).toBe('function');
    await drained(() => result.current.refetch());
  });

  it('counts members as 0 when home has no members', async () => {
    const homes: HomeFixture[] = [
      { id: 'home-1', isDefault: false, membersTotalCount: 0 },
    ];
    const { result } = renderHookWithApollo(() => useHomeQuery(), {
      operationMocks: [homesMock(homes)],
    });
    await drainTimers();
    expect(result.current.stats.totalMembers).toBe(0);
  });
});
