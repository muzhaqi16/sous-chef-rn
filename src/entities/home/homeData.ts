import { and, asc, eq } from 'drizzle-orm';
import { heldReplica } from '#replica/heldReplica';
import { mapRows, NO_MAPPED_ROWS, type MappedRows } from '#replica/mapRows';
import { rowDb } from '#replica/rowDb';
import { useTableRead } from '#replica/useLiveRows';
import { useRow } from '#replica/useRow';
import type { Home, HomeMember, MembershipRole } from './domain/home';
import {
  HOME_MEMBERSHIP_TABLE,
  HOME_TABLE,
  homeMembershipRows,
  type HomeMembershipRow,
  type HomeRow,
} from './homeRows.generated';

const toHome = (row: HomeRow): Home => ({ id: row.id, name: row.name });

const toHomeMember = (row: HomeMembershipRow): HomeMember => ({
  id: row.id,
  homeId: row.homeId,
  userId: row.userId,
  role: row.role,
  displayName: row.displayName,
  sharesDietaryNeeds: row.sharesDietaryNeeds,
  canViewPantry: row.canViewPantry,
  canAddItems: row.canAddItems,
  canRemoveItems: row.canRemoveItems,
  canEditPantry: row.canEditPantry,
  canInviteOthers: row.canInviteOthers,
  canManageHome: row.canManageHome,
  user: {
    id: row.user.id,
    displayName: row.user.displayName,
    profile: row.user.profile
      ? { displayName: row.user.profile.displayName }
      : null,
  },
});

const NO_ROLES: ReadonlyMap<string, MembershipRole> = new Map();

/** A home the device holds, live; null until it holds all of it. */
export function useHeldHome(id: string | null): Home | null {
  const row = useRow(HOME_TABLE, id);
  return row ? toHome(row) : null;
}

/** A membership the device holds, live; null until it holds all of it. */
export function useHomeMember(id: string | null): HomeMember | null {
  const row = useRow(HOME_MEMBERSHIP_TABLE, id);
  return row ? toHomeMember(row) : null;
}

/** A home's members the device holds, live, ordered by membership id. */
export function useMembersOf(homeId: string | null): readonly HomeMember[] {
  return useTableRead<MappedRows<HomeMember>>(
    homeId ? heldReplica() : null,
    HOME_MEMBERSHIP_TABLE.name,
    `home-members:${homeId ?? ''}`,
    (store, previous) =>
      homeId
        ? mapRows(
            rowDb(store)
              .select()
              .from(homeMembershipRows)
              .where(eq(homeMembershipRows.homeId, homeId))
              .orderBy(asc(homeMembershipRows.id))
              .all(),
            previous,
            toHomeMember,
          )
        : NO_MAPPED_ROWS,
    NO_MAPPED_ROWS,
  ).values;
}

/** `userId`'s membership of `homeId`, live; null when the device holds none. */
export function useMembershipOf(
  homeId: string | null,
  userId: string | null,
): HomeMember | null {
  const row = useTableRead<HomeMembershipRow | null>(
    homeId && userId ? heldReplica() : null,
    HOME_MEMBERSHIP_TABLE.name,
    `membership-of:${homeId ?? ''}:${userId ?? ''}`,
    store =>
      homeId && userId
        ? rowDb(store)
            .select()
            .from(homeMembershipRows)
            .where(
              and(
                eq(homeMembershipRows.homeId, homeId),
                eq(homeMembershipRows.userId, userId),
              ),
            )
            .get() ?? null
        : null,
    null,
  );
  return row ? toHomeMember(row) : null;
}

/** `userId`'s role in each home the device holds a membership of, by home id. */
export function useRolesOf(
  userId: string | null,
): ReadonlyMap<string, MembershipRole> {
  return useTableRead(
    userId ? heldReplica() : null,
    HOME_MEMBERSHIP_TABLE.name,
    `roles-of:${userId ?? ''}`,
    store =>
      new Map(
        userId
          ? rowDb(store)
              .select({
                homeId: homeMembershipRows.homeId,
                role: homeMembershipRows.role,
              })
              .from(homeMembershipRows)
              .where(eq(homeMembershipRows.userId, userId))
              .all()
              .map(row => [row.homeId, row.role])
          : [],
      ),
    NO_ROLES,
  );
}
