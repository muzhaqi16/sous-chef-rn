import { feedEngine } from '#apollo/feed/feedEngine';
import {
  HOME_MEMBERSHIP_TABLE,
  HOME_TABLE,
  type HomeMembershipRow,
  type HomeRow,
} from '#entities/home/homeRows.generated';
import {
  PANTRY_TABLE,
  type PantryRow,
} from '#entities/pantryItem/pantryRows.generated';
import { SyncScopeKind } from '#graphql/generated/schemaTypes';
import { holdsKind, REACH_TABLE } from '#replica/localReplica';
import { heldReplica } from '#replica/heldReplica';
import type { RowStore } from '#replica/rowStore';
import { decodeRow } from '#replica/rowTables';
import { useTableRead } from '#replica/useLiveRows';

/** A held home with what the rows derive about it. */
export type HeldHome = HomeRow & {
  /** The account's default home. */
  isDefault: boolean;
  /** The viewer's own membership. */
  myMembership: HomeMembershipRow | null;
  /** Its pantries the device holds, by name. */
  pantries: readonly PantryRow[];
  /** Every pantry the person reaches is held, so one missing is gone. */
  pantriesComplete: boolean;
  memberCount: number;
};

// A position's kind is the feed's string.
const HOME_KIND: string = SyncScopeKind.Home;
const PANTRY_KIND: string = SyncScopeKind.Pantry;
const NO_ROWS: never[] = [];

const groupBy = <T extends { homeId: string }>(rows: readonly T[]) => {
  const byHome = new Map<string, T[]>();
  for (const row of rows) {
    const held = byHome.get(row.homeId);
    if (held) held.push(row);
    else byHome.set(row.homeId, [row]);
  }
  return byHome;
};

/**
 * The person's homes from the replica: the default is the account's, the
 * viewer's membership the one with their id, and a home's pantries the ones
 * held, counted only once every pantry the person reaches is held.
 */
function readHomes(
  store: RowStore,
  userId: string | null,
  defaultHomeId: string | null,
): HeldHome[] {
  const members = groupBy(
    store
      .read(`SELECT * FROM ${HOME_MEMBERSHIP_TABLE.name} ORDER BY id`)
      .map(row => decodeRow(HOME_MEMBERSHIP_TABLE, row)),
  );
  const pantries = groupBy(
    store
      .read(`SELECT * FROM ${PANTRY_TABLE.name} ORDER BY name, id`)
      .map(row => decodeRow(PANTRY_TABLE, row)),
  );
  const pantriesHeld = holdsKind(store, PANTRY_KIND);
  return store
    .read(`SELECT * FROM ${HOME_TABLE.name} ORDER BY createdAt, id`)
    .map(row => {
      const home = decodeRow(HOME_TABLE, row);
      const homeMembers = members.get(home.id) ?? NO_ROWS;
      const homePantries = pantries.get(home.id) ?? NO_ROWS;
      return {
        ...home,
        isDefault: home.id === defaultHomeId,
        myMembership:
          homeMembers.find(member => member.userId === userId) ?? null,
        pantries: homePantries,
        pantriesComplete: pantriesHeld,
        memberCount: homeMembers.length,
      };
    });
}

const catchUp = async () => {
  feedEngine.catchUp();
};

/**
 * The person's homes from the replica. An answer only once every home the
 * person reaches is held: short of that, an absent home is not a home gone, so
 * nothing is answered, loading while the server can be reached.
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
  const homes = useTableRead<HeldHome[] | undefined>(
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
    homes: active ? homes : undefined,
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
