import type {
  HomeMembershipRow,
  HomeRow,
} from '#entities/home/homeRows.generated';
import type { HomeInviteSurfaceQuery } from '../components/useHomeInviteSurface.generated';

type InviteSurface = HomeInviteSurfaceQuery['home'];

/** A pending invite, as the online read answers it. */
export type HomeDetailInvite =
  NonNullable<InviteSurface>['invitesConnection']['edges'][number]['node'];

/** A home's detail: its rows, with the join code and invites read online. */
export type HomeDetail = HomeRow & {
  joinCode: string | null;
  allowJoinCode: boolean;
  joinLink: NonNullable<InviteSurface>['joinLink'];
  /** The viewer's own membership. */
  myMembership: HomeMembershipRow | null;
  members: readonly HomeMembershipRow[];
  invites: readonly HomeDetailInvite[];
};

/**
 * A home's detail from the replica's rows: the viewer's membership is the one
 * with their id, and the join code and invites are the online read's, absent
 * (off, none) until it answers.
 */
export function homeDetailOfRows(
  home: HomeRow,
  members: readonly HomeMembershipRow[],
  surface: InviteSurface | null,
  viewerId: string | null,
): HomeDetail {
  return {
    ...home,
    joinCode: surface?.joinCode ?? null,
    allowJoinCode: surface?.allowJoinCode ?? false,
    joinLink: surface?.joinLink ?? null,
    myMembership: members.find(member => member.userId === viewerId) ?? null,
    members,
    invites: (surface?.invitesConnection.edges ?? []).map(({ node }) => node),
  };
}
