/**
 * Homes as the replica holds them: the home, the viewer's membership in it and
 * its pantries, read in full by the feed. A suite using them opens the replica
 * (`holdListsInReplica`, or `openReplicaForSeeds`).
 */
import {
  HOME_DEFAULTS,
  HOME_MEMBERSHIP_DEFAULTS,
  type HomeFields,
} from '#entities/home/homeRows.generated';
import { PANTRY_DEFAULTS } from '#entities/pantryItem/pantryRows.generated';
import {
  MembershipRole,
  MembershipStatus,
  SyncScopeKind,
  type Diet,
  type HealthGoal,
  type Intolerance,
  type RestrictionSeverity,
} from '#graphql/generated/schemaTypes';
import { heldReplicaWrites } from '#replica/heldReplica';
import { type ItemNames, displayNames } from '../builders/itemNames';
import { holdScopes } from '../listRowSeed';

export interface HeldHome {
  id: string;
  name: string;
  /** When it was made; `SEEDED_AT` by default. */
  createdAt?: string;
  /** The viewer's role; an owner by default. */
  role?: MembershipRole;
  /** The home's pantries, the first its default unless `defaultPantry` says. */
  pantries?: readonly string[];
  /** The pantry marked its default; null marks none. */
  defaultPantry?: string | null;
  /** The viewer's membership id; `member-<home id>` by default. */
  membershipId?: string;
  /** The home's other members, as their rows hold them. */
  members?: readonly HeldMember[];
  /** What the viewer shares with the home, which lists it only while they share. */
  restrictions?: readonly HeldRestriction[];
  /** Pantry rights other than the role's, and whether the viewer shares their diet. */
  rights?: Partial<
    Record<
      | 'canViewPantry'
      | 'canEditPantry'
      | 'canAddItems'
      | 'canRemoveItems'
      | 'canInviteOthers'
      | 'isSharingDietaryNeeds',
      boolean
    >
  >;
}

/** A restriction a member shares with the home; what it leaves out is null. */
export interface HeldRestriction {
  id: string;
  diet?: Diet;
  intolerance?: Intolerance;
  healthGoal?: HealthGoal;
  item?: { id: string; name: string; names?: ItemNames };
  /** A preference unless stated. */
  severity?: RestrictionSeverity;
}

export interface HeldMember {
  id: string;
  userId: string;
  displayName: string | null;
  role?: MembershipRole;
  /** What they share with the home; the home lists none for them unless stated. */
  restrictions?: readonly HeldRestriction[];
}

const VIEWER = 'user-1';
const SEEDED_AT = '2026-01-05T09:00:00.000Z';

const membershipRow = (
  homeId: string,
  id: string,
  userId: string,
  displayName: string | null,
) => ({
  ...HOME_MEMBERSHIP_DEFAULTS.fields,
  __typename: 'Membership',
  id,
  version: 1,
  homeId,
  userId,
  user: { __typename: 'User', id: userId, displayName, profile: null },
  displayName,
  status: MembershipStatus.Active,
});

const memberRow = (
  homeId: string,
  { id, userId, displayName, role = MembershipRole.Member }: HeldMember,
) => ({
  table: 'home_membership',
  row: {
    ...membershipRow(homeId, id, userId, displayName),
    role,
    canManageHome: role === MembershipRole.Owner,
    canViewPantry: true,
    canEditPantry: true,
    canAddItems: true,
    canRemoveItems: true,
    canInviteOthers: false,
    isSharingDietaryNeeds: true,
  },
});

type DietaryNeed = HomeFields['dietaryNeeds'][number];
type SharedRestriction = DietaryNeed['restrictions'][number];

/** The home's `dietaryNeeds`: each member who states restrictions, with them. */
const dietaryNeedsOf = (
  members: readonly Pick<HeldMember, 'id' | 'restrictions'>[],
): HomeFields['dietaryNeeds'] =>
  members.flatMap(({ id, restrictions }): DietaryNeed[] =>
    restrictions
      ? [
          {
            __typename: 'MemberDietaryNeeds',
            membership: { __typename: 'Membership', id, version: 1 },
            restrictions: restrictions.map(
              (restriction): SharedRestriction => ({
                __typename: 'SharedDietaryRestriction',
                id: restriction.id,
                diet: restriction.diet ?? null,
                intolerance: restriction.intolerance ?? null,
                healthGoal: restriction.healthGoal ?? null,
                item: restriction.item
                  ? {
                      __typename: 'Item',
                      id: restriction.item.id,
                      name: restriction.item.name,
                      displayNames: displayNames(restriction.item.names),
                      version: 1,
                    }
                  : null,
                severity: restriction.severity ?? 'PREFERENCE',
              }),
            ),
          },
        ]
      : [],
  );

/**
 * The feed has read every home the viewer reaches, `homes`, in full, and the
 * pantries they reach unless `pantriesRead` is false. The feed sends a pantry
 * only with its own scope, so an unread one is not held at all.
 */
export function holdHomes(
  homes: readonly HeldHome[],
  viewer = VIEWER,
  { pantriesRead = true }: { pantriesRead?: boolean } = {},
): void {
  heldReplicaWrites()?.applyServer({
    rows: homes.flatMap(
      ({
        id,
        name,
        createdAt = SEEDED_AT,
        role = MembershipRole.Owner,
        pantries = [],
        defaultPantry,
        rights,
        membershipId = `member-${id}`,
        members = [],
        restrictions,
      }) => {
        const owner = role === MembershipRole.Owner;
        // A guest holds only the pantry rights granted to it, none by default.
        const grants = role !== MembershipRole.Guest;
        return [
          {
            table: 'home',
            row: {
              ...HOME_DEFAULTS.fields,
              __typename: 'Home',
              id,
              version: 1,
              name,
              createdAt,
              updatedAt: SEEDED_AT,
              dietaryNeeds: dietaryNeedsOf([
                ...(rights?.isSharingDietaryNeeds
                  ? [{ id: membershipId, restrictions }]
                  : []),
                ...members,
              ]),
            },
          },
          {
            table: 'home_membership',
            row: {
              ...membershipRow(id, membershipId, viewer, null),
              role,
              canManageHome: owner,
              canViewPantry: true,
              canEditPantry: grants,
              canAddItems: grants,
              canRemoveItems: grants,
              canInviteOthers: owner,
              isSharingDietaryNeeds: false,
              ...rights,
            },
          },
          ...members.map(member => memberRow(id, member)),
          ...(pantriesRead ? pantries : []).map((pantryId, index) => ({
            table: 'pantry',
            row: {
              ...PANTRY_DEFAULTS.fields,
              __typename: 'Pantry',
              id: pantryId,
              version: 1,
              homeId: id,
              name: 'Pantry',
              isDefault:
                defaultPantry === undefined
                  ? index === 0
                  : pantryId === defaultPantry,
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
  if (!pantriesRead) return;
  holdScopes(
    SyncScopeKind.Pantry,
    homes.flatMap(({ pantries = [] }) => pantries),
  );
}
