import {
  HOME_MEMBERSHIP_TABLE,
  type HomeMembershipRow,
} from '#entities/home/homeRows.generated';
import type { MembershipRole } from '#graphql/generated/schemaTypes';
import { heldReplica } from '#replica/heldReplica';
import type { RowStore } from '#replica/rowStore';
import { decodeRow } from '#replica/rowTables';
import { useTableRead } from '#replica/useLiveRows';
import { useUserId } from '#store/useAppStore';

const NO_ROLES: ReadonlyMap<string, MembershipRole> = new Map();

/** The viewer's own membership of `homeId`, as the replica holds it. */
export function readViewerMembership(
  store: RowStore,
  homeId: string,
  userId: string,
): HomeMembershipRow | null {
  const [row] = store.read(
    `SELECT * FROM ${HOME_MEMBERSHIP_TABLE.name} WHERE homeId = ? AND userId = ?`,
    [homeId, userId],
  );
  return row ? decodeRow(HOME_MEMBERSHIP_TABLE, row) : null;
}

/**
 * The signed-in person's membership of `homeId`, live from the home's rows:
 * null with no home, before the home is held, or when they are not a member.
 */
export function useViewerMembership(
  homeId: string | null | undefined,
): HomeMembershipRow | null {
  const userId = useUserId() ?? null;
  const store = heldReplica();
  return useTableRead(
    homeId && userId ? store : null,
    HOME_MEMBERSHIP_TABLE.name,
    `viewer:${homeId ?? ''}:${userId ?? ''}`,
    open =>
      homeId && userId ? readViewerMembership(open, homeId, userId) : null,
    null,
  );
}

/** The signed-in person's role in each home they belong to, by home id. */
export function useViewerHomeRoles(): ReadonlyMap<string, MembershipRole> {
  const userId = useUserId() ?? null;
  const store = heldReplica();
  return useTableRead(
    userId ? store : null,
    HOME_MEMBERSHIP_TABLE.name,
    `viewer-roles:${userId ?? ''}`,
    open =>
      new Map(
        open
          .read(
            `SELECT * FROM ${HOME_MEMBERSHIP_TABLE.name} WHERE userId = ?`,
            [userId],
          )
          .map(row => decodeRow(HOME_MEMBERSHIP_TABLE, row))
          .map(row => [row.homeId, row.role]),
      ),
    NO_ROLES,
  );
}
