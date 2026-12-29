/**
 * A queued write replays as its canonical mutation, safe to send again
 * (sous-chef-api `docs/api/offline-sync.md`); registered operations restate what
 * the device knows better at replay, and totals count on the day it runs.
 */
import { Kind } from 'graphql';
import type { OperationVariables } from '@apollo/client';
import { REPLAY_PREPARATIONS } from './preparationRegistry';
import {
  asQueued,
  captureUnitSymbols,
  type ReplayContext,
} from './replayPreparation';
import { restatedVersions } from './queuedSubject';
import type { QueuedMutation, ReplayInputs } from './types';
import { versionOf } from '#apollo/utils/returnedVersion';
import { heldReplicaWrites } from '#replica/heldReplica';
import { todayKey } from '#utils/dateUtils';

/**
 * queueLink's "replay-safe without an explicit `context.localFirst` opt-in"
 * half of the allowlist.
 */
export function hasReplayPreparation(operationName: string): boolean {
  return REPLAY_PREPARATIONS[operationName] != null;
}

/**
 * What a registered write's replay will read, taken as it is queued. Undefined
 * when there is nothing.
 */
export function captureReplayInputs(
  mutation: QueuedMutation,
): ReplayInputs | undefined {
  if (!hasReplayPreparation(mutation.operationName)) return undefined;
  const inputs = captureUnitSymbols(mutation);
  return Object.keys(inputs).length > 0 ? inputs : undefined;
}

/** `mutation` as it goes out with `variables`, which its key then stands for. */
export const goingOutAs = (
  mutation: QueuedMutation,
  variables: OperationVariables,
): QueuedMutation =>
  mutation.pendingWrite
    ? { ...mutation, sent: { key: mutation.pendingWrite.id, variables } }
    : mutation;

/**
 * The input its key may stand with at the server, which refuses any other under
 * it (`OPERATION_ID_REUSED`). A write given a new key, as a narrowed one is,
 * never went out under it.
 */
export const heldAsSent = ({
  sent,
  pendingWrite,
}: QueuedMutation): OperationVariables | undefined =>
  sent && sent.key === pendingWrite?.id ? sent.variables : undefined;

/**
 * A change the person sent again, on each row as the server last stated it to
 * this device: at the version it was refused with, it is refused again.
 */
function atHeldVersions(mutation: QueuedMutation): QueuedMutation {
  if (!mutation.overwrites) return mutation;
  const rows = heldReplicaWrites();
  const input = restatedVersions(mutation, (rowId, version) =>
    Math.max(version, versionOf(rows?.heldRow(rowId, null)) ?? version),
  );
  return input
    ? { ...mutation, variables: { ...mutation.variables, input } }
    : mutation;
}

/** The variables a queued write replays with, against its own document. */
export async function prepareReplay(
  mutation: QueuedMutation,
  context: ReplayContext,
): Promise<OperationVariables> {
  const prepare = REPLAY_PREPARATIONS[mutation.operationName] ?? asQueued;
  return withReplayDay(
    mutation,
    heldAsSent(mutation) ?? (await prepare(atHeldVersions(mutation), context)),
  );
}

/**
 * `$today` only dates what the response reads back (`stockToConfirm`), so a
 * replay reads back on the day it runs, whatever day it was queued.
 */
function withReplayDay(
  mutation: QueuedMutation,
  variables: OperationVariables,
): OperationVariables {
  const declares = mutation.mutation.definitions.some(
    definition =>
      definition.kind === Kind.OPERATION_DEFINITION &&
      definition.variableDefinitions?.some(
        variable => variable.variable.name.value === 'today',
      ),
  );
  return declares ? { ...variables, today: todayKey() } : variables;
}
