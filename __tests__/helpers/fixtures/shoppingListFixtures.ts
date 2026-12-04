/**
 * Shopping lists and their lines as the replica holds them, typed by its rows:
 * a fixture fails to build when a row loses a field it states. A suite using
 * them holds its lists in the replica (`holdListsInReplica`).
 */
import {
  CollaboratorRole,
  CollaboratorStatus,
  ListStatus,
  MembershipRole,
  SyncScopeKind,
  type StoreDepartment,
} from '#graphql/generated/schemaTypes';
import {
  SHOPPING_LIST_ITEM_TABLE,
  SHOPPING_LIST_TABLE,
  type ShoppingListCollaboratorRow,
  type ShoppingListItemRow,
  type ShoppingListRow,
} from '#entities/shoppingList/listRows.generated';
import type { ShoppingListItemDisplayFragment } from '#features/shoppingList/graphql/shoppingListFragments.generated';
import { heldReplica } from '#replica/heldReplica';
import { decodeRow } from '#replica/rowTables';
import { writePosition, writeReach } from '#replica/localReplica';
import { landListSeed, type MockPart } from '../apolloMockProvider';
import { dropReplicaForSeeds, openReplicaForSeeds } from '../listRowSeed';

/** A collaborator as its row holds it. */
export type ListCollaborator = MockPart<ShoppingListCollaboratorRow> & {
  __typename: 'ShoppingListCollaborator';
  id: string;
};

/** A list as its row holds it, with the collaborators the feed lands beside it. */
export type ShoppingListNode = MockPart<ShoppingListRow> & {
  __typename: 'ShoppingList';
  id: string;
  collaborators?: ListCollaborator[];
};

/** A line as its row holds it. */
export type ListLine = MockPart<ShoppingListItemRow> & {
  __typename: 'ShoppingListItem';
  id: string;
};

/**
 * The suite holds its lists in the replica, as every device does: it opens
 * before each test, and goes with the process after it.
 */
export function holdListsInReplica(): void {
  beforeEach(() => {
    openReplicaForSeeds();
  });
  afterEach(() => {
    dropReplicaForSeeds();
  });
}

/** A list in a home, on which the viewer holds `role`. */
export const homeShoppingList = (
  id: string,
  name: string,
  {
    role = MembershipRole.Owner,
    homeId = 'h1',
    homeName = 'Family',
  }: { role?: MembershipRole; homeId?: string; homeName?: string } = {},
): ShoppingListNode => ({
  __typename: 'ShoppingList',
  id,
  name,
  status: ListStatus.Active,
  homeId,
  home: {
    __typename: 'Home',
    id: homeId,
    name: homeName,
    myMembership: { __typename: 'Membership', id: `m-${homeId}`, role },
  },
  ownerships: [],
});

type Ownership = ShoppingListRow['ownerships'][number];

/** Whose list it is, as its row names its owner. */
export const listOwner = (userId: string, displayName: string): Ownership => ({
  __typename: 'ShoppingListOwnership',
  id: `own-${userId}`,
  userId,
  user: {
    __typename: 'User',
    id: userId,
    email: null,
    displayName,
    profile: null,
  },
});

/** Someone the list is shared with: a viewer holding no flags, unless told. */
export const listCollaborator = (
  userId: string,
  overrides: Partial<ListCollaborator> = {},
): ListCollaborator => ({
  __typename: 'ShoppingListCollaborator',
  id: `c-${userId}`,
  email: `${userId}@example.com`,
  role: CollaboratorRole.Viewer,
  collaboratorStatus: CollaboratorStatus.Active,
  collaboratorId: userId,
  canEdit: false,
  canAddItems: false,
  canEditItems: false,
  canRemoveItems: false,
  canMarkPurchased: false,
  canInviteOthers: false,
  invitedAt: null,
  collaborator: {
    __typename: 'User',
    id: userId,
    email:
      overrides.email === undefined ? `${userId}@example.com` : overrides.email,
    displayName: null,
    profile: null,
  },
  ...overrides,
});

/** A list of the person's own, in no home: nothing on it can go to a pantry. */
export const ownShoppingList = (
  id: string,
  name: string,
): ShoppingListNode => ({
  __typename: 'ShoppingList',
  id,
  name,
  status: ListStatus.Active,
  homeId: null,
  home: null,
  ownerships: [],
});

/** A line to buy, or bought; `movedToPantryAt` once it has been put away. */
export const listLine = (
  id: string,
  itemName: string,
  {
    bought = false,
    movedToPantryAt = null,
    quantity,
    storeDepartment,
  }: {
    bought?: boolean;
    movedToPantryAt?: string | null;
    quantity?: number;
    /** The aisle store mode files it under. */
    storeDepartment?: StoreDepartment;
  } = {},
): ListLine => ({
  __typename: 'ShoppingListItem',
  id,
  itemName,
  sortOrder: id,
  ...(quantity !== undefined && { quantity }),
  ...(storeDepartment !== undefined && {
    storeDepartment,
    storeDepartmentOverride: null,
  }),
  purchaseInfo: {
    __typename: 'ShoppingListItemPurchaseInfo',
    isPurchased: bought,
    movedToPantryAt,
    purchaseDate: null,
    purchasedBy: null,
    purchasedPrice: null,
    purchasedQuantity: null,
  },
});

const LIST_KIND: string = SyncScopeKind.ShoppingList;

/**
 * The feed has read `lists` in full, each with its collaborators, and the
 * person's reach as `reached`: by default the lists themselves, `null` before
 * the reach is read. A list reached but not landed is not held yet. A list
 * with no home cannot move to a pantry.
 */
export function landLists(
  lists: readonly ShoppingListNode[],
  {
    reached = lists.map(({ id }) => id),
  }: { reached?: readonly string[] | null } = {},
): void {
  for (const { collaborators = [], ...list } of lists) {
    landListSeed({ canMoveToPantry: !!list.homeId, ...list });
    landListSeed(
      collaborators.map(collaborator => ({
        ...collaborator,
        shoppingList: { __typename: 'ShoppingList', id: list.id },
      })),
    );
  }
  heldReplica()?.transaction(tx => {
    if (reached) writeReach(tx, LIST_KIND, reached);
    for (const { id } of lists) writePosition(tx, LIST_KIND, id, 'c1', 0);
  });
}

/** A list's lines, as the feed lands them under it. */
export function landLines(listId: string, lines: readonly ListLine[]): void {
  landListSeed(
    lines.map(line => ({
      ...line,
      shoppingList: { __typename: 'ShoppingList', id: listId },
    })),
  );
}

type PurchaseRecord = ShoppingListItemRow['purchaseInfo'];

/** A line's purchase record, bought, unmoved and unpriced unless stated. */
export function landPurchaseRecord(
  id: string,
  record: Partial<PurchaseRecord> = {},
): void {
  landListSeed({
    __typename: 'ShoppingListItem',
    id,
    purchaseInfo: {
      __typename: 'ShoppingListItemPurchaseInfo',
      isPurchased: true,
      movedToPantryAt: null,
      purchaseDate: null,
      purchasedPrice: null,
      purchasedQuantity: null,
      purchasedBy: null,
      ...record,
    },
  });
}

/** A line's row as the device shows it now, its pending writes included. */
export function heldLine(id: string): ShoppingListItemRow | null {
  const [row] =
    heldReplica()?.read(
      `SELECT * FROM ${SHOPPING_LIST_ITEM_TABLE.name} WHERE id = ?`,
      [id],
    ) ?? [];
  return row ? decodeRow(SHOPPING_LIST_ITEM_TABLE, row) : null;
}

/** A list's row as the device shows it now, its pending writes included. */
export function heldList(id: string): ShoppingListRow | null {
  const [row] =
    heldReplica()?.read(
      `SELECT * FROM ${SHOPPING_LIST_TABLE.name} WHERE id = ?`,
      [id],
    ) ?? [];
  return row ? decodeRow(SHOPPING_LIST_TABLE, row) : null;
}

/** The ids of a list's lines on one tab, in the list's order, as shown now. */
export const heldLineIds = (listId: string, isPurchased: boolean): string[] =>
  (
    heldReplica()?.read(
      `SELECT id FROM ${SHOPPING_LIST_ITEM_TABLE.name} WHERE listId = ? AND isPurchased = ? ORDER BY sortOrder, id`,
      [listId, isPurchased ? 1 : 0],
    ) ?? []
  ).map(({ id }) => String(id));

/** Two of milk, open on list-1, as the list hands a line to a sheet. */
export const displayedLine = (
  overrides: Partial<ShoppingListItemDisplayFragment> = {},
): ShoppingListItemDisplayFragment => ({
  __typename: 'ShoppingListItem',
  id: 'line-1',
  shoppingList: { __typename: 'ShoppingList', id: 'list-1' },
  itemName: 'Milk',
  quantity: 2,
  quantityInput: '2',
  version: 3,
  updatedAt: '2025-01-01T00:00:00.000Z',
  category: 'Dairy',
  notes: null,
  unitName: null,
  sortOrder: 'aaa',
  purchaseInfo: {
    __typename: 'ShoppingListItemPurchaseInfo',
    movedToPantryAt: null,
    isPurchased: false,
  },
  unit: null,
  item: null,
  ...overrides,
});
