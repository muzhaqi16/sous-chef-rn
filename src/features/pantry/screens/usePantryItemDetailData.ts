import { skipToken, useQuery } from '@apollo/client/react';
import { PANTRY_ITEM_TABLE } from '#entities/pantryItem/pantryRows.generated';
import { heldReplica } from '#replica/heldReplica';
import { useRowFragment } from '#replica/useRowFragment';
import { useRowBatches } from '#features/pantry/offline/useRowBatches';
import { useFragmentList } from '#hooks/apollo/useFragmentList';
import { useApolloErrorLogger } from '#hooks/apollo/useApolloErrorLogger';
import { GetPantryItemBatchesDocument } from '#entities/pantryItem/batches.generated';
import { GetPantryItemDocument } from './usePantryItemDetailData.generated';
import {
  PantryItemBatchFragmentDoc,
  type PantryItemBatchFragment,
} from '#entities/pantryItem/batches.generated';
import { PantryItemDetail_PantryItemFragmentDoc } from './PantryItemDetail.generated';
import { PantryItem_ListedFragmentDoc } from '#features/pantry/cache/pantryItemListed.generated';
import { summarizeBatchPricing } from '#features/pantry/utils/summarizeBatchPricing';
import { useIsCreateUnconfirmed } from '#hooks/offline/useIsCreateUnconfirmed';
import { isResourceNotFoundError } from '#features/pantry/utils/notFound';
import { isResourceAccessLostError } from '#utils/errors/graphqlErrors';

/** The detail screen's item, its batches, and what the server says about both. */
export function usePantryItemDetailData(itemId: string) {
  // With the replica open, the stack and its batches are its rows; the read
  // below still asks the server for the recent usage and its verdicts.
  const onRows = heldReplica() !== null;
  // Before its create is acknowledged, a fetch can only answer that the stack
  // does not exist, and never retries. Skipping makes the ack the fetch
  // trigger; the optimistic entity renders meanwhile.
  const isUnconfirmed = useIsCreateUnconfirmed(itemId);

  // This query exists to FETCH and reconcile into the normalized entity the
  // render path below reads; its own `data` is read only for a miss.
  const {
    data: itemData,
    refetch,
    loading: itemLoading,
    error: itemError,
  } = useQuery(
    GetPantryItemDocument,
    isUnconfirmed ? skipToken : { variables: { id: itemId } },
  );

  // No status filter: the derived costs and the expired-batch check both read
  // the whole active set from this one fetch, while the section shows a few.
  // Read off the stack, so it waits for the create's ack as the stack's read
  // does: before it, the server answers the stack null.
  const {
    data: batchesData,
    error: batchesError,
    refetch: refetchBatches,
  } = useQuery(
    GetPantryItemBatchesDocument,
    isUnconfirmed || onRows
      ? skipToken
      : {
          variables: { pantryItemId: itemId },
          // NOT the app-wide `'all'`: a field error nulls the non-null
          // `batchesConnection` and so `pantryItem`, and `'all'` WRITES that
          // null onto `ROOT_QUERY.pantryItem({id})`, which then reads as removed.
          errorPolicy: 'none',
        },
  );
  useApolloErrorLogger(GetPantryItemBatchesDocument, batchesError);

  // Keyed by ENTITY, not by the query result: that is what lets a locally-created
  // item render with no API at all, since `data` is undefined while the query is
  // skipped.
  const livePantryItem = useRowFragment(PANTRY_ITEM_TABLE, {
    fragment: PantryItemDetail_PantryItemFragmentDoc,
    fragmentName: 'PantryItemDetail_pantryItem',
    id: itemId,
  });
  const item = livePantryItem.complete ? livePantryItem.data : null;
  // What a list holds of a stack never opened here, for the screen's fallback.
  const liveListedRow = useRowFragment(PANTRY_ITEM_TABLE, {
    fragment: PantryItem_ListedFragmentDoc,
    fragmentName: 'pantryItem_listed',
    id: itemId,
  });
  const listedRow = liveListedRow.complete ? liveListedRow.data : null;

  // A stack removed elsewhere reads as an explicit null (an older API answered
  // RESOURCE_NOT_FOUND, still read). Trusted only from a settled read once the
  // create is acknowledged; before that it means "not told yet".
  const answeredNoSuchItem =
    !itemLoading && !itemError && !!itemData && itemData.pantryItem === null;
  const deletedOnServer =
    !isUnconfirmed &&
    (answeredNoSuchItem || isResourceNotFoundError(itemError));
  // The stack is there, in a pantry the caller may not view (its home's
  // pantry view is off for them, or they left the home).
  const hiddenFromViewer =
    !isUnconfirmed && isResourceAccessLostError(itemError);
  // A stack merged into another answers as the survivor (USM-3): its id, not
  // this one, is what the screen should show.
  const answered = itemData?.pantryItem;
  const mergedIntoId = answered && answered.id !== itemId ? answered.id : null;

  // Edges arrive masked, and a batch's own edit leaves the query result as it
  // was: each is read live so status/expiresOn reads and BatchSection's
  // sort/filter follow it.
  const batchEntries = useFragmentList({
    fragment: PantryItemBatchFragmentDoc,
    fragmentName: 'PantryItemBatchFragment',
    from:
      batchesData?.pantryItem?.batchesConnection.edges.map(edge => edge.node) ??
      [],
  });
  const rowBatches = useRowBatches(onRows ? itemId : null);
  const batches = onRows
    ? rowBatches
    : batchEntries.filter((b): b is PantryItemBatchFragment => b !== null);

  // Batches are a separate query, so pull-to-refresh must refetch both.
  const refreshAll = async () => {
    if (isUnconfirmed) return;
    await Promise.all([refetch(), ...(onRows ? [] : [refetchBatches()])]);
  };

  return {
    item,
    listedRow,
    batches,
    // Only how to LABEL the item's own money fields — the server derives their
    // values from these same batches.
    batchPricing: summarizeBatchPricing(batches),
    batchTotalCount: onRows
      ? rowBatches.length
      : batchesData?.pantryItem?.batchesConnection.totalCount ?? undefined,
    // The usage ledger is history, read online: none is shown until it answers.
    recentUsage: itemData?.pantryItem?.usageRecordsConnection ?? null,
    deletedOnServer,
    hiddenFromViewer,
    mergedIntoId,
    itemLoading,
    itemError,
    isUnconfirmed,
    refreshAll,
  };
}

export type PantryItemDetailData = ReturnType<typeof usePantryItemDetailData>;
export type PantryItemDetailItem = NonNullable<PantryItemDetailData['item']>;
