import { asc, desc, eq, isNull, ne, or } from 'drizzle-orm';
import { rowDb } from '#replica/rowDb';
import { REACH_TABLE, type RowStore } from '#replica/rowStore';
import { useTableRead } from '#replica/useLiveRows';
import { useSyncExternalStore } from 'react';
import { positionOf, subscribeToPositions } from '#replica/feedPositions';
import { useIsApiUnavailable } from '#store/useAppStore';
import type { Home } from '#entities/home/domain/home';
import { useHeldHome } from '#entities/home/homeData';
import { HOME_TABLE, homeRows } from '#entities/home/homeRows.generated';
import type {
  ListCollaborator,
  ListOwnership,
} from '#entities/shoppingList/domain/collaborator';
import {
  isInArchive,
  type ListDetail,
  type ListSummary,
} from '#entities/shoppingList/domain/shoppingList';
import {
  SHOPPING_LIST_COLLABORATOR_TABLE,
  SHOPPING_LIST_TABLE,
  shoppingListCollaboratorRows,
  shoppingListRows,
  type ShoppingListCollaboratorRow,
  type ShoppingListRow,
} from '#entities/shoppingList/listRows.generated';
import { holdsKind, reachOf } from '#replica/localReplica';
import { heldReplica } from '#replica/heldReplica';
import { queueStore } from '#apollo/offlineQueue/queueStore';
import { ListStatus, SyncScopeKind } from '#graphql/generated/schemaTypes';
import {
  type ChainIndex,
  useChainIndex,
} from '#entities/storeChain/storeChainData';
import { heldEntry } from '#utils/heldEntry';
import {
  heldReadLoading,
  readFeedAgain,
  useFeedStalled,
} from '#hooks/data/feedState';
import { moneyOf } from '#entities/currency/moneyData';
import { firstNonBlank } from '#domain/firstNonBlank';

const NO_LISTS: ListSummary[] = [];
const NO_COLLABORATORS: ShoppingListCollaboratorRow[] = [];

// The home's own row has its name as it is now; the list's copy is for a home
// the person is not in, whose joined name reads blank.
const homeOf = (list: ShoppingListRow, heldName: string | null | undefined) =>
  list.home && {
    id: list.home.id,
    name: firstNonBlank(heldName, list.home.name) ?? '',
  };

const listedOf = (
  list: ShoppingListRow,
  homeName: string | null,
): ListSummary => ({
  id: list.id,
  name: list.name,
  status: list.status,
  completedAt: list.completedAt,
  isDefault: list.isDefault,
  totalItems: list.totalItems,
  completedItems: list.completedItems,
  homeId: list.homeId,
  home: homeOf(list, homeName),
  ownerships: list.ownerships,
});

const detailOf = (
  list: ShoppingListRow,
  chains: ChainIndex,
  home: Home | null,
): ListDetail => ({
  id: list.id,
  name: list.name,
  currencyCode: list.currencyCode,
  tracksPrices: list.isPriceTrackingEnabled,
  description: list.description,
  status: list.status,
  isDefault: list.isDefault,
  isPublic: list.isPublic,
  homeId: list.homeId,
  home: homeOf(list, home?.name),
  totalItems: list.totalItems,
  completedItems: list.completedItems,
  canMoveToPantry: list.canMoveToPantry,
  budget: list.budgetAmount && moneyOf(list.budgetAmount),
  totalCost: list.totalPrice && moneyOf(list.totalPrice),
  targetStore: list.targetStore && {
    id: list.targetStore.id,
    name: list.targetStore.name,
    chain: heldEntry(chains, list.targetStore.chain),
  },
  completedAt: list.completedAt,
  isRecurring: list.isRecurring,
  recurringPattern: list.recurringPattern,
  nextRecurringDate: list.nextRecurrenceOn,
  isReminderEnabled: list.isReminderEnabled,
  reminderDate: list.reminderOn,
  shareCode: list.shareCode,
  shareLink: list.shareLink?.universal ?? null,
  templateName: list.templateName,
});

const collaboratorOf = (
  row: ShoppingListCollaboratorRow,
): ListCollaborator => ({
  id: row.id,
  email: row.email,
  role: row.role,
  status: row.collaboratorStatus,
  collaboratorId: row.collaboratorId,
  canEdit: row.canEdit,
  canAddItems: row.canAddItems,
  canRemoveItems: row.canRemoveItems,
  canEditItems: row.canEditItems,
  canMarkPurchased: row.canMarkPurchased,
  canInviteOthers: row.canInviteOthers,
  sentAt: row.sentAt,
  collaborator: row.collaborator,
});

const ownershipsOf = (list: ShoppingListRow): ListOwnership[] =>
  list.ownerships;

// A row landed without its status (an upgrade's import) is not a template.
const readLists = (store: RowStore) =>
  rowDb(store)
    .select({ list: shoppingListRows, homeName: homeRows.name })
    .from(shoppingListRows)
    .leftJoin(homeRows, eq(homeRows.id, shoppingListRows.homeId))
    .where(
      or(
        isNull(shoppingListRows.status),
        ne(shoppingListRows.status, ListStatus.Template),
      ),
    )
    .orderBy(
      desc(shoppingListRows.isDefault),
      desc(shoppingListRows.updatedAt),
      asc(shoppingListRows.id),
    )
    .all()
    .map(({ list, homeName }) => listedOf(list, homeName));

const readList = (store: RowStore, listId: string) =>
  rowDb(store)
    .select()
    .from(shoppingListRows)
    .where(eq(shoppingListRows.id, listId))
    .get() ?? null;

const readCollaborators = (store: RowStore, listId: string) =>
  rowDb(store)
    .select()
    .from(shoppingListCollaboratorRows)
    .where(eq(shoppingListCollaboratorRows.listId, listId))
    .orderBy(asc(shoppingListCollaboratorRows.id))
    .all();

// A position's kind is the feed's string.
const LIST_KIND: string = SyncScopeKind.ShoppingList;

/** Whether a read of the reach leaves the list out, with no create of it waiting. */
const isOutOfReach = (
  reach: ReadonlySet<string> | null,
  listId: string,
): boolean =>
  reach !== null && !reach.has(listId) && !queueStore.holdsCreateFor(listId);

/**
 * Calls `gone` on each later read of the reach that leaves the list out, the
 * feed's own retries included; returns what stops it.
 */
export function watchListGone(listId: string, gone: () => void): () => void {
  const store = heldReplica();
  if (!store) return () => undefined;
  return store.watch([REACH_TABLE], changes => {
    // The feed writes the reach a kind at a time, so another kind's says nothing.
    if (!changes.some(({ ids }) => ids.has(LIST_KIND))) return;
    if (isOutOfReach(reachOf(store, LIST_KIND), listId)) gone();
  });
}

/**
 * The account's lists, those to shop from and the archived ones apart. They are
 * `held` once every list in the reach is read in full: until then an empty read
 * is not "no lists", and they are loading while the server can be reached.
 */
export function useRowShoppingLists(active: boolean) {
  const store = heldReplica();
  const offline = useIsApiUnavailable();
  const stalled = useFeedStalled();
  const all = useTableRead(
    store,
    [SHOPPING_LIST_TABLE.name, HOME_TABLE.name],
    'lists',
    readLists,
    NO_LISTS,
  );
  const held = useTableRead(
    store,
    [SHOPPING_LIST_TABLE.name, REACH_TABLE],
    'lists-held',
    open => holdsKind(open, LIST_KIND, [SHOPPING_LIST_TABLE.name]),
    false,
  );
  return {
    lists: active ? all.filter(list => !isInArchive(list)) : NO_LISTS,
    archivedLists: active ? all.filter(isInArchive) : NO_LISTS,
    held: !active || held,
    loading: active && heldReadLoading({ held, offline, stalled }),
    refetch: readFeedAgain,
  };
}

/**
 * One list's detail from the row store: the list, its collaborators and its
 * owners. A list the store does not hold is not found once the reach is read
 * and leaves it out (and no create of it waits to be sent); before that it is
 * loading while the server can be reached, and held by nobody while it cannot.
 */
export function useRowListDetail(listId: string | null) {
  const store = heldReplica();
  const offline = useIsApiUnavailable();
  const stalled = useFeedStalled();
  const chains = useChainIndex();
  const list = useTableRead(
    store,
    SHOPPING_LIST_TABLE.name,
    `list:${listId ?? ''}`,
    held => (listId ? readList(held, listId) : null),
    null,
  );
  const home = useHeldHome(list?.homeId ?? null);
  const collaborators = useTableRead(
    store,
    SHOPPING_LIST_COLLABORATOR_TABLE.name,
    `collaborators:${listId ?? ''}`,
    held => (listId ? readCollaborators(held, listId) : NO_COLLABORATORS),
    NO_COLLABORATORS,
  );
  const reach = useTableRead(
    store,
    REACH_TABLE,
    'list-reach',
    open => reachOf(open, LIST_KIND),
    null,
  );
  const notFound = !!listId && !list && isOutOfReach(reach, listId);
  return {
    shoppingList: list ? detailOf(list, chains, home) : null,
    collaborators: collaborators.map(collaboratorOf),
    ownerships: list ? ownershipsOf(list) : [],
    notFound,
    loading:
      !!listId && heldReadLoading({ held: !!list, notFound, offline, stalled }),
    refetch: readFeedAgain,
  };
}

/**
 * Whether a line the rows lack is gone: its list is out of the person's
 * reach, or the feed has read the list in full without it.
 */
export function useRowLineGone(listId: string | null): boolean {
  const store = heldReplica();
  const reach = useTableRead(
    store,
    REACH_TABLE,
    'list-reach',
    open => reachOf(open, LIST_KIND),
    null,
  );
  const readInFull = useSyncExternalStore(
    subscribeToPositions,
    () =>
      !!store && !!listId && (store.ownsRows || !!positionOf(listId)?.cursor),
  );
  const outOfReach = !!listId && reach !== null && !reach.has(listId);
  return outOfReach || readInFull;
}

/**
 * A list's people as the replica holds them, for what the person may do to
 * it: its collaborators, and its first owner.
 */
export function useRowListPeople(listId: string | null) {
  const store = heldReplica();
  const list = useTableRead(
    store,
    SHOPPING_LIST_TABLE.name,
    `list:${listId ?? ''}`,
    held => (listId ? readList(held, listId) : null),
    null,
  );
  const collaborators = useTableRead(
    store,
    SHOPPING_LIST_COLLABORATOR_TABLE.name,
    `collaborators:${listId ?? ''}`,
    held => (listId ? readCollaborators(held, listId) : NO_COLLABORATORS),
    NO_COLLABORATORS,
  );
  const [owner] = list ? ownershipsOf(list) : [];
  return {
    collaborators: collaborators.map(collaboratorOf),
    ownership: owner ?? null,
  };
}

const NO_SHARED: readonly { listId: string; self: ListCollaborator }[] = [];

/** The viewer's own row on each list shared with them, by list id. */
export function useRowCollaborations(
  viewerId: string | undefined,
): ReadonlyMap<string, ListCollaborator> {
  const shared = useTableRead(
    heldReplica(),
    SHOPPING_LIST_COLLABORATOR_TABLE.name,
    `collaborations:${viewerId ?? ''}`,
    open =>
      viewerId
        ? rowDb(open)
            .select()
            .from(shoppingListCollaboratorRows)
            .where(eq(shoppingListCollaboratorRows.collaboratorId, viewerId))
            .orderBy(asc(shoppingListCollaboratorRows.id))
            .all()
            .map(row => ({ listId: row.listId, self: collaboratorOf(row) }))
        : NO_SHARED,
    NO_SHARED,
  );
  return new Map(shared.map(({ listId, self }) => [listId, self]));
}

/**
 * A list's row, for a reader that shapes it itself; loading, as a detail is,
 * while the server can be reached and the list is not held yet.
 */
export function useRowList(listId: string | null) {
  const store = heldReplica();
  const offline = useIsApiUnavailable();
  const stalled = useFeedStalled();
  const chains = useChainIndex();
  const list = useTableRead(
    store,
    SHOPPING_LIST_TABLE.name,
    `list:${listId ?? ''}`,
    held => (listId ? readList(held, listId) : null),
    null,
  );
  const home = useHeldHome(list?.homeId ?? null);
  return {
    list: list ? detailOf(list, chains, home) : null,
    ownerships: list ? ownershipsOf(list) : [],
    loading: !!listId && heldReadLoading({ held: !!list, offline, stalled }),
    refetch: readFeedAgain,
  };
}

const NO_TEMPLATES: ShoppingListRow[] = [];

/** The account's templates from the replica: list rows in the TEMPLATE status. */
export function useRowTemplates(active: boolean) {
  const store = heldReplica();
  return useTableRead(
    active ? store : null,
    SHOPPING_LIST_TABLE.name,
    'templates',
    open =>
      rowDb(open)
        .select()
        .from(shoppingListRows)
        .where(eq(shoppingListRows.status, ListStatus.Template))
        .orderBy(desc(shoppingListRows.updatedAt), asc(shoppingListRows.id))
        .all(),
    NO_TEMPLATES,
  );
}
