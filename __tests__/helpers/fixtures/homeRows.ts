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

const VIEWER = 'user-1';

/** The feed has read every home the viewer reaches, `homes`, in full. */
export function holdHomes(homes: readonly HeldHome[], viewer = VIEWER): void {
  heldReplicaWrites()?.applyServer({
    rows: homes.flatMap(
      ({ id, name, role = MembershipRole.Owner, pantries = [], rights }) => {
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
              id: `member-${id}`,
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
