/**
 * The cache read behind every list copy: `listFromTemplate` and
 * `nextRecurringList` both start from one of these.
 */

import type { ApolloCache, ApolloClient } from '@apollo/client';
import {
  CopyableShoppingListFragmentDoc,
  type CopyableShoppingListFragment,
} from '#features/shoppingList/graphql/shoppingListFragments.generated';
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
  const cacheId = cache.identify({ __typename: 'ShoppingList', id });
  if (!cacheId) return { coverage: 'none' };
  hydrateListShard(cache, id);

  let source;
  try {
    source = cache.readFragment<CopyableShoppingListFragment>({
      id: cacheId,
      fragment: CopyableShoppingListFragmentDoc,
      fragmentName: 'CopyableShoppingListFragment',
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
  if (held.coverage === 'complete' || isApiUnavailable(useStore.getState())) {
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
  CopyableShoppingListFragment['unpurchasedLines']['edges'][number]['node'];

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
