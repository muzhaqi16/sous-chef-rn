import { and, asc, count, desc, eq } from 'drizzle-orm';
import type { HomeStock } from '#domain/pantryCheck';
import { queueStore } from '#apollo/offlineQueue/queueStore';
import { readIn, readInRow } from '#apollo/feed/readInRow';
import type { Pantry } from '#entities/pantryItem/domain/pantry';
import {
  PANTRY_ITEM_TABLE,
  PANTRY_TABLE,
  pantryItemRows,
  pantryRows,
  type PantryRow,
} from '#entities/pantryItem/pantryRows.generated';
import { SyncScopeKind } from '#graphql/generated/schemaTypes';
import { heldReplica } from '#replica/heldReplica';
import { heldIn } from '#replica/heldRows';
import { holdsKind, reachOf } from '#replica/localReplica';
import { mapRows, NO_MAPPED_ROWS, type MappedRows } from '#replica/mapRows';
import { rowDb } from '#replica/rowDb';
import { REACH_TABLE, type RowStore } from '#replica/rowStore';
import { serverRowOf } from '#replica/serverState';
import { useTableRead } from '#replica/useLiveRows';
import { useRow } from '#replica/useRow';
import { useServerChange } from '#replica/useServerChange';
import {
  heldReadLoading,
  readFeedAgain,
  useFeedStalled,
} from '#hooks/data/feedState';
import type {
  Home,
  HomeListing,
  HomeMember,
  MembershipRole,
} from './domain/home';
import {
  HOME_MEMBERSHIP_TABLE,
  HOME_TABLE,
  homeMembershipRows,
  homeRows,
  type HomeMembershipRow,
  type HomeRow,
} from './homeRows.generated';
import type { RefreshOutcome } from '#utils/refreshOutcome';

const toHome = (row: HomeRow): Home => ({ id: row.id, name: row.name });

const toHomeMember = (row: HomeMembershipRow): HomeMember => ({
  id: row.id,
  homeId: row.homeId,
  userId: row.userId,
  role: row.role,
  displayName: row.displayName,
  isSharingDietaryNeeds: row.isSharingDietaryNeeds,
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

/**
 * Whether the device holds home `id` once the feed has read what the person
 * now reaches, as after a join.
 */
export async function holdsHome(id: string): Promise<boolean> {
  return (await readInRow(HOME_TABLE, id)) !== null;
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

const toPantry = (row: PantryRow): Pantry => ({
  id: row.id,
  homeId: row.homeId,
  name: row.name,
  isDefault: row.isDefault,
});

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
function readListings(
  store: RowStore,
  userId: string | null,
  defaultHomeId: string | null,
): HomeListing[] {
  const db = rowDb(store);
  const members = groupBy(
    db
      .select()
      .from(homeMembershipRows)
      .orderBy(asc(homeMembershipRows.id))
      .all(),
  );
  const pantries = groupBy(
    db
      .select()
      .from(pantryRows)
      .orderBy(asc(pantryRows.name), asc(pantryRows.id))
      .all(),
  );
  const pantriesHeld = holdsKind(store, PANTRY_KIND, [PANTRY_TABLE.name]);
  return db
    .select()
    .from(homeRows)
    .orderBy(asc(homeRows.createdAt), asc(homeRows.id))
    .all()
    .map(home => {
      const homeMembers = members.get(home.id) ?? NO_ROWS;
      const mine = homeMembers.find(member => member.userId === userId);
      return {
        ...toHome(home),
        isDefault: home.id === defaultHomeId,
        myMembership: mine ? toHomeMember(mine) : null,
        pantries: (pantries.get(home.id) ?? NO_ROWS).map(toPantry),
        pantriesComplete: pantriesHeld,
        memberCount: homeMembers.length,
      };
    });
}

/** Whether the device holds every home the person reaches, live. */
export function useHoldsEveryHome(): boolean {
  return useTableRead(
    heldReplica(),
    [HOME_TABLE.name, REACH_TABLE],
    'homes-held',
    store =>
      holdsKind(store, HOME_KIND, [
        HOME_TABLE.name,
        HOME_MEMBERSHIP_TABLE.name,
      ]),
    false,
  );
}

/**
 * The person's homes from the replica. An answer only once every home the
 * person reaches is held: short of that, an absent home is not a home gone, so
 * nothing is answered, loading while the server can be reached.
 */
export function useHomeListings({
  active,
  userId,
  defaultHomeId,
  offline,
}: {
  active: boolean;
  userId: string | null;
  defaultHomeId: string | null;
  offline: boolean;
}): {
  homes: readonly HomeListing[] | undefined;
  loading: boolean;
  /** Not every pantry the person reaches is held, and the rest are on their way. */
  pantriesLoading: boolean;
  refetch: () => Promise<RefreshOutcome>;
} {
  const store = heldReplica();
  const stalled = useFeedStalled();
  const held = useHoldsEveryHome();
  const homes = useTableRead<HomeListing[] | undefined>(
    active && held ? store : null,
    [
      HOME_TABLE.name,
      HOME_MEMBERSHIP_TABLE.name,
      PANTRY_TABLE.name,
      REACH_TABLE,
    ],
    `home-listings:${userId ?? ''}:${defaultHomeId ?? ''}`,
    open => readListings(open, userId, defaultHomeId),
    undefined,
  );
  return {
    homes: active ? homes : undefined,
    loading: active && heldReadLoading({ held, offline, stalled }),
    pantriesLoading:
      active &&
      heldReadLoading({
        held: homes?.every(home => home.pantriesComplete) ?? false,
        offline,
        stalled,
      }),
    refetch: readFeedAgain,
  };
}

/**
 * The restrictions members share with the home of `pantryId`, as a key that
 * changes with them; null while the device does not hold that home.
 */
export function useSharedNeedsAt(pantryId: string | null): string | null {
  return useTableRead(
    pantryId ? heldReplica() : null,
    [PANTRY_TABLE.name, HOME_TABLE.name],
    `shared-needs:${pantryId ?? ''}`,
    store => {
      const home = rowDb(store)
        .select({ needs: homeRows.dietaryNeeds })
        .from(pantryRows)
        .innerJoin(homeRows, eq(homeRows.id, pantryRows.homeId))
        .where(eq(pantryRows.id, pantryId ?? ''))
        .get();
      return home
        ? JSON.stringify(home.needs.map(({ restrictions }) => restrictions))
        : null;
    },
    null,
  );
}

/**
 * What members share with each home that shares anything, as the server holds
 * it; null before any home is held.
 */
function sharedNeedsOf(store: RowStore): string | null {
  const homes = heldIn(store, [HOME_TABLE]).map(({ id }) => id);
  if (homes.length === 0) return null;
  const shared = homes.sort().flatMap(id => {
    const needs = serverRowOf(store, HOME_TABLE, id)?.dietaryNeeds ?? [];
    const restrictions = needs.flatMap(need => need.restrictions);
    return restrictions.length > 0 ? [[id, restrictions]] : [];
  });
  return JSON.stringify(shared);
}

/** Runs `onChange` once the restrictions shared in any held home change. */
export function useSharedNeedsChange(onChange: () => void): void {
  const shared = useTableRead(
    heldReplica(),
    HOME_TABLE.name,
    'shared-needs',
    sharedNeedsOf,
    null,
  );
  useServerChange(shared, onChange);
}

const homeOfPantry = (store: RowStore, pantryId: string): string | null =>
  rowDb(store)
    .select({ homeId: pantryRows.homeId })
    .from(pantryRows)
    .where(eq(pantryRows.id, pantryId))
    .get()?.homeId ?? null;

/** The home a held pantry is in; null for one the device does not hold. */
export function heldHomeOfPantry(pantryId: string): string | null {
  const store = heldReplica();
  return store && homeOfPantry(store, pantryId);
}

/** The home `pantryId` is in, as the device comes to hold it; null until then. */
export function useHomeOfPantry(pantryId: string | null): string | null {
  return useTableRead(
    pantryId ? heldReplica() : null,
    PANTRY_TABLE.name,
    `home-of-pantry:${pantryId ?? ''}`,
    store => (pantryId ? homeOfPantry(store, pantryId) : null),
    null,
  );
}

/**
 * Whether `pantryId` is one of `homeId`'s pantries, as the replica holds
 * them: `unknown` while the pantry is not held and not every pantry is.
 */
export function pantryInHome(
  homeId: string,
  pantryId: string,
): 'valid' | 'invalid' | 'unknown' {
  const store = heldReplica();
  if (!store) return 'unknown';
  const heldHomeId = heldHomeOfPantry(pantryId);
  if (heldHomeId) return heldHomeId === homeId ? 'valid' : 'invalid';
  return holdsKind(store, PANTRY_KIND, [PANTRY_TABLE.name])
    ? 'invalid'
    : 'unknown';
}

/** A held home's default pantry: its default, else its first; null with none held. */
export function heldDefaultPantryId(homeId: string): string | null {
  const store = heldReplica();
  if (!store) return null;
  const pantry = rowDb(store)
    .select({ id: pantryRows.id })
    .from(pantryRows)
    .where(eq(pantryRows.homeId, homeId))
    .orderBy(
      desc(pantryRows.isDefault),
      asc(pantryRows.name),
      asc(pantryRows.id),
    )
    .limit(1)
    .get();
  return pantry?.id ?? null;
}

/**
 * The pantry a home the person just joined opens on, once the feed has read it
 * in; null when the pass ends without one, as for a home that shares none.
 */
export const readInDefaultPantryId = (homeId: string): Promise<string | null> =>
  readIn([PANTRY_TABLE.name], () => heldDefaultPantryId(homeId));

/** Whether `homeId` is the only home the device holds. */
export function isOnlyHeldHome(homeId: string): boolean {
  const store = heldReplica();
  if (!store) return false;
  const held = rowDb(store)
    .select({ id: homeRows.id })
    .from(homeRows)
    .limit(2)
    .all();
  const [only] = held;
  return held.length === 1 && only?.id === homeId;
}

const NO_PANTRIES: MappedRows<Pantry> = NO_MAPPED_ROWS;

/** A home's pantries the device holds, live, by name. */
export function usePantriesOf(homeId: string | null): readonly Pantry[] {
  return useTableRead<MappedRows<Pantry>>(
    homeId ? heldReplica() : null,
    PANTRY_TABLE.name,
    `pantries-of:${homeId ?? ''}`,
    (store, previous) =>
      homeId
        ? mapRows(
            rowDb(store)
              .select()
              .from(pantryRows)
              .where(eq(pantryRows.homeId, homeId))
              .orderBy(asc(pantryRows.name), asc(pantryRows.id))
              .all(),
            previous,
            toPantry,
          )
        : NO_PANTRIES,
    NO_PANTRIES,
  ).values;
}

/**
 * How long home `homeId` has been kept and how many stacks its pantries hold,
 * live; null while the device does not hold the home.
 */
export function useHomeStock(homeId: string | null): HomeStock | null {
  return useTableRead<HomeStock | null>(
    homeId ? heldReplica() : null,
    [HOME_TABLE.name, PANTRY_TABLE.name, PANTRY_ITEM_TABLE.name],
    `home-stock:${homeId ?? ''}`,
    store =>
      rowDb(store)
        .select({
          createdAt: homeRows.createdAt,
          stackCount: count(pantryItemRows.id),
        })
        .from(homeRows)
        .leftJoin(pantryRows, eq(pantryRows.homeId, homeRows.id))
        .leftJoin(pantryItemRows, eq(pantryItemRows.pantryId, pantryRows.id))
        .where(eq(homeRows.id, homeId ?? ''))
        .groupBy(homeRows.id)
        .get() ?? null,
    null,
  );
}

/**
 * Whether `homeId` is gone: the homes the person reaches are read and leave
 * it out, and no create of it waits to be sent.
 */
export function useHomeGone(homeId: string | null): boolean {
  const store = heldReplica();
  const held = useRow(HOME_TABLE, homeId);
  const reach = useTableRead(
    store,
    REACH_TABLE,
    'home-reach',
    open => reachOf(open, HOME_KIND),
    null,
  );
  return (
    !!homeId &&
    !held &&
    reach !== null &&
    !reach.has(homeId) &&
    !queueStore.holdsCreateFor(homeId)
  );
}
