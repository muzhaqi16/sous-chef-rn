/**
 * Homes as the replica holds them: the home, the viewer's membership in it and
 * its pantries, read in full by the feed. A suite using them opens the replica
 * (`holdListsInReplica`, or `openReplicaForSeeds`).
 */
import {
  MembershipRole,
  MembershipStatus,
  SyncScopeKind,
} from '#graphql/generated/schemaTypes';
import { heldReplicaWrites } from '#replica/heldReplica';
import { holdScopes } from '../listRowSeed';

export interface HeldHome {
  id: string;
  name: string;
  /** The viewer's role; an owner by default. */
  role?: MembershipRole;
  /** The home's pantries, the first its default. */
  pantries?: readonly string[];
  /** The viewer's membership id; `member-<home id>` by default. */
  membershipId?: string;
  /** The home's other members, as their rows hold them. */
  members?: readonly HeldMember[];
  /** Pantry rights other than the role's, and whether the viewer shares their diet. */
  rights?: Partial<
    Record<
      | 'canEditPantry'
      | 'canAddItems'
      | 'canRemoveItems'
      | 'canInviteOthers'
      | 'sharesDietaryNeeds',
      boolean
    >
  >;
}

export interface HeldMember {
  id: string;
  userId: string;
  displayName: string | null;
  role?: MembershipRole;
}

const VIEWER = 'user-1';

const memberRow = (
  homeId: string,
  { id, userId, displayName, role = MembershipRole.Member }: HeldMember,
) => ({
  table: 'home_membership',
  row: {
    __typename: 'Membership',
    id,
    version: 1,
    homeId,
    userId,
    user: { __typename: 'User', id: userId, displayName },
    displayName,
    status: MembershipStatus.Active,
    role,
    canManageHome: role === MembershipRole.Owner,
    canViewPantry: true,
    canEditPantry: true,
    canAddItems: true,
    canRemoveItems: true,
    canInviteOthers: false,
    sharesDietaryNeeds: true,
  },
});

/** The feed has read every home the viewer reaches, `homes`, in full. */
export function holdHomes(homes: readonly HeldHome[], viewer = VIEWER): void {
  heldReplicaWrites()?.applyServer({
    rows: homes.flatMap(
      ({
        id,
        name,
        role = MembershipRole.Owner,
        pantries = [],
        rights,
        membershipId = `member-${id}`,
        members = [],
      }) => {
        const owner = role === MembershipRole.Owner;
        // A guest holds only the pantry rights granted to it, none by default.
        const grants = role !== MembershipRole.Guest;
        return [
          {
            table: 'home',
            row: { __typename: 'Home', id, version: 1, name, dietaryNeeds: [] },
          },
          {
            table: 'home_membership',
            row: {
              __typename: 'Membership',
              id: membershipId,
              version: 1,
              homeId: id,
              userId: viewer,
              user: { __typename: 'User', id: viewer, displayName: null },
              displayName: null,
              status: MembershipStatus.Active,
              role,
              canManageHome: owner,
              canViewPantry: true,
              canEditPantry: grants,
              canAddItems: grants,
              canRemoveItems: grants,
              canInviteOthers: owner,
              sharesDietaryNeeds: false,
              ...rights,
            },
          },
          ...members.map(member => memberRow(id, member)),
          ...pantries.map((pantryId, index) => ({
            table: 'pantry',
            row: {
              __typename: 'Pantry',
              id: pantryId,
              version: 1,
              homeId: id,
              name: 'Pantry',
              isDefault: index === 0,
            },
          })),
        ];
      },
    ),
  });
  holdScopes(
    SyncScopeKind.Home,
    homes.map(({ id }) => id),
  );
  holdScopes(
    SyncScopeKind.Pantry,
    homes.flatMap(({ pantries = [] }) => pantries),
  );
}
