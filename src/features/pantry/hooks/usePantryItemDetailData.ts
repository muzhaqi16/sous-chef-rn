import { skipToken, useQuery } from '@apollo/client/react';
import {
  usePantryItemBatches,
  usePantryItemDetail,
  usePantryItemServerChange,
  useStockDays,
} from '#entities/pantryItem/pantryItemData';
import { useUnitIndex } from '#entities/unit/unitData';
import { useRecorderName } from '#features/pantry/hooks/useRecorderName';
import { toUsageRecord } from '#features/pantry/offline/usageLedger';
import { GetPantryItemDocument } from './usePantryItemDetailData.generated';
import { summarizeBatchPricing } from '#features/pantry/utils/summarizeBatchPricing';
import { useIsCreateUnconfirmed } from '#hooks/offline/useIsCreateUnconfirmed';
import { isResourceNotFoundError } from '#features/pantry/offline/notFound';
import { isResourceAccessLostError } from '#apollo/utils/graphqlErrors';
import type { RefreshOutcome } from '#utils/refreshOutcome';

/** The detail screen's item, its batches, and what the server says about both. */
export function usePantryItemDetailData(itemId: string) {
  // The stack and its batches are its rows; the read below asks the server
  // for the recent usage and its verdicts.
  // Before its create is acknowledged, a fetch can only answer that the stack
  // does not exist, and never retries. Skipping makes the ack the fetch
  // trigger; the optimistic entity renders meanwhile.
  const isUnconfirmed = useIsCreateUnconfirmed(itemId);
  const units = useUnitIndex();
  const nameOf = useRecorderName();

  const {
    data: itemData,
    refetch,
    loading: itemLoading,
    error: itemError,
  } = useQuery(
    GetPantryItemDocument,
    isUnconfirmed ? skipToken : { variables: { id: itemId } },
  );

  // A write's answer settles in the rows alone, so what it added to the ledger
  // is read once the server's copy of the stack has moved.
  usePantryItemServerChange(itemId, () => {
    if (!isUnconfirmed) void refetch();
  });

  // Keyed by the row, not by the query result: that is what lets a locally-created
  // item render with no API at all, since `data` is undefined while the query is
  // skipped.
  const item = usePantryItemDetail(itemId);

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

  const batches = usePantryItemBatches(itemId);
  const days = useStockDays(itemId);

  // The usage ledger is history, read online: none is shown until it answers.
  const usage = itemData?.pantryItem?.usageRecordsConnection;
  const history = {
    records: (usage?.edges ?? []).map(({ node }) =>
      toUsageRecord(node, { stack: item, units, nameOf }),
    ),
    totalCount: usage?.totalCount ?? 0,
  };

  const refreshAll = async (): Promise<RefreshOutcome | null> => {
    if (isUnconfirmed) return null;
    return refetch();
  };

  return {
    item,
    /** The day it was added, or added again after it had run out. */
    stockedAt: days?.stockedAt ?? item?.createdAt ?? null,
    batches,
    // Only how to LABEL the item's own money fields — the server derives their
    // values from these same batches.
    batchPricing: summarizeBatchPricing(batches),
    batchTotalCount: batches.length,
    history,
    deletedOnServer,
    hiddenFromViewer,
    mergedIntoId,
    itemLoading,
    loadFailed: itemError !== undefined,
    isUnconfirmed,
    refreshAll,
  };
}

export type PantryItemDetailData = ReturnType<typeof usePantryItemDetailData>;
