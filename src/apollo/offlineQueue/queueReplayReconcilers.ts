import { errorService } from '#services/errorService';
import {
  CONVERGED_REPLAYS,
  GONE_REPLAYS,
  MERGE_REPORTERS,
  MERGED_QUANTITY_OVERWRITES,
  REFUSED_ROW_NARROWERS,
  REPLAY_RECONCILERS,
} from './replayRegistry';
import { failedPlaces } from './failedElements';
import { isRecord } from '#utils/isRecord';
import type { OperationVariables } from '@apollo/client';
import { getApolloClient } from '#apollo/clientRegistry';
import type {
  NarrowedEntry,
  QueuedMutation,
  ReplayReconcilerTable,
  RowAdoption,
} from './types';

/**
 * Never throws: a reconciliation failure must not turn a replay the server
 * accepted into a queue failure that then withdraws the change. Returns
 * whether `table` lists the operation.
 */
function runReconciler(
  table: ReplayReconcilerTable,
  operationName: string,
  variables: OperationVariables,
  data: unknown,
  adopt?: (adoption: RowAdoption) => void,
): boolean {
  const reconcile = table[operationName];
  if (!reconcile) return false;
  const client = getApolloClient();
  if (!client) return true;
  try {
    reconcile(client.cache, variables, data, adopt);
  } catch (error) {
    errorService.reportError(error, {
      operation: `Queue replay reconciliation failed for ${operationName}`,
    });
  }
  return true;
}

/** A create the server merged is reported through `adopt`. */
export function reconcileReplaySuccess(
  operationName: string,
  variables: OperationVariables,
  data: unknown,
  adopt?: (adoption: RowAdoption) => void,
): void {
  runReconciler(REPLAY_RECONCILERS, operationName, variables, data, adopt);
}

/** A write answered online that the server merged is reported through `adopt`. */
export function reportMergedRow(
  operationName: string,
  variables: OperationVariables,
  data: unknown,
  adopt: (adoption: RowAdoption) => void,
): void {
  runReconciler(MERGE_REPORTERS, operationName, variables, data, adopt);
}

/**
 * Settles a replay answered "not found" whose operation lists that as moot.
 * Returns false when the operation does not, so the refusal stands.
 */
export const settleGoneReplay = (
  operationName: string,
  variables: OperationVariables,
): boolean => runReconciler(GONE_REPLAYS, operationName, variables, undefined);

/**
 * Settles what a replay an earlier send already committed would have settled
 * outside the cache, such as a saved receipt's check-in; its answer is lost.
 */
export const settleConvergedReplay = (
  operationName: string,
  variables: OperationVariables,
): void => {
  runReconciler(CONVERGED_REPLAYS, operationName, variables, undefined);
};

/** The refused rows of a batch answer, as the entry they become. */
export const narrowToRefusedRows = (
  mutation: QueuedMutation,
  payload: unknown,
): NarrowedEntry | null => narrowToPlaces(mutation, failedPlaces(payload));

/**
 * A batch's elements at `places`, as the entry they become; null where the
 * operation keeps the entry whole or the narrowing failed.
 */
export function narrowToPlaces(
  mutation: QueuedMutation,
  places: ReadonlySet<number>,
): NarrowedEntry | null {
  const narrow = REFUSED_ROW_NARROWERS[mutation.operationName];
  if (!narrow) return null;
  try {
    return narrow(mutation, places);
  } catch (error) {
    errorService.reportError(error, {
      operation: `Queue batch narrowing failed for ${mutation.operationName}`,
    });
    return null;
  }
}

/** Whether a queued write overwrites the quantity a merged create combined. */
export const overwritesMergedQuantity = ({
  operationName,
  variables,
}: {
  operationName: string;
  variables: OperationVariables;
}): boolean => {
  const overwrites = MERGED_QUANTITY_OVERWRITES[operationName];
  const input: unknown = variables.input;
  return overwrites !== undefined && isRecord(input) && overwrites(input);
};
