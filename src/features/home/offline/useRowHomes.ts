import { feedEngine } from '#apollo/feed/feedEngine';
import {
  HOME_MEMBERSHIP_TABLE,
  HOME_TABLE,
  type HomeMembershipRow,
} from '#entities/home/homeRows.generated';
import {
  PANTRY_TABLE,
  type PantryRow,
} from '#entities/pantryItem/pantryRows.generated';
import { SyncScopeKind } from '#graphql/generated/schemaTypes';
import type { GetHomesQuery } from '#operations/home/home.generated';
import { holdsKind, REACH_TABLE } from '#replica/localReplica';
import { heldReplica } from '#replica/heldReplica';
import type { RowStore } from '#replica/rowStore';
import { decodeRow } from '#replica/rowTables';
import { useTableRead } from '#replica/useLiveRows';

type HomeConnection = NonNullable<GetHomesQuery['me']>['homesConnection'];
type HomeEdge = HomeConnection['edges'][number];

/** The viewer's own membership, as a held home carries it. */
export type ViewerMembership = { __typename: 'Membership' } & Pick<
  HomeMembershipRow,
  | 'version'
  | 'id'
  | 'role'
  | 'canManageHome'
  | 'canViewPantry'
  | 'canEditPantry'
  | 'canAddItems'
  | 'canRemoveItems'
  | 'canInviteOthers'
  | 'sharesDietaryNeeds'
>;

/** A listed home with what the rows derive: the default flag and the viewer's membership. */
export type HeldHome = HomeEdge['node'] & {
  isDefault: boolean;
  myMembership: ViewerMembership | null;
};

/** The person's homes, in the shape `GetHomes` answers with the derived fields. */
export interface HeldHomes {
  __typename: 'Query';
  me: {
    __typename: 'User';
    id: string;
    homesConnection: Omit<HomeConnection, 'edges'> & {
      edges: (Omit<HomeEdge, 'node'> & { node: HeldHome })[];
    };
  } | null;
}

// A position's kind is the feed's string.
const HOME_KIND: string = SyncScopeKind.Home;
const PANTRY_KIND: string = SyncScopeKind.Pantry;

const groupBy = <T extends { homeId: string }>(rows: readonly T[]) => {
  const byHome = new Map<string, T[]>();
  for (const row of rows) {
    const held = byHome.get(row.homeId);
    if (held) held.push(row);
    else byHome.set(row.homeId, [row]);
  }
  return byHome;
};

const myMembershipOf = (
  members: readonly HomeMembershipRow[],
  userId: string | null,
): ViewerMembership | null => {
  const mine = members.find(member => member.userId === userId);
  if (!mine) return null;
  return {
    __typename: 'Membership',
    version: mine.version,
    id: mine.id,
    role: mine.role,
    canManageHome: mine.canManageHome,
    canViewPantry: mine.canViewPantry,
    canEditPantry: mine.canEditPantry,
    canAddItems: mine.canAddItems,
    canRemoveItems: mine.canRemoveItems,
    canInviteOthers: mine.canInviteOthers,
    sharesDietaryNeeds: mine.sharesDietaryNeeds,
  };
};

/**
 * The person's homes as the homes read answers them, from the replica: the
 * default is the account's, the viewer's membership the one with their id,
 * and a home's pantries the ones held, counted only once every pantry the
 * person reaches is held.
 */
function readHomes(
  store: RowStore,
  userId: string | null,
  defaultHomeId: string | null,
): HeldHomes {
  const homes = store
    .read(`SELECT * FROM ${HOME_TABLE.name} ORDER BY createdAt, id`)
    .map(row => decodeRow(HOME_TABLE, row));
  const members = groupBy(
    store
      .read(`SELECT * FROM ${HOME_MEMBERSHIP_TABLE.name} ORDER BY id`)
      .map(row => decodeRow(HOME_MEMBERSHIP_TABLE, row)),
  );
  const pantries = groupBy<PantryRow>(
    store
      .read(`SELECT * FROM ${PANTRY_TABLE.name} ORDER BY name, id`)
      .map(row => decodeRow(PANTRY_TABLE, row)),
  );
  const pantriesHeld = holdsKind(store, PANTRY_KIND);
  const homesConnection: NonNullable<HeldHomes['me']>['homesConnection'] = {
    __typename: 'HomeConnection',
    totalCount: homes.length,
    edges: homes.map(home => {
      const homeMembers = members.get(home.id) ?? [];
      const homePantries = pantries.get(home.id) ?? [];
      return {
        __typename: 'HomeEdge',
        cursor: home.id,
        node: {
          __typename: 'Home',
          id: home.id,
          name: home.name,
          isDefault: home.id === defaultHomeId,
          version: home.version,
          myMembership: myMembershipOf(homeMembers, userId),
          pantriesConnection: {
            __typename: 'PantryConnection',
            totalCount: pantriesHeld ? homePantries.length : null,
            edges: homePantries.map(pantry => ({
              __typename: 'PantryEdge',
              node: {
                __typename: 'Pantry',
                version: pantry.version,
                id: pantry.id,
                name: pantry.name,
                isDefault: pantry.isDefault,
              },
            })),
            pageInfo: {
              __typename: 'PageInfo',
              hasNextPage: false,
              endCursor: null,
            },
          },
          membersConnection: {
            __typename: 'MembershipConnection',
            totalCount: homeMembers.length,
          },
        },
      };
    }),
    pageInfo: { __typename: 'PageInfo', hasNextPage: false, endCursor: null },
  };
  return {
    __typename: 'Query',
    me: userId ? { __typename: 'User', id: userId, homesConnection } : null,
  };
}

const catchUp = async () => {
  feedEngine.catchUp();
};

/**
 * The person's homes from the replica, in the shape `GetHomes` answers. An
 * answer only once every home the person reaches is held: short of that, an
 * absent home is not a home gone, so nothing is answered, loading while the
 * server can be reached.
 */
export function useRowHomes({
  active,
  userId,
  defaultHomeId,
  offline,
}: {
  active: boolean;
  userId: string | null;
  defaultHomeId: string | null;
  offline: boolean;
}) {
  const store = heldReplica();
  const held = useTableRead(
    store,
    [HOME_TABLE.name, REACH_TABLE],
    'homes-held',
    open => holdsKind(open, HOME_KIND),
    false,
  );
  const data = useTableRead<HeldHomes | undefined>(
    active && held ? store : null,
    [
      HOME_TABLE.name,
      HOME_MEMBERSHIP_TABLE.name,
      PANTRY_TABLE.name,
      REACH_TABLE,
    ],
    `homes:${userId ?? ''}:${defaultHomeId ?? ''}`,
    open => readHomes(open, userId, defaultHomeId),
    undefined,
  );
  return {
    data: active ? data : undefined,
    loading: active && !held && !offline,
    refetch: catchUp,
  };
}

/**
 * Whether `pantryId` is one of `homeId`'s pantries, as the replica holds
 * them: `unknown` while the pantry is not held and not every pantry is.
 */
export function rowPantryCheck(
  store: RowStore,
  homeId: string,
  pantryId: string,
): 'valid' | 'invalid' | 'unknown' {
  const [pantry] = store.read(
    `SELECT homeId FROM ${PANTRY_TABLE.name} WHERE id = ?`,
    [pantryId],
  );
  if (pantry) return pantry.homeId === homeId ? 'valid' : 'invalid';
  return holdsKind(store, PANTRY_KIND) ? 'invalid' : 'unknown';
}

/** A held home's default pantry: its default, else its first; null with none held. */
export function rowDefaultPantryId(
  store: RowStore,
  homeId: string,
): string | null {
  const [pantry] = store.read(
    `SELECT id FROM ${PANTRY_TABLE.name} WHERE homeId = ? ORDER BY isDefault DESC, name, id LIMIT 1`,
    [homeId],
  );
  return pantry ? String(pantry.id) : null;
}
