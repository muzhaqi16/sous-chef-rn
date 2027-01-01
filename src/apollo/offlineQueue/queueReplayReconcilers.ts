import { errorService } from '#services/errorService';
import {
  CONVERGED_REPLAYS,
  FOLLOW_UPS,
  GONE_REPLAYS,
  MERGE_REPORTERS,
  MERGED_QUANTITY_OVERWRITES,
  REFUSED_ROW_NARROWERS,
  REPLAY_RECONCILERS,
} from './replayRegistry';
import { refusedElementsOf } from '#apollo/utils/mutationPayload';
import { nameOfEntry } from './changeName';
import { deletesItsSubject } from './queuedSubject';
import { isRecord } from '#utils/isRecord';
import type { OperationVariables } from '@apollo/client';
import type { PendingWrite } from '#replica/pendingWrite';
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
  waiting?: readonly PendingWrite[],
): boolean {
  const reconcile = table[operationName];
  if (!reconcile) return false;
  const client = getApolloClient();
  if (!client) return true;
  try {
    reconcile(client.cache, variables, data, adopt, waiting);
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
  waiting?: readonly PendingWrite[],
): void {
  runReconciler(
    REPLAY_RECONCILERS,
    operationName,
    variables,
    data,
    adopt,
    waiting,
  );
}

/** A write answered online that the server merged is reported through `adopt`. */
export function reportMergedRow(
  operationName: string,
  variables: OperationVariables,
  data: unknown,
  adopt: (adoption: RowAdoption) => void,
  waiting: readonly PendingWrite[],
): void {
  runReconciler(
    MERGE_REPORTERS,
    operationName,
    variables,
    data,
    adopt,
    waiting,
  );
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
): NarrowedEntry | null =>
  narrowToPlaces(
    mutation,
    new Set(
      refusedElementsOf(payload, { removal: deletesItsSubject(mutation) }).map(
        ({ at }) => at,
      ),
    ),
  );

/**
 * What `leaves` makes of `entry`, named for what it changes; null for nothing
 * left. Never throws: a failure is reported, and nothing is taken as left.
 */
function entryLeftOf(
  entry: QueuedMutation,
  what: string,
  leaves: () => NarrowedEntry | null,
): NarrowedEntry | null {
  try {
    const left = leaves();
    const client = getApolloClient();
    if (!left || !client) return left;
    const { name: _whole, ...rest } = entry;
    const name = nameOfEntry(client.cache, {
      ...rest,
      ...left,
      mutation: left.mutation ?? entry.mutation,
    });
    return name ? { ...left, name } : left;
  } catch (error) {
    errorService.reportError(error, {
      operation: `Queue ${what} failed for ${entry.operationName}`,
    });
    return null;
  }
}

/**
 * A batch's elements at `places`, as the entry they become; null where the
 * operation keeps the entry whole or the narrowing failed.
 */
export function narrowToPlaces(
  entry: QueuedMutation,
  places: ReadonlySet<number>,
): NarrowedEntry | null {
  const narrow = REFUSED_ROW_NARROWERS[entry.operationName];
  return narrow
    ? entryLeftOf(entry, 'batch narrowing', () => narrow(entry, places))
    : null;
}

/**
 * What an answer leaves to send of what `entry` asked, given the other writes
 * still `waiting` to land.
 */
export function followUpOf(
  entry: QueuedMutation,
  data: unknown,
  waiting: readonly PendingWrite[],
): NarrowedEntry | null {
  const followUp = FOLLOW_UPS[entry.operationName];
  return followUp
    ? entryLeftOf(entry, 'follow-up', () => followUp(entry, data, waiting))
    : null;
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
