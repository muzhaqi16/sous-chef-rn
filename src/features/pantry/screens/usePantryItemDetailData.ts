import { skipToken, useQuery } from '@apollo/client/react';
import { PANTRY_ITEM_TABLE } from '#entities/pantryItem/pantryRows.generated';
import { useRowFragment } from '#replica/useRowFragment';
import { useRowBatches } from '#features/pantry/offline/useRowBatches';
import { GetPantryItemDocument } from './usePantryItemDetailData.generated';
import { PantryItemDetail_PantryItemFragmentDoc } from './PantryItemDetail.generated';
import { PantryItem_ListedFragmentDoc } from '#features/pantry/cache/pantryItemListed.generated';
import { summarizeBatchPricing } from '#features/pantry/utils/summarizeBatchPricing';
import { useIsCreateUnconfirmed } from '#hooks/offline/useIsCreateUnconfirmed';
import { isResourceNotFoundError } from '#features/pantry/utils/notFound';
import { isResourceAccessLostError } from '#utils/errors/graphqlErrors';

/** The detail screen's item, its batches, and what the server says about both. */
export function usePantryItemDetailData(itemId: string) {
  // The stack and its batches are its rows; the read below asks the server
  // for the recent usage and its verdicts.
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
  // NOT_FOUND, still read). Trusted only from a settled read once the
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

  const batches = useRowBatches(itemId);

  const refreshAll = async () => {
    if (isUnconfirmed) return;
    await refetch();
  };

  return {
    item,
    listedRow,
    batches,
    // Only how to LABEL the item's own money fields — the server derives their
    // values from these same batches.
    batchPricing: summarizeBatchPricing(batches),
    batchTotalCount: batches.length,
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
