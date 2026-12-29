import { ApolloLink, Observable, type DefaultContext } from '@apollo/client';
import { getMainDefinition } from '@apollo/client/utilities';
import { Kind, OperationTypeNode, type DocumentNode } from 'graphql';
import { generateId } from '#utils/generateId';
import { logger } from '#utils/environment';
import { Telemetry } from '#services/telemetry';
import { isNetworkError } from '#utils/isNetworkError';
import { isGatewayFault, isServerFault } from '#apollo/utils/isServerFault';
import { serverWait } from '#apollo/utils/rateLimit';
import { signedInUserId, usesWithoutAccount } from '#store/accessors';
import {
  apiReachability,
  isApiOutOfReach,
  shouldTreatAsOffline,
} from '#store/networkAccessors';
import { apiReachabilityBreaker } from '#apollo/links/apiReachabilityBreaker';
import { queueStore } from './queueStore';
import { queueManager } from './queueManager';
import {
  captureReplayInputs,
  goingOutAs,
  hasReplayPreparation,
} from './prepareReplay';
import {
  dependencyIdsOf,
  holdsBack,
  queuedSubject,
  subjectTypeOf,
} from './queuedSubject';
import { nameOfChange, nameOfHeldRow, nameOfRows } from './changeName';
import { OfflineRejectedError } from './OfflineRejectedError';
import { QUEUE_FULL_CODE, QueueCapacityError } from './types';
import type { QueuedMutation } from './types';
import { QueueStatus } from './types';
import {
  pendingWritesOf,
  type PendingWrites,
} from '#apollo/pendingWrites/pendingWrites';
import { onlineWriteNeed } from '#apollo/pendingWrites/onlineWriteRegistry';

/**
 * Rides the queued result as `extensions.queuedReason` so `networkStatusLink`
 * can tell a REAL failure (`'network-error'` or `'gateway-fault'`, evidence the
 * API is unreachable) from one request breaking (`'server-fault'`) and from a
 * preemptive queue decision, which never touched the wire.
 */
export type QueuedReason =
  | 'offline'
  | 'api-unreachable'
  | 'network-error'
  | 'gateway-fault'
  | 'server-fault'
  | 'asked-to-wait'
  | 'behind-queued';

/** Identity and session writes: never queued, even offline. */
const isNeverQueued = (operationName: string | null | undefined): boolean => {
  const need = onlineWriteNeed(operationName);
  return need === 'identity' || need === 'session';
};

/**
 * Intercepts mutations and queues them for replay, but only those on the
 * `replayable` allowlist below: queuing anything else would toast a failure and
 * then ghost-execute the change on reconnect. A re-sent create is safe — its
 * client-minted CUID2 primary key resolves server-side to the same row.
 */
export const createQueueLink = () => {
  return new ApolloLink((operation, forward) => {
    if (!isMutation(operation)) {
      return forward(operation);
    }

    // `skipQueueLink` is how a replay avoids re-queuing itself.
    if (operation.getContext().skipQueueLink) {
      return forward(operation);
    }

    const need = onlineWriteNeed(operation.operationName);
    // A refresh is never refused: only a network error keeps the session.
    if (need === 'session') {
      return forward(operation);
    }

    const localFirst = operation.getContext().localFirst === true;
    // Replay allowlist: local-first opt-ins (their rows show the change, and
    // their hooks read the queued result as success) plus the
    // registered canonical writes, which are safe without the opt-in.
    const replayable =
      localFirst || hasReplayPreparation(operation.operationName ?? '');

    if (!replayable && isApiOutOfReach()) {
      logger.info(
        `Queue Link: API unavailable, refusing online-only mutation ${operation.operationName}`,
      );
      apiReachabilityBreaker.checkNow();
      return new Observable(observer => {
        // Named so the reachability breaker and network-error telemetry skip
        // it: this refusal never touched the wire and proves nothing.
        observer.error(
          new OfflineRejectedError(operation.operationName, need ?? null),
        );
      });
    }

    if (isNeverQueued(operation.operationName)) {
      return forward(operation);
    }

    if (localFirst && usesWithoutAccount()) {
      return new Observable(observer => {
        keepAndComplete(operation, observer);
      });
    }

    if (shouldTreatAsOffline()) {
      logger.info(
        `Queue Link: Offline, queuing mutation ${operation.operationName}`,
      );
      return new Observable(observer => {
        enqueueAndComplete(operation, observer, 'offline');
      });
    }

    // Breaker open while the device is online: queue instead of firing a doomed
    // request. Everything else falls through and surfaces its own error.
    if (apiReachability() === false && replayable) {
      logger.info(
        `Queue Link: API unreachable, queuing replayable mutation ${operation.operationName}`,
      );
      return new Observable(observer => {
        enqueueAndComplete(operation, observer, 'api-unreachable');
      });
    }

    // Sent now, it would reach the server before the queued write it follows:
    // an edit before the create it names, or a stale version beside an
    // earlier one. So it queues behind them, as the drain holds a dependent.
    if (replayable && waitsBehindQueuedWrite(operation)) {
      logger.info(
        `Queue Link: ${operation.operationName} follows an undelivered write, queuing behind it`,
      );
      return new Observable(observer => {
        enqueueAndComplete(operation, observer, 'behind-queued');
        queueManager.drainAfterPass();
      });
    }

    // Inside a wait the API asked for, it refuses the write, so it waits in
    // the queue for the drain that the wait holds.
    const heldMs = replayable
      ? queueManager.drainHoldMs(operation.operationName)
      : 0;
    if (heldMs > 0) {
      return new Observable(observer => {
        enqueueAndComplete(operation, observer, 'asked-to-wait');
        queueManager.requestDrain(heldMs);
      });
    }

    if (!localFirst) {
      return forward(operation);
    }

    // Local-first online: saved first, so a killed app replays it, then
    // forwarded, falling back to the queue when no result came, from a network
    // failure, a 5xx, a rate limit or a shed. Any result, a GraphQL or validation error
    // included, propagates normally.
    return new Observable(observer => {
      const journaled = journalWrite(operation);
      let settled = false;
      const settle = () => {
        settled = true;
        if (journaled) queueStore.answered(journaled.id);
      };
      const queueInstead = (reason: QueuedReason, refusal: unknown) => {
        settled = true;
        if (reason === 'asked-to-wait') {
          holdForServerWait(refusal, operation.operationName);
        }
        logger.info(
          `Queue Link: ${reason} while online — queuing local-first mutation ${operation.operationName}`,
        );
        enqueueAndComplete(operation, observer, reason, { journaled });
      };
      let received = false;
      const subscription = forward(operation).subscribe({
        next: result => {
          // The API sends its refusals, a rate limit's and a shed's among
          // them, as `application/graphql-response+json`, which the HTTP link
          // hands on as an answer whatever the status.
          if (result.data == null && serverWait(result)) {
            queueInstead('asked-to-wait', result);
            return;
          }
          received = true;
          settle();
          queueManager.followAnsweredMerge(
            operation.operationName ?? '',
            operation.variables,
            result.data,
          );
          observer.next(result);
          // Proof the API is reachable, covering the API-down-while-online
          // recovery the offline→online trigger misses. Debounced, and a no-op
          // on an empty queue.
          queueManager.requestDrain();
        },
        error: error => {
          const reason = received ? null : queuedReasonFor(error);
          if (reason) {
            queueInstead(reason, error);
          } else {
            settle();
            observer.error(error);
          }
        },
        complete: () => observer.complete(),
      });
      return () => {
        subscription.unsubscribe();
        if (journaled && !settled) queueStore.handBack(journaled.id);
      };
    });
  });
};

/** A write as the queue holds it, with what it read when made. */
function entryFor(
  operation: ApolloLink.Operation,
  userId: string,
): QueuedMutation {
  const operationContext = operation.getContext();
  const operationName = operation.operationName ?? 'UnknownMutation';

  const queuedMutation: QueuedMutation = {
    id: generateId(),
    userId,
    operationName,
    mutation: operation.query,
    variables: operation.variables,
    context: pickPersistedContext(operationContext),
    status: QueueStatus.PENDING,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    retryCount: 0,
    maxRetries: 3,
    requiresAuth: !isNeverQueued(operationName),
  };
  // What a replay restates, as the device holds it now.
  const replayInputs = captureReplayInputs(queuedMutation);
  if (replayInputs) queuedMutation.replayInputs = replayInputs;
  const pendingWrites = pendingWritesOf(operation.client.cache);
  const write = pendingWriteOf(operationContext, pendingWrites);
  if (write) {
    queuedMutation.pendingWrite = { id: write.id, inputs: write.inputs };
    const orderedBy = orderOf(operation);
    if (orderedBy) queuedMutation.orderedBy = orderedBy;
  }
  const { cache } = operation.client;
  const { orderedBy } = queuedMutation;
  const name =
    nameOfChange(queuedMutation) ??
    nameOfRows(
      cache,
      queuedSubject(queuedMutation).subjectIds,
      subjectTypeOf(queuedMutation),
    ) ??
    // A batch has no name of its own: its stack's says what it is.
    (orderedBy ? nameOfHeldRow(orderedBy) : undefined);
  if (name) queuedMutation.name = name;
  return queuedMutation;
}

/** A write as it goes out from here, with the variables it was made with. */
const goingOut = (entry: QueuedMutation) => goingOutAs(entry, entry.variables);

/**
 * Saves a write before it is sent. One that cannot be saved goes anyway: an
 * online person keeps the behaviour they had, and the counter shows it.
 */
function journalWrite(operation: ApolloLink.Operation): QueuedMutation | null {
  const userId = signedInUserId();
  if (!userId) return null;
  const operationName = operation.operationName ?? 'UnknownMutation';
  const startedAt = performance.now();
  try {
    const entry = goingOut(entryFor(operation, userId));
    if (queueStore.journal(entry)) return entry;
  } catch (error) {
    logger.error('Queue Link: could not save a write before sending it', error);
  } finally {
    Telemetry.histogram(
      'offline_queue_journal_ms',
      performance.now() - startedAt,
    );
  }
  Telemetry.increment('offline_queue_journal_failed_total', 1, {
    operation: operationName,
  });
  return null;
}

/** Why a local-first write that got no result queues; null when it should not. */
function queuedReasonFor(error: unknown): QueuedReason | null {
  if (isNetworkError(error)) return 'network-error';
  if (isGatewayFault(error)) return 'gateway-fault';
  if (serverWait(error)) return 'asked-to-wait';
  return isServerFault(error) ? 'server-fault' : null;
}

/** A refusal naming a wait holds what it covers, as a refused replay does. */
function holdForServerWait(
  refusal: unknown,
  operationName: string | undefined,
): void {
  const wait = serverWait(refusal);
  if (wait) {
    queueManager.holdDrain(
      wait.ms,
      wait.oneOperation ? operationName : undefined,
    );
  }
}

/**
 * Enqueues, then completes with a null-field result marked `queued`. The UI
 * change is the write's rows, which stay until the replay answers.
 */
function enqueueAndComplete(
  operation: ApolloLink.Operation,
  observer: {
    next: (value: ApolloLink.Result) => void;
    error: (error: unknown) => void;
    complete: () => void;
  },
  reason: QueuedReason,
  sent?: { journaled: QueuedMutation | null },
): void {
  try {
    const userId = signedInUserId();
    if (!userId) {
      observer.error(new Error('Cannot queue mutation: No authenticated user'));
      return;
    }

    const journaled = sent?.journaled;
    const made = journaled ?? entryFor(operation, userId);
    const queuedMutation = sent ? goingOut(made) : made;
    const pendingWrites = pendingWritesOf(operation.client.cache);
    const write = pendingWriteOf(operation.getContext(), pendingWrites);

    try {
      if (journaled) queueStore.handBack(journaled.id);
      else queueStore.addMutation(queuedMutation);
    } catch (error) {
      if (!(error instanceof QueueCapacityError)) throw error;
      // The write's rows are on screen, so a refused enqueue would leave the
      // change showing with nothing to send it. Withdraw it as a refused
      // replay would be.
      queueManager.withdrawUnqueueableWrite(queuedMutation, {
        type: 'unknown',
        message: 'Offline queue is full — change could not be queued',
        code: QUEUE_FULL_CODE,
        timestamp: Date.now(),
        retryable: false,
      });
      observer.error(error);
      return;
    }
    if (write) pendingWrites.markQueued(write.id);
    const narrowed = queueStore.narrowEarlier(queuedMutation);
    if (narrowed.length > 0) pendingWrites.reopen(narrowed);
    // The enqueue may have superseded or narrowed earlier writes: their rows
    // go with them.
    pendingWrites.keepQueued(() => queueStore.getQueuedWriteIds());

    // Apollo writes a mutation result against its selection set, and a bare
    // `null`/`{}` makes InMemoryCache warn "Missing field <field>". A
    // present-but-null top-level field is a valid, quiet write instead.
    observer.next({
      data: buildQueuedResultData(operation.query),
      errors: undefined,
      extensions: { queued: true, queuedReason: reason },
    });
    observer.complete();

    logger.info(`Queue Link: Queued ${operation.operationName} (${reason})`);
  } catch (error) {
    observer.error(error);
  }
}

/**
 * Without an account no server is to have the write: its rows stand as they
 * show, and it completes as a queued one does, with nothing queued.
 */
function keepAndComplete(
  operation: ApolloLink.Operation,
  observer: {
    next: (value: ApolloLink.Result) => void;
    error: (error: unknown) => void;
    complete: () => void;
  },
): void {
  const { pendingWriteId } = operation.getContext();
  const kept =
    typeof pendingWriteId === 'string' &&
    pendingWritesOf(operation.client.cache).keep(pendingWriteId);
  if (!kept) {
    observer.error(
      new Error(`${operation.operationName} has no rows on this phone to keep`),
    );
    return;
  }
  observer.next({
    data: buildQueuedResultData(operation.query),
    errors: undefined,
    extensions: { queued: true },
  });
  observer.complete();
}

/**
 * `localFirst` is the only context key a replay reads — its key is the stored
 * pending write's id, sent as `Idempotency-Key`. Persisting the full Apollo context
 * would carry client internals that JSON silently drops, and a circular value
 * makes the MMKV write throw inside `saveQueue`, losing the enqueue.
 */
function pickPersistedContext(context: DefaultContext): DefaultContext {
  const persisted: DefaultContext = {};
  const localFirst: unknown = context.localFirst;
  if (localFirst !== undefined) {
    persisted.localFirst = localFirst;
  }
  // The key its first send went under, which every replay sends again.
  const idempotencyKey: unknown = context.idempotencyKey;
  if (typeof idempotencyKey === 'string') {
    persisted.idempotencyKey = idempotencyKey;
  }
  return persisted;
}

/**
 * Each top-level field set to `null` — see the call site. The classifier reads
 * a null payload field as "queued", a non-null non-success one as "rejected".
 */
function buildQueuedResultData(query: DocumentNode): Record<string, null> {
  const definition = getMainDefinition(query);
  const data: Record<string, null> = {};
  if (definition.kind === Kind.OPERATION_DEFINITION) {
    for (const selection of definition.selectionSet.selections) {
      if (selection.kind === Kind.FIELD) {
        data[selection.alias?.value ?? selection.name.value] = null;
      }
    }
  }
  return data;
}

function pendingWriteOf(context: DefaultContext, pendingWrites: PendingWrites) {
  const { pendingWriteId } = context;
  return typeof pendingWriteId === 'string'
    ? pendingWrites.get(pendingWriteId)
    : undefined;
}

/** Read off the variables sent: a check-in learns its store only then. */
function orderOf(operation: ApolloLink.Operation): string | undefined {
  const pendingWrites = pendingWritesOf(operation.client.cache);
  const write = pendingWriteOf(operation.getContext(), pendingWrites);
  return write
    ? pendingWrites.orderOf({ ...write, variables: operation.variables })
    : undefined;
}

function waitsBehindQueuedWrite(operation: ApolloLink.Operation): boolean {
  const undelivered = queueStore.getUndeliveredIds();
  if (undelivered.size === 0) return false;
  const write = {
    mutation: operation.query,
    variables: operation.variables,
    orderedBy: orderOf(operation),
  };
  const pendingWrites = pendingWritesOf(operation.client.cache);
  const own = pendingWriteOf(operation.getContext(), pendingWrites);
  const rowIds = [
    ...holdsBack(write),
    ...(own ? pendingWrites.raisedBy(own.id) : []),
  ];
  if ([...rowIds, ...dependencyIdsOf(write)].some(id => undelivered.has(id))) {
    return true;
  }
  // A row an undelivered write raises without naming it, as a cook does a stack.
  return queueStore
    .getPendingWrites()
    .flatMap(({ id }) => pendingWrites.raisedBy(id))
    .some(id => rowIds.includes(id));
}

function isMutation(operation: { query: DocumentNode }): boolean {
  const definition = getMainDefinition(operation.query);
  return (
    definition.kind === Kind.OPERATION_DEFINITION &&
    definition.operation === OperationTypeNode.MUTATION
  );
}
