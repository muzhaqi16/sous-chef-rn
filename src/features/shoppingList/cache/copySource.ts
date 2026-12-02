/**
 * The cache read behind every list copy: `listFromTemplate` and
 * `nextRecurringList` both start from one of these.
 */

import type { ApolloCache, ApolloClient } from '@apollo/client';
import {
  CopySource_ShoppingListFragmentDoc,
  type CopySource_ShoppingListFragment,
} from '#features/shoppingList/cache/copySource.generated';
import {
  GetShoppingListDetailsDocument,
  GetShoppingListItemsFilteredDocument,
  type GetShoppingListItemsFilteredQuery,
  type GetShoppingListItemsFilteredQueryVariables,
} from '#features/shoppingList/graphql/shoppingList.generated';
import { hydrateListShard } from '#features/shoppingList/offline/listShards';
import { fetchPage, type PagedQuery } from '#hooks/utils/fetchPage';
import type {
  CopyableLine,
  CopyableList,
} from '#features/shoppingList/utils/listFromTemplate';
import { errorService } from '#services/errorService';
import {
  SHOPPING_LIST_ITEM_TABLE,
  SHOPPING_LIST_TABLE,
} from '#entities/shoppingList/listRows.generated';
import { heldReplica } from '#replica/heldReplica';
import type { RowStore } from '#replica/rowStore';
import { decodeRow } from '#replica/rowTables';
import { useStore } from '#store';
import { isApiUnavailable } from '#store/slices/networkSlice';
import {
  coverageOf,
  leastCoverage,
  type CollectionCoverage,
} from '#utils/connectionUtils';

/**
 * Lines read per purchase state. `first` is not a keyArg on
 * `ShoppingList.itemsConnection`, so the read returns every line the device
 * holds; this only bounds a page when the rest is loaded.
 */
export const COPYABLE_ITEM_LIMIT = 100;

/** Pages per purchase state: far past any real list, and no broken cursor loops. */
const MAX_PAGES = 10;

/** A copy's source: the list only when the device holds every line of it. */
export type CopySource =
  | { coverage: 'complete'; list: CopyableList }
  | { coverage: Exclude<CollectionCoverage, 'complete'> };

/**
 * The list a copy starts from, as the device holds it. A list stored on the
 * device but not read since launch is put back in memory first. One it holds
 * only part of comes back without its lines: a partial copy is worse than none.
 */
export function readCopyableList(cache: ApolloCache, id: string): CopySource {
  const store = heldReplica();
  if (store) return heldCopyableList(store, id);
  const cacheId = cache.identify({ __typename: 'ShoppingList', id });
  if (!cacheId) return { coverage: 'none' };
  hydrateListShard(cache, id);

  let source;
  try {
    source = cache.readFragment<CopySource_ShoppingListFragment>({
      id: cacheId,
      fragment: CopySource_ShoppingListFragmentDoc,
      fragmentName: 'copySource_shoppingList',
      variables: { copyableItemLimit: COPYABLE_ITEM_LIMIT },
      optimistic: true,
    });
  } catch (error) {
    errorService.reportError(error, { operation: 'Read copyable list' });
  }
  if (!source) return { coverage: 'none' };

  const coverage = leastCoverage(
    coverageOf(source.unpurchasedLines),
    coverageOf(source.purchasedLines),
  );
  if (coverage !== 'complete') return { coverage };

  return {
    coverage,
    list: {
      id: source.id,
      name: source.name,
      description: source.description,
      budgetAmount: source.budgetAmount,
      tags: source.tags,
      homeId: source.homeId,
      lines: [
        ...source.unpurchasedLines.edges,
        ...source.purchasedLines.edges,
      ].map(edge => toLine(edge.node)),
    },
  };
}

/**
 * The list a copy starts from, as the replica holds it: whole once the feed
 * has read it in full (it holds a position), its lines to buy first.
 */
function heldCopyableList(store: RowStore, id: string): CopySource {
  const [row] = store.read(
    `SELECT * FROM ${SHOPPING_LIST_TABLE.name} WHERE id = ?`,
    [id],
  );
  if (!row) return { coverage: 'none' };
  const readInFull =
    store.read('SELECT 1 AS held FROM sync_cursor WHERE scope_id = ?', [id])
      .length > 0;
  if (!readInFull) return { coverage: 'partial' };
  const list = decodeRow(SHOPPING_LIST_TABLE, row);
  const lines = store
    .read(
      `SELECT * FROM ${SHOPPING_LIST_ITEM_TABLE.name} WHERE listId = ? ORDER BY isPurchased, sortOrder, id`,
      [id],
    )
    .map(line => decodeRow(SHOPPING_LIST_ITEM_TABLE, line));
  return {
    coverage: 'complete',
    list: {
      id: list.id,
      name: list.name,
      description: list.description,
      budgetAmount: list.budgetAmount,
      tags: list.tags,
      homeId: list.homeId,
      lines: lines.map(line => ({
        id: line.id,
        itemName: line.itemName,
        quantity: line.quantity,
        quantityInput: line.quantityInput,
        category: line.category,
        notes: line.notes,
        unitName: line.unitName,
        unitId: line.unit?.id,
        itemId: line.item?.id,
        sortOrder: line.sortOrder,
      })),
    },
  };
}

/**
 * {@link readCopyableList}, after loading what the device lacks while the API
 * can be reached: the list's own fields (the template picker lists none of
 * them) and its lines. They load through the list screen's own queries, so
 * they land whole for every reader of the list.
 */
export async function loadCopyableList(
  client: ApolloClient,
  id: string,
): Promise<CopySource> {
  const held = readCopyableList(client.cache, id);
  // The replica reads a list in full through the feed, never a query of its own.
  if (
    held.coverage === 'complete' ||
    isApiUnavailable(useStore.getState()) ||
    heldReplica()
  ) {
    return held;
  }
  await Promise.all([
    loadList(client, id),
    loadLines(client, id, false),
    loadLines(client, id, true),
  ]);
  return readCopyableList(client.cache, id);
}

/** The list's details, answered from the cache when the device holds them. */
async function loadList(client: ApolloClient, id: string): Promise<void> {
  try {
    await client.query({
      query: GetShoppingListDetailsDocument,
      variables: { id },
      errorPolicy: 'none',
    });
  } catch (error) {
    errorService.reportError(error, { operation: 'Load copyable list' });
  }
}

interface LinesPage {
  hasNextPage: boolean;
  endCursor?: string | null;
}

/** Every page of one purchase state, from its first; a failed page stops it. */
async function loadLines(
  client: ApolloClient,
  id: string,
  isPurchased: boolean,
): Promise<void> {
  let after: string | null = null;
  for (let page = 0; page < MAX_PAGES; page++) {
    const loaded = await pageOfLines(client, { id, isPurchased }, after);
    const next = loaded?.hasNextPage ? loaded.endCursor : null;
    if (!next || next === after) return;
    after = next;
  }
}

/** Where the lines stand after the page past `after`, or null when it failed. */
async function pageOfLines(
  client: ApolloClient,
  lines: { id: string; isPurchased: boolean },
  after: string | null,
): Promise<LinesPage | null> {
  const list: PagedQuery<
    GetShoppingListItemsFilteredQuery,
    GetShoppingListItemsFilteredQueryVariables
  > = {
    query: GetShoppingListItemsFilteredDocument,
    variables: { ...lines, first: COPYABLE_ITEM_LIMIT },
  };
  try {
    const result = await fetchPage(client, list, after ? { after } : {});
    return result.data.shoppingList?.itemsConnection.pageInfo ?? null;
  } catch (error) {
    errorService.reportError(error, { operation: 'Load copyable list' });
    return null;
  }
}

type CachedLine =
  CopySource_ShoppingListFragment['unpurchasedLines']['edges'][number]['node'];

const toLine = (node: CachedLine): CopyableLine => ({
  id: node.id,
  itemName: node.itemName,
  quantity: node.quantity,
  quantityInput: node.quantityInput,
  category: node.category,
  notes: node.notes,
  unitName: node.unitName,
  unitId: node.unit?.id,
  itemId: node.item?.id,
  sortOrder: node.sortOrder,
});
