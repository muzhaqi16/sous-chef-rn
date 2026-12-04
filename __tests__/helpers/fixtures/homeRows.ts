/**
 * Homes as the replica holds them: the home, the viewer's membership in it and
 * its pantries, read in full by the feed. A suite using them opens the replica
 * (`holdListsInReplica`, or `openReplicaForSeeds`).
 */
import { MembershipRole, SyncScopeKind } from '#graphql/generated/schemaTypes';
import { heldReplicaWrites } from '#replica/heldReplica';
import { holdScopes } from '../listRowSeed';

export interface HeldHome {
  id: string;
  name: string;
  /** The viewer's role; an owner by default. */
  role?: MembershipRole;
  /** The home's pantries, the first its default. */
  pantries?: readonly string[];
}

const VIEWER = 'user-1';

/** The feed has read every home the viewer reaches, `homes`, in full. */
export function holdHomes(homes: readonly HeldHome[], viewer = VIEWER): void {
  heldReplicaWrites()?.applyServer({
    rows: homes.flatMap(
      ({ id, name, role = MembershipRole.Owner, pantries = [] }) => {
        const owner = role === MembershipRole.Owner;
        return [
          { table: 'home', row: { __typename: 'Home', id, version: 1, name } },
          {
            table: 'home_membership',
            row: {
              __typename: 'Membership',
              id: `member-${id}`,
              version: 1,
              homeId: id,
              userId: viewer,
              role,
              canManageHome: owner,
              canViewPantry: true,
              canEditPantry: true,
              canAddItems: true,
              canRemoveItems: true,
              canInviteOthers: owner,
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
