import type {
  HomeMembershipRow,
  HomeRow,
} from '#entities/home/homeRows.generated';
import type { PantryRow } from '#entities/pantryItem/pantryRows.generated';
import type { HomeInviteSurfaceQuery } from '../components/useHomeInviteSurface.generated';
import type { HomeDetailScreen_HomeFragment } from './HomeDetailScreen.generated';

type InviteSurface = HomeInviteSurfaceQuery['home'];

/** The viewer's own membership, as the detail screen reads it. */
type DetailMembership = { __typename: 'Membership' } & Pick<
  HomeMembershipRow,
  | 'version'
  | 'id'
  | 'role'
  | 'status'
  | 'displayName'
  | 'canManageHome'
  | 'canViewPantry'
  | 'canEditPantry'
  | 'canAddItems'
  | 'canRemoveItems'
  | 'canInviteOthers'
>;

/** A home's detail with the viewer's membership, which the rows derive. */
export type HomeDetail = HomeDetailScreen_HomeFragment & {
  myMembership: DetailMembership | null;
};

const NO_PAGE: HomeDetailScreen_HomeFragment['membersConnection']['pageInfo'] =
  { __typename: 'PageInfo', hasNextPage: false, endCursor: null };

/**
 * A home's detail from the replica's rows: the viewer's membership is the one
 * with their id, and the join code and invites are the online read's, absent
 * (off, none) until it answers.
 */
export function homeDetailOfRows(
  home: HomeRow,
  members: readonly HomeMembershipRow[],
  pantries: readonly PantryRow[],
  surface: InviteSurface | null,
  viewerId: string | null,
): HomeDetail {
  const mine = members.find(member => member.userId === viewerId);
  const invites = surface?.invitesConnection;
  return {
    __typename: 'Home',
    id: home.id,
    name: home.name,
    description: home.description,
    timezone: home.timezone,
    currency: home.currency,
    isPublic: home.isPublic,
    maxMembers: home.maxMembers,
    version: home.version,
    createdAt: home.createdAt,
    updatedAt: home.updatedAt,
    joinCode: surface?.joinCode ?? null,
    allowJoinCode: surface?.allowJoinCode ?? false,
    joinLink: surface?.joinLink ?? null,
    myMembership: mine
      ? {
          __typename: 'Membership',
          version: mine.version,
          id: mine.id,
          role: mine.role,
          status: mine.status,
          displayName: mine.displayName,
          canManageHome: mine.canManageHome,
          canViewPantry: mine.canViewPantry,
          canEditPantry: mine.canEditPantry,
          canAddItems: mine.canAddItems,
          canRemoveItems: mine.canRemoveItems,
          canInviteOthers: mine.canInviteOthers,
        }
      : null,
    membersConnection: {
      __typename: 'MembershipConnection',
      totalCount: members.length,
      edges: members.map(member => ({
        __typename: 'MembershipEdge',
        node: {
          __typename: 'Membership',
          id: member.id,
          role: member.role,
          userId: member.userId,
          displayName: member.displayName,
        },
      })),
      pageInfo: NO_PAGE,
    },
    invitesConnection: {
      __typename: 'HomeInviteConnection',
      totalCount: invites?.totalCount ?? 0,
      edges: (invites?.edges ?? []).map(({ node }) => ({
        __typename: 'HomeInviteEdge',
        node,
      })),
      pageInfo: NO_PAGE,
    },
    pantriesConnection: {
      __typename: 'PantryConnection',
      totalCount: pantries.length,
      edges: pantries.map(pantry => ({
        __typename: 'PantryEdge',
        node: {
          __typename: 'Pantry',
          version: pantry.version,
          id: pantry.id,
          name: pantry.name,
          isDefault: pantry.isDefault,
        },
      })),
      pageInfo: NO_PAGE,
    },
  };
}
