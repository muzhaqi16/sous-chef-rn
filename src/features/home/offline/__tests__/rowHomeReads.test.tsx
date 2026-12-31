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
import { operationLog } from '#/test-utils/operationLog';
import { HOME_DEFAULTS } from '#entities/home/homeRows.generated';
import { useHomeCard } from '#features/home/hooks/useHomeCard';
import { useHomeDietaryNeedsRead } from '../../hooks/useHomeDietaryNeedsRead';
import { HomeInviteSurfaceDocument } from '#features/home/hooks/useHomeInviteSurface.generated';
import { useHomeDetailRead } from '#features/home/hooks/useHomeDetailRead';

/**
 * With the replica open, one home's readers answer from its rows: the card,
 * the detail, its locations and its dietary needs. Its invites and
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
    isSharingDietaryNeeds: true,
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

const stack = (id: string, storageLocationId: string, held = 1) => ({
  table: 'pantry_item',
  row: {
    __typename: 'PantryItem',
    id,
    version: 1,
    pantryId: 'pantry-1',
    heldQuantity: { __typename: 'Quantity', value: held, unitId: 'unit-pc' },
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
        isJoinLinkEnabled: true,
        joinCode: 'ABC123',
        joinLink: null,
        invitesConnection: {
          __typename: 'HomeInviteConnection',
          totalCount: 2,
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
                expiresAt: '2126-01-01T00:00:00.000Z',
              },
            },
            {
              __typename: 'HomeInviteEdge',
              node: {
                __typename: 'HomeInvite',
                id: 'inv-2',
                version: 1,
                status: InviteStatus.Pending,
                email: 'late@souschef.dev',
                recipientName: null,
                expiresAt: '2026-01-01T00:00:00.000Z',
              },
            },
          ],
        },
      },
    },
  });

beforeEach(() => {
  useStore.setState({
    user: {
      id: 'user-1',
      email: 'test@souschef.dev',
      isEmailVerified: true,
      isOnboarded: true,
    },
  });
  openReplica(REPLICA_SCOPES, ROW_MUTATORS);
  heldReplicaWrites()?.applyServer({
    rows: [
      {
        table: 'home',
        row: {
          ...HOME_DEFAULTS.fields,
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
      stack('s-3', 'loc-1', 0),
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
});

it("shows a home's card from its rows, and its invites once read online", async () => {
  const surface = inviteSurface();
  const log = operationLog();
  const { result } = renderHookWithApollo(() => useHomeCard(HOME), {
    operationMocks: [surface.mock],
    links: [log.link],
    cache: makeCache(),
  });

  expect(result.current).toMatchObject({
    name: 'Flat',
    memberCount: 2,
    pantryCount: 1,
    invites: [],
  });

  await log.landed(HomeInviteSurfaceDocument);

  // One past its last day reads as expired, though nobody has answered it.
  expect(result.current?.invites).toMatchObject([
    { id: 'inv-1', status: 'PENDING' },
    { id: 'inv-2', status: 'EXPIRED' },
  ]);
});

it("reads a home's detail with the viewer's membership, and its join code once read online", async () => {
  const surface = inviteSurface();
  const log = operationLog();
  const { result } = renderHookWithApollo(() => useHomeDetailRead(HOME), {
    operationMocks: [surface.mock],
    links: [log.link],
    cache: makeCache(),
  });

  expect(result.current.home?.myMembership).toMatchObject({
    id: 'm-1',
    role: MembershipRole.Owner,
  });
  expect(result.current.inviteSurfaceHeld).toBe(false);
  expect(result.current.home?.isJoinLinkEnabled).toBe(false);

  await log.landed(HomeInviteSurfaceDocument);

  expect(result.current.inviteSurfaceHeld).toBe(true);
  expect(result.current.home?.isJoinLinkEnabled).toBe(true);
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

it("lists a home's locations, counting the stacks held in each and those that ran out", () => {
  const { result } = renderHookWithApollo(
    () => useStorageLocationManagement(HOME),
    { operationMocks: [] },
  );

  expect(
    result.current.locations.map(
      ({ id, itemCount, runOutCount, parentName }) => ({
        id,
        itemCount,
        runOutCount,
        parentName,
      }),
    ),
  ).toEqual([
    { id: 'loc-2', itemCount: 0, runOutCount: 0, parentName: 'Fridge' },
    { id: 'loc-1', itemCount: 2, runOutCount: 1, parentName: null },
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
