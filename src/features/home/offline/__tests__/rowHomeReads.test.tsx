import { makeCache } from '#apollo/cache';
import { REPLICA_SCOPES } from '#apollo/feed/feedRegistry';
import { ROW_MUTATORS } from '#apollo/pendingWrites/localWriteRegistry';
import { useStorageLocationManagement } from '#features/catalog/hooks/useStorageLocationManagement';
import {
  InviteStatus,
  MembershipRole,
  MembershipStatus,
  RestrictionSeverity,
  StorageType,
} from '#graphql/generated/schemaTypes';
import {
  endReplicaProcess,
  openReplica,
  writePosition,
  writeReach,
} from '#replica/localReplica';
import { heldReplica, heldReplicaWrites } from '#replica/heldReplica';
import { useStore } from '#store';
import { resetSessionScopedStores } from '#store/sessionScopedStores';
import {
  recordMock,
  renderHookWithApollo,
} from '#/test-utils/apolloMockProvider';
import { drainTimers } from '#/test-utils/drainTimers';
import { useHomeCard } from '../../components/useHomeCard';
import { useHomeMemberCard } from '../../components/useHomeMemberCard';
import { useHomeDietaryNeedsRead } from '../../hooks/useHomeDietaryNeedsRead';
import { HomeInviteSurfaceDocument } from '../../components/useHomeInviteSurface.generated';
import { useHomeDetailRead } from '../../screens/useHomeDetailRead';

/**
 * With `localReplica` on, one home's readers answer from its rows: the card,
 * the detail, a member, its locations and its dietary needs. Its invites and
 * join code are the online read's, and offline nobody calls them "none".
 */

const HOME = 'home-1';

const member = (id: string, userId: string, role: MembershipRole) => ({
  table: 'home_membership',
  row: {
    __typename: 'Membership',
    id,
    version: 1,
    homeId: HOME,
    userId,
    role,
    status: MembershipStatus.Active,
    displayName: null,
    canManageHome: role === MembershipRole.Owner,
    canViewPantry: true,
    canEditPantry: true,
    canAddItems: true,
    canRemoveItems: true,
    canInviteOthers: role === MembershipRole.Owner,
    sharesDietaryNeeds: true,
    user: {
      __typename: 'User',
      id: userId,
      displayName: userId === 'user-1' ? 'Tani' : 'Sam',
      profile: null,
    },
  },
});

const location = (id: string, name: string, parent: string | null = null) => ({
  table: 'storage_location',
  row: {
    __typename: 'StorageLocation',
    id,
    version: 1,
    homeId: HOME,
    name,
    type: StorageType.Refrigerator,
    sortOrder: 0,
    isDefault: false,
    parentLocation: parent
      ? { __typename: 'StorageLocation', id: parent, version: 1 }
      : null,
  },
});

const stack = (id: string, storageLocationId: string) => ({
  table: 'pantry_item',
  row: {
    __typename: 'PantryItem',
    id,
    version: 1,
    pantryId: 'pantry-1',
    storageLocation: {
      __typename: 'StorageLocation',
      id: storageLocationId,
      version: 1,
    },
  },
});

/** The online read of the home's invites and join code. */
const inviteSurface = () =>
  recordMock(HomeInviteSurfaceDocument, {
    data: {
      home: {
        __typename: 'Home',
        id: HOME,
        version: 1,
        allowJoinCode: true,
        joinCode: 'ABC123',
        joinLink: null,
        invitesConnection: {
          __typename: 'HomeInviteConnection',
          totalCount: 1,
          edges: [
            {
              __typename: 'HomeInviteEdge',
              node: {
                __typename: 'HomeInvite',
                id: 'inv-1',
                version: 1,
                status: InviteStatus.Pending,
                email: 'guest@souschef.dev',
                recipientName: 'Guest',
              },
            },
          ],
        },
      },
    },
  });

beforeEach(() => {
  jest.useFakeTimers();
  useStore.setState({
    user: {
      id: 'user-1',
      email: 'test@souschef.dev',
      emailVerified: true,
      onBoarded: true,
    },
  });
  openReplica(REPLICA_SCOPES, ROW_MUTATORS);
  heldReplicaWrites()?.applyServer({
    rows: [
      {
        table: 'home',
        row: {
          __typename: 'Home',
          id: HOME,
          version: 1,
          name: 'Flat',
          dietaryNeeds: [
            {
              __typename: 'MemberDietaryNeeds',
              membership: {
                __typename: 'Membership',
                id: 'm-2',
                version: 1,
                userId: 'user-2',
                role: MembershipRole.Member,
                displayName: 'Sam',
              },
              restrictions: [
                {
                  __typename: 'SharedDietaryRestriction',
                  id: 'r-1',
                  diet: null,
                  intolerance: null,
                  healthGoal: null,
                  item: {
                    __typename: 'Item',
                    id: 'item-peanut',
                    version: 1,
                    name: 'Peanuts',
                  },
                  severity: RestrictionSeverity.Allergy,
                },
              ],
            },
          ],
        },
      },
      member('m-1', 'user-1', MembershipRole.Owner),
      member('m-2', 'user-2', MembershipRole.Member),
      location('loc-1', 'Fridge'),
      location('loc-2', 'Door', 'loc-1'),
      stack('s-1', 'loc-1'),
      stack('s-2', 'loc-1'),
      {
        table: 'pantry',
        row: {
          __typename: 'Pantry',
          id: 'pantry-1',
          version: 1,
          homeId: HOME,
          name: 'Kitchen',
          isDefault: true,
        },
      },
    ],
  });
  heldReplica()?.transaction(tx => {
    writeReach(tx, 'HOME', [HOME]);
    writePosition(tx, 'HOME', HOME, 'c1', 0);
  });
});

afterEach(() => {
  resetSessionScopedStores();
  endReplicaProcess();
  useStore.setState({ user: null, isOnline: true, apiReachable: true });
  jest.useRealTimers();
});

it("shows a home's card from its rows, and its invites once read online", async () => {
  const surface = inviteSurface();
  const { result } = renderHookWithApollo(() => useHomeCard(HOME), {
    operationMocks: [surface.mock],
    cache: makeCache(),
  });

  expect(result.current.home?.name).toBe('Flat');
  expect(result.current.home?.membersConnection.totalCount).toBe(2);
  expect(result.current.home?.pantriesConnection.totalCount).toBe(1);
  expect(result.current.home?.invitesConnection.edges).toEqual([]);

  await drainTimers();

  expect(
    result.current.home?.invitesConnection.edges.map(edge => edge.node.id),
  ).toEqual(['inv-1']);
});

it("reads a home's detail with the viewer's membership, and its join code once read online", async () => {
  const surface = inviteSurface();
  const { result } = renderHookWithApollo(() => useHomeDetailRead(HOME), {
    operationMocks: [surface.mock],
    cache: makeCache(),
  });

  expect(result.current.home?.myMembership).toMatchObject({
    id: 'm-1',
    role: MembershipRole.Owner,
  });
  expect(result.current.inviteSurfaceHeld).toBe(false);
  expect(result.current.home?.allowJoinCode).toBe(false);

  await drainTimers();

  expect(result.current.inviteSurfaceHeld).toBe(true);
  expect(result.current.home?.allowJoinCode).toBe(true);
  expect(result.current.home?.joinCode).toBe('ABC123');
  expect(result.current.homeState).toBe('ready');
});

it('reads a home the reach leaves out as not found', () => {
  const { result } = renderHookWithApollo(() => useHomeDetailRead('home-9'), {
    operationMocks: [],
    cache: makeCache(),
  });

  expect(result.current.home).toBeNull();
  expect(result.current.homeState).toBe('empty');
});

it("reads a member's card by id from the row, with no email", () => {
  const { result } = renderHookWithApollo(() => useHomeMemberCard('m-2'), {
    operationMocks: [],
  });

  expect(result.current.complete).toBe(true);
  expect(result.current.data).toMatchObject({
    id: 'm-2',
    role: MembershipRole.Member,
    user: { id: 'user-2', displayName: 'Sam' },
  });
});

it("lists a home's locations, counting the stacks held in each", () => {
  const { result } = renderHookWithApollo(
    () => useStorageLocationManagement(HOME),
    { operationMocks: [] },
  );

  expect(
    result.current.locations.map(
      ({ id, currentItemCount, parentLocation }) => ({
        id,
        currentItemCount,
        parent: parentLocation?.name ?? null,
      }),
    ),
  ).toEqual([
    { id: 'loc-2', currentItemCount: 0, parent: 'Fridge' },
    { id: 'loc-1', currentItemCount: 2, parent: null },
  ]);
  expect(result.current.state).toBe('ready');
});

it("reads a home's dietary needs from its row", () => {
  const { result } = renderHookWithApollo(() => useHomeDietaryNeedsRead(HOME), {
    operationMocks: [],
  });

  expect(result.current.needs).toEqual([
    expect.objectContaining({
      membership: expect.objectContaining({ id: 'm-2' }),
    }),
  ]);
});

it('answers no dietary needs for a home the reach leaves out', () => {
  const { result } = renderHookWithApollo(
    () => useHomeDietaryNeedsRead('home-9'),
    { operationMocks: [] },
  );

  expect(result.current.needs).toEqual([]);
  expect(result.current.loading).toBe(false);
});
