/** The homes the person is in, in the app's terms. */
import {
  SyncScopeKind,
  type MembershipRole,
} from '#graphql/generated/schemaTypes';
import { heldReplica } from '#replica/heldReplica';
import { reachOf } from '#replica/localReplica';
import { useStore } from '#store';
import { holdHomes } from '../fixtures/homeRows';
import { holdScopes } from '../listRowSeed';
import type { Seed } from './seed';

/** Someone else in the home. */
export interface HomeMemberSeed {
  userId: string;
  name: string | null;
  /** A member by default. */
  role?: MembershipRole;
}

export interface HomeSeed {
  id: string;
  name?: string;
  /** The signed-in person's role in it; its owner by default. */
  role?: MembershipRole;
  /** Its pantries, the first its default. */
  pantries?: readonly string[];
  /** The others in it. */
  members?: readonly HomeMemberSeed[];
}

type StoreState = ReturnType<typeof useStore.getState>;

let before: Pick<StoreState, 'selectedHomeId' | 'isHomeSelectionReady'> | null =
  null;

const reached = (kind: string): readonly string[] => {
  const store = heldReplica();
  return [...((store && reachOf(store, kind)) ?? [])];
};

/**
 * A home the signed-in person (`anAccount({ id: 'user-1' })`) is in, its
 * owner unless `role` says otherwise, held whole beside any other a test
 * seeds, and selected (the last one landed); the selection goes after the test.
 */
export const aHome = ({
  id,
  name = 'Home',
  role,
  pantries = [],
  members = [],
}: HomeSeed): Seed => ({
  land() {
    const { selectedHomeId, isHomeSelectionReady } = useStore.getState();
    before ??= { selectedHomeId, isHomeSelectionReady };
    const homes = new Set([...reached(SyncScopeKind.Home), id]);
    const homePantries = new Set([
      ...reached(SyncScopeKind.Pantry),
      ...pantries,
    ]);
    holdHomes([
      {
        id,
        name,
        role,
        pantries,
        members: members.map(member => ({
          id: `member-${id}-${member.userId}`,
          userId: member.userId,
          displayName: member.name,
          role: member.role,
        })),
      },
    ]);
    // `holdHomes` states the whole reach; the homes seeded before stay in it.
    holdScopes(SyncScopeKind.Home, [...homes]);
    holdScopes(SyncScopeKind.Pantry, [...homePantries]);
    useStore.setState({ selectedHomeId: id, isHomeSelectionReady: true });
  },
});

afterEach(() => {
  if (!before) return;
  useStore.setState(before);
  before = null;
});
