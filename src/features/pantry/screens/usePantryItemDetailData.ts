import { skipToken, useQuery } from '@apollo/client/react';
import {
  usePantryItemBatches,
  usePantryItemDetail,
} from '#entities/pantryItem/pantryItemData';
import type { UsageRecord } from '#features/pantry/types';
import { GetPantryItemDocument } from './usePantryItemDetailData.generated';
import { summarizeBatchPricing } from '#features/pantry/utils/summarizeBatchPricing';
import { useIsCreateUnconfirmed } from '#hooks/offline/useIsCreateUnconfirmed';
import { isResourceNotFoundError } from '#features/pantry/offline/notFound';
import { isResourceAccessLostError } from '#apollo/utils/graphqlErrors';
import { useUnitIndex } from '#entities/unit/unitData';
import { heldEntry } from '#utils/heldEntry';
import type { RefreshOutcome } from '#utils/refreshOutcome';

/** The stack's latest uses, and how many it has in all. */
interface RecentUsage {
  readonly edges: readonly { readonly node: UsageRecord }[];
  readonly totalCount: number | null;
}

/** The detail screen's item, its batches, and what the server says about both. */
export function usePantryItemDetailData(itemId: string) {
  // The stack and its batches are its rows; the read below asks the server
  // for the recent usage and its verdicts.
  // Before its create is acknowledged, a fetch can only answer that the stack
  // does not exist, and never retries. Skipping makes the ack the fetch
  // trigger; the optimistic entity renders meanwhile.
  const isUnconfirmed = useIsCreateUnconfirmed(itemId);
  const units = useUnitIndex();

  const {
    data: itemData,
    refetch,
    loading: itemLoading,
    error: itemError,
  } = useQuery(
    GetPantryItemDocument,
    isUnconfirmed ? skipToken : { variables: { id: itemId } },
  );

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

  // The usage ledger is history, read online: none is shown until it answers.
  const usage = itemData?.pantryItem?.usageRecordsConnection;
  const recentUsage: RecentUsage | null = usage
    ? {
        totalCount: usage.totalCount,
        edges: usage.edges.map(({ node }) => ({
          node: {
            ...node,
            quantityUsed: node.quantityUsed.value,
            usageUnit: heldEntry(units, node.quantityUsed.unit),
          },
        })),
      }
    : null;

  const refreshAll = async (): Promise<RefreshOutcome | null> => {
    if (isUnconfirmed) return null;
    return refetch();
  };

  return {
    item,
    batches,
    // Only how to LABEL the item's own money fields — the server derives their
    // values from these same batches.
    batchPricing: summarizeBatchPricing(batches),
    batchTotalCount: batches.length,
    recentUsage,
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
