/**
 * Answers "does this pantry already stock that item?" from the cache, so an add
 * does not have to reach the server to find out. Offline the server cannot
 * answer at all, and its refusal carries no usable ids on the replay path.
 */
import type { ApolloCache } from '@apollo/client';
import { logger } from '#utils/environment';
import { UnitType } from '#graphql/generated/schemaTypes';
import { PANTRY_ITEM_TABLE } from '#entities/pantryItem/pantryRows.generated';
import { heldReplica } from '#replica/heldReplica';
import type { RowStore } from '#replica/rowStore';
import { decodeRow } from '#replica/rowTables';
import { readRowFragment } from '#replica/useRowFragment';
import {
  FindCachedPantryItemDuplicate_PantryFragmentDoc,
  ReadStackUnit_PantryItemFragmentDoc,
} from './pantryCacheReaders.generated';

/** The matched row, plus what an optimistic restock needs to bump it locally. */
export interface CachedPantryItemDuplicate {
  existingPantryItemId: string;
  existingPantryItemIds: string[];
  quantity: number | null;
}

const isStoreRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

const normalizeName = (name: string | null | undefined): string =>
  (name ?? '').trim().toLowerCase();

/**
 * `{ __ref: 'Item:abc' }` or an embedded `{ id: 'abc' }` → `{ id: 'abc' }`.
 * `toReference(item, true)` leaves a re-merged row's nested objects embedded,
 * so reading only references misses a record that is present.
 */
const refId = (value: unknown): { id: string } | null => {
  if (!isStoreRecord(value)) return null;
  if (typeof value.__ref === 'string') {
    return { id: value.__ref.split(':')[1] ?? '' };
  }
  return typeof value.id === 'string' ? { id: value.id } : null;
};

type CachedNode = {
  id: string;
  itemName: string | null;
  quantity: number | null;
  createdAt: string | null;
  item: { id: string } | null;
  unit: { id: string } | null;
};

/**
 * Every cached `itemsConnection` variant, whatever key. Reads the store direct:
 * server mode keys on the live filter and sort, which no fragment can name.
 */
function scanCachedPantryItems(
  cache: ApolloCache,
  pantryCacheId: string,
): CachedNode[] {
  let store;
  try {
    store = cache.extract();
  } catch (error) {
    logger.warn(
      'Pantry duplicate pre-check could not extract the cache:',
      error,
    );
    return [];
  }
  if (!isStoreRecord(store)) return [];

  const pantry = store[pantryCacheId];
  if (!isStoreRecord(pantry)) return [];

  const nodes: CachedNode[] = [];
  for (const [field, value] of Object.entries(pantry)) {
    if (!field.startsWith('itemsConnection')) continue;
    const edges = (value as { edges?: unknown[] } | null)?.edges;
    if (!Array.isArray(edges)) continue;

    for (const edge of edges) {
      const ref = (edge as { node?: { __ref?: string } } | null)?.node?.__ref;
      const node = ref ? store[ref] : undefined;
      if (!isStoreRecord(node)) continue;
      nodes.push({
        id: node.id as string,
        itemName: (node.itemName as string | null) ?? null,
        quantity: (node.quantity as number | null) ?? null,
        createdAt: (node.createdAt as string | null) ?? null,
        item: refId(node.item),
        unit: refId(node.unit),
      });
    }
  }
  return nodes;
}

/** The pantry's stacks as the replica holds them, while it is open. */
const heldPantryItems = (store: RowStore, pantryId: string): CachedNode[] =>
  store
    .read(`SELECT * FROM ${PANTRY_ITEM_TABLE.name} WHERE pantryId = ?`, [
      pantryId,
    ])
    .map(row => {
      const stack = decodeRow(PANTRY_ITEM_TABLE, row);
      return {
        id: stack.id,
        itemName: stack.itemName,
        quantity: stack.quantity,
        createdAt: stack.createdAt,
        item: { id: stack.item.id },
        unit: { id: stack.unit.id },
      };
    });

/** Oldest first, a row with no creation time last; ISO times order as text. */
const byOldest = (a: CachedNode, b: CachedNode): number => {
  if (a.createdAt === b.createdAt) return 0;
  if (a.createdAt === null) return 1;
  if (b.createdAt === null) return -1;
  return a.createdAt < b.createdAt ? -1 : 1;
};

/**
 * The server's key is `(pantryId, itemId, unitId)` among active rows;
 * `itemName` stands in for the details form, which has no catalog id, and only
 * drives a prompt. No `unitId` matches any unit, the oldest stack first.
 */
export function findCachedPantryItemDuplicate(
  cache: ApolloCache,
  pantryId: string | null | undefined,
  match: {
    itemId?: string | null;
    itemName?: string | null;
    unitId?: string | null;
  },
): CachedPantryItemDuplicate | null {
  const itemId = match.itemId ?? null;
  const unitId = match.unitId ?? null;
  const itemName = normalizeName(match.itemName);
  if (!itemId && !itemName) return null;

  for (const node of cachedPantryItems(cache, pantryId).sort(byOldest)) {
    // An id match is authoritative; the name match only runs when the caller
    // has no catalog id to offer.
    const matched = itemId
      ? node.item?.id === itemId
      : normalizeName(node.itemName) === itemName;
    if (matched && (!unitId || node.unit?.id === unitId)) {
      return {
        existingPantryItemId: node.id,
        existingPantryItemIds: [node.id],
        quantity: node.quantity,
      };
    }
  }

  return null;
}

/** The pantry's cached rows, from the client-mode key or any server-mode one. */
function cachedPantryItems(
  cache: ApolloCache,
  pantryId: string | null | undefined,
): CachedNode[] {
  if (!pantryId) return [];
  const store = heldReplica();
  if (store) return heldPantryItems(store, pantryId);
  const pantryCacheId = cache.identify({ __typename: 'Pantry', id: pantryId });
  if (!pantryCacheId) return [];

  // Plain statements only in the try body: a value block inside one bails the
  // React Compiler out of the whole function.
  let pantry;
  try {
    // Args UNDEFINED on purpose: client mode stores `itemsConnection:{}`.
    pantry = cache.readFragment({
      id: pantryCacheId,
      fragment: FindCachedPantryItemDuplicate_PantryFragmentDoc,
      variables: { itemsFilter: undefined, itemsOrderBy: undefined },
      optimistic: true,
    });
  } catch (error) {
    logger.warn('Pantry duplicate pre-check could not read the cache:', error);
  }

  const edges = pantry?.itemsConnection.edges;
  // A client-mode miss is not "no duplicate": in server mode the rows are
  // cached under the live filter and sort, a key this fragment cannot name.
  return edges
    ? edges.map(edge => edge.node)
    : scanCachedPantryItems(cache, pantryCacheId);
}

export interface StackUnit {
  id: string;
  type: UnitType;
}

/** The unit a cached stack is counted in; null when the cache holds none. */
export function readStackUnit(
  cache: ApolloCache,
  pantryItemId: string,
): StackUnit | null {
  const stack = readRowFragment(cache, PANTRY_ITEM_TABLE, {
    fragment: ReadStackUnit_PantryItemFragmentDoc,
    fragmentName: 'readStackUnit_pantryItem',
    id: pantryItemId,
  });
  return stack?.unit ?? null;
}

/**
 * The unit the pantry holds `itemId` in, a counted stack first: an item can be
 * held both by the carton and in mL. Null when the cache holds no stack of it.
 */
export function readHeldStackUnit(
  cache: ApolloCache,
  pantryId: string | null | undefined,
  itemId: string,
): StackUnit | null {
  const units = cachedPantryItems(cache, pantryId)
    .filter(node => node.item?.id === itemId)
    .map(node => readStackUnit(cache, node.id))
    .filter(unit => unit !== null);
  return units.find(unit => unit.type === UnitType.Count) ?? units[0] ?? null;
}
