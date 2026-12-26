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
import type { QueuedMutation, ReplayInputs } from './types';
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

/**
 * Whether its key may stand at the server with the input it went out with: the
 * API refuses other input under a key (`OPERATION_ID_REUSED`). A write given a
 * new key, as a narrowed one is, never went out under it.
 */
const mayBeHeldAsSent = ({ sentUnder, pendingWrite }: QueuedMutation) =>
  sentUnder !== undefined && sentUnder === pendingWrite?.id;

/** The variables a queued write replays with, against its own document. */
export async function prepareReplay(
  mutation: QueuedMutation,
  context: ReplayContext,
): Promise<OperationVariables> {
  const prepare =
    (mayBeHeldAsSent(mutation) && !context.unitsRefreshed
      ? undefined
      : REPLAY_PREPARATIONS[mutation.operationName]) ?? asQueued;
  return withReplayDay(mutation, await prepare(mutation, context));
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
