import { act } from '@testing-library/react-native';
import { makeCache } from '#apollo/cache';
import { REPLICA_SCOPES } from '#apollo/feed/feedRegistry';
import { ROW_MUTATORS } from '#apollo/pendingWrites/localWriteRegistry';
import { MembershipRole } from '#graphql/generated/schemaTypes';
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
  renderHookWithApollo,
  seedFragment,
} from '#/test-utils/apolloMockProvider';
import { useCurrentHome } from '#features/pantry/hooks/useCurrentHome';
import { UseDefaultHomeId_UserFragmentDoc } from '../../hooks/useDefaultHomeId.generated';
import { useHomeQuery } from '../../hooks/useHomeQuery';
import { rowDefaultPantryId, rowPantryCheck } from '../useRowHomes';

/**
 * With `localReplica` on, the homes read answers from the replica in the shape
 * `GetHomes` answers: the default is the account's, the viewer's membership
 * the one with their id, and the pantries the ones held.
 */

const home = (id: string, name: string, createdAt: string) => ({
  table: 'home',
  row: { __typename: 'Home', id, version: 1, name, createdAt },
});

const member = (
  id: string,
  homeId: string,
  userId: string,
  role: MembershipRole,
) => ({
  table: 'home_membership',
  row: {
    __typename: 'Membership',
    id,
    version: 1,
    homeId,
    userId,
    role,
    canManageHome: role === MembershipRole.Owner,
    canViewPantry: true,
    canEditPantry: true,
    canAddItems: true,
    canRemoveItems: true,
    canInviteOthers: role === MembershipRole.Owner,
  },
});

const pantry = (
  id: string,
  homeId: string,
  name: string,
  isDefault = false,
) => ({
  table: 'pantry',
  row: { __typename: 'Pantry', id, version: 1, homeId, name, isDefault },
});

/** The feed's read of the reach: these scopes, each read in full. */
const reachRead = (kind: string, ids: readonly string[]) => {
  heldReplica()?.transaction(tx => {
    writeReach(tx, kind, ids);
    for (const id of ids) writePosition(tx, kind, id, 'c1', 0);
  });
};

/** A cache whose signed-in account names `defaultHomeId` its default. */
const accountCache = (defaultHomeId: string | null) => {
  const cache = makeCache();
  seedFragment(cache, {
    fragment: UseDefaultHomeId_UserFragmentDoc,
    data: { __typename: 'User', id: 'user-1', defaultHomeId },
  });
  return cache;
};

beforeEach(() => {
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
      home('home-1', 'Flat', '2026-01-01T00:00:00.000Z'),
      home('home-2', 'Cabin', '2026-02-01T00:00:00.000Z'),
      member('m-1', 'home-1', 'user-1', MembershipRole.Owner),
      member('m-2', 'home-1', 'user-2', MembershipRole.Member),
      member('m-3', 'home-2', 'user-1', MembershipRole.Member),
      pantry('p-1', 'home-1', 'Kitchen', true),
      pantry('p-2', 'home-1', 'Garage'),
      pantry('p-3', 'home-2', 'Shed'),
    ],
  });
});

afterEach(() => {
  resetSessionScopedStores();
  endReplicaProcess();
  useStore.setState({ user: null, isOnline: true, apiReachable: true });
});

it('answers nothing until every home the person reaches is held', () => {
  const { result } = renderHookWithApollo(() => useHomeQuery(), {
    operationMocks: [],
    cache: accountCache('home-2'),
  });
  expect(result.current.hasResult).toBe(false);
  expect(result.current.loading).toBe(true);

  act(() => reachRead('HOME', ['home-1', 'home-2']));

  expect(result.current.homes.map(each => each.name)).toEqual([
    'Flat',
    'Cabin',
  ]);
  expect(result.current.loading).toBe(false);
});

it("derives each home's default from the account, and the viewer's membership by id", () => {
  reachRead('HOME', ['home-1', 'home-2']);

  const { result } = renderHookWithApollo(() => useHomeQuery(), {
    operationMocks: [],
    cache: accountCache('home-2'),
  });

  expect(result.current.remoteDefaultHomeId).toBe('home-2');
  const [flat, cabin] = result.current.homes;
  expect(flat?.isDefault).toBe(false);
  expect(cabin?.isDefault).toBe(true);
  expect(flat?.myMembership).toMatchObject({
    id: 'm-1',
    role: MembershipRole.Owner,
    canManageHome: true,
  });
  expect(cabin?.myMembership).toMatchObject({ id: 'm-3' });
  expect(result.current.stats).toEqual({
    totalHomes: 2,
    totalMembers: 3,
    totalPantries: 3,
  });
});

it('counts a home’s pantries only once every pantry reached is held', () => {
  reachRead('HOME', ['home-1', 'home-2']);
  const { result } = renderHookWithApollo(() => useHomeQuery(), {
    operationMocks: [],
    cache: accountCache(null),
  });
  const pantriesOf = () => result.current.homes[0]?.pantriesConnection;
  expect(pantriesOf()?.edges.map(edge => edge.node.name)).toEqual([
    'Garage',
    'Kitchen',
  ]);
  expect(pantriesOf()?.totalCount).toBeNull();

  act(() => reachRead('PANTRY', ['p-1', 'p-2', 'p-3']));

  expect(pantriesOf()?.totalCount).toBe(2);
  expect(result.current.stats.totalPantries).toBe(3);
});

it('reads the selected home from the replica', () => {
  reachRead('HOME', ['home-1', 'home-2']);
  useStore.setState({
    selectedHomeId: 'home-2',
    isHomeSelectionReady: true,
  });

  const { result } = renderHookWithApollo(() => useCurrentHome(), {
    operationMocks: [],
    cache: accountCache('home-2'),
  });

  expect(result.current.currentHome?.name).toBe('Cabin');
  expect(result.current.homeCount).toBe(2);
});

it("reads a home's default pantry, and judges a pantry's home only once it can", () => {
  const store = heldReplica();
  if (!store) throw new Error('The replica did not open');

  expect(rowDefaultPantryId(store, 'home-1')).toBe('p-1');
  expect(rowDefaultPantryId(store, 'home-9')).toBeNull();
  expect(rowPantryCheck(store, 'home-1', 'p-2')).toBe('valid');
  expect(rowPantryCheck(store, 'home-2', 'p-2')).toBe('invalid');
  expect(rowPantryCheck(store, 'home-1', 'p-9')).toBe('unknown');

  reachRead('PANTRY', ['p-1', 'p-2', 'p-3']);
  expect(rowPantryCheck(store, 'home-1', 'p-9')).toBe('invalid');
});
