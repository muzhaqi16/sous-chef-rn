/** The homes the person is in, in the app's terms. */
import type { MembershipRole } from '#graphql/generated/schemaTypes';
import { useStore } from '#store';
import { holdHomes } from '../fixtures/homeRows';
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

/**
 * A home the signed-in person (`anAccount({ id: 'user-1' })`) is in, its
 * owner unless `role` says otherwise, held whole and selected; the selection
 * goes after the test.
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
    useStore.setState({ selectedHomeId: id, isHomeSelectionReady: true });
  },
});

afterEach(() => {
  if (!before) return;
  useStore.setState(before);
  before = null;
});
