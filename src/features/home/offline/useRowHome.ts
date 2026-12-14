import { queueStore } from '#apollo/offlineQueue/queueStore';
import { asc, eq } from 'drizzle-orm';
import {
  HOME_MEMBERSHIP_TABLE,
  HOME_TABLE,
  homeMembershipRows,
  homeRows,
  type HomeMembershipRow,
} from '#entities/home/homeRows.generated';
import {
  PANTRY_TABLE,
  pantryRows,
  type PantryRow,
} from '#entities/pantryItem/pantryRows.generated';
import { SyncScopeKind } from '#graphql/generated/schemaTypes';
import { REACH_TABLE, reachOf } from '#replica/localReplica';
import { heldReplica } from '#replica/heldReplica';
import type { RowStore } from '#replica/rowStore';
import { rowDb } from '#replica/rowDb';
import { useRowRead, useTableRead } from '#replica/useLiveRows';

// A position's kind is the feed's string.
const HOME_KIND: string = SyncScopeKind.Home;
const NO_MEMBERS: HomeMembershipRow[] = [];
const NO_PANTRIES: PantryRow[] = [];

const readHome = (store: RowStore, homeId: string) =>
  rowDb(store).select().from(homeRows).where(eq(homeRows.id, homeId)).get() ??
  null;

const readMembers = (store: RowStore, homeId: string) =>
  rowDb(store)
    .select()
    .from(homeMembershipRows)
    .where(eq(homeMembershipRows.homeId, homeId))
    .orderBy(asc(homeMembershipRows.id))
    .all();

const readPantries = (store: RowStore, homeId: string) =>
  rowDb(store)
    .select()
    .from(pantryRows)
    .where(eq(pantryRows.homeId, homeId))
    .orderBy(asc(pantryRows.name), asc(pantryRows.id))
    .all();

/** A home's memberships as the replica holds them, live. */
export function useRowHomeMembers(homeId: string | null): HomeMembershipRow[] {
  return useTableRead(
    heldReplica(),
    HOME_MEMBERSHIP_TABLE.name,
    `members:${homeId ?? ''}`,
    open => (homeId ? readMembers(open, homeId) : NO_MEMBERS),
    NO_MEMBERS,
  );
}

/**
 * One home as the replica holds it: its row, its members and the pantries
 * held. Not found once the reach is read and leaves it out (and no create of
 * it waits to be sent).
 */
export function useRowHome(homeId: string | null) {
  const store = heldReplica();
  const home = useRowRead(
    store,
    HOME_TABLE.name,
    homeId,
    'home',
    readHome,
    null,
  );
  const members = useRowHomeMembers(homeId);
  const pantries = useTableRead(
    store,
    PANTRY_TABLE.name,
    `home-pantries:${homeId ?? ''}`,
    open => (homeId ? readPantries(open, homeId) : NO_PANTRIES),
    NO_PANTRIES,
  );
  const reach = useTableRead(
    store,
    REACH_TABLE,
    'home-reach',
    open => reachOf(open, HOME_KIND),
    null,
  );
  const notFound =
    !!homeId &&
    !home &&
    reach !== null &&
    !reach.has(homeId) &&
    !queueStore.holdsCreateFor(homeId);
  return { home, members, pantries, notFound };
}
